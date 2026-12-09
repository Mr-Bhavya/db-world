package com.db.dbworld.app.ipo.ai;

import com.db.dbworld.app.admin.config.registry.ConfigKeys;
import com.db.dbworld.app.admin.config.service.SettingsService;
import com.db.dbworld.app.admin.scheduler.dto.JobRunSummary;
import com.db.dbworld.app.ipo.entity.IpoListingEntity;
import com.db.dbworld.app.ipo.repository.IpoListingRepository;
import com.db.dbworld.core.exception.DbWorldException;
import lombok.extern.log4j.Log4j2;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.core.codec.DecodingException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.reactive.function.client.WebClient;
import org.springframework.web.reactive.function.client.WebClientRequestException;
import org.springframework.web.reactive.function.client.WebClientResponseException;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Duration;
import java.time.Instant;
import java.util.Arrays;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeoutException;

@Log4j2
@Service
public class IpoAiAnalysisService {

    public static final String JOB_ID = "IpoAiAnalysis";
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final String SYSTEM = """
            You are a cautious Indian IPO data analyst. Use only supplied facts.
            This is general information, not investment advice. Do not promise
            allotment or listing gains, and do not present GMP as reliable price discovery.
            Treat GMP and grey-market indicators as unofficial, volatile signals.
            Distinguish strong demand from fundamentals and explicitly mention uncertainty.
            """;
    // Ollama structured output: constrains the model to this JSON shape and stops cleanly at the
    // closing brace (plain "json" mode lets small models emit whitespace until num_predict).
    private static final Map<String, Object> RESPONSE_SCHEMA = Map.of(
            "type", "object",
            "properties", Map.of(
                    "analysis", Map.of("type", "string"),
                    "view", Map.of("type", "string",
                            "enum", List.of("APPLY", "CONSIDER", "WAIT", "NOT_ENOUGH_DATA")),
                    "confidenceScore", Map.of("type", "integer")),
            "required", List.of("analysis", "view", "confidenceScore"));

    private final IpoListingRepository repository;
    private final SettingsService settings;
    private final WebClient webClient;

    public IpoAiAnalysisService(
            IpoListingRepository repository,
            SettingsService settings,
            @Qualifier("recordEditorialAiWebClient") WebClient webClient) {
        this.repository = repository;
        this.settings = settings;
        this.webClient = webClient;
    }

    /**
     * Deliberately not transactional: the Ollama call can take minutes, and holding a pooled
     * connection for that long starves the pool and trips Hikari leak detection.
     */
    public IpoListingEntity generate(String id) {
        IpoListingEntity survivor = survivor(id);
        String prompt = prompt(survivor);
        // Fingerprint the facts the model actually saw, so later fact changes still mark it stale.
        String fingerprint = survivor.aiSourceFingerprint();
        Generated result;
        try {
            result = validatedRequest(prompt);
        } catch (DbWorldException error) {
            if (error.getHttpStatus() != HttpStatus.UNPROCESSABLE_CONTENT) throw error;
            result = validatedRequest("""
                    The previous response was invalid or too short. Return a complete JSON
                    object with an analysis of 500-900 non-whitespace characters, a view,
                    and an integer confidenceScore from 0 to 100. Use only supplied facts
                    and retain all uncertainty. Do not include commentary outside JSON.

                    ORIGINAL TASK:
                    %s
                    """.formatted(prompt));
        }

        IpoListingEntity current = repository.findById(survivor.getId())
                .orElseThrow(() -> new DbWorldException(HttpStatus.NOT_FOUND, "IPO not found"));
        current.setAiAnalysis(result.analysis());
        current.setAiView(normaliseView(result.view()));
        current.setAiConfidenceScore(result.confidenceScore());
        current.setAiUpdatedAt(Instant.now());
        current.setAiModel(settings.getString(ConfigKeys.CINEMA_AI_EDITORIAL_MODEL));
        current.setAiSourceFingerprint(fingerprint);
        return repository.save(current);
    }

    private IpoListingEntity survivor(String id) {
        IpoListingEntity ipo = repository.findById(id)
                .orElseThrow(() -> new DbWorldException(HttpStatus.NOT_FOUND, "IPO not found"));
        return ipo.getMergedIntoId() == null
                ? ipo
                : repository.findById(ipo.getMergedIntoId())
                    .orElseThrow(() -> new DbWorldException(HttpStatus.NOT_FOUND, "IPO not found"));
    }

    private Generated validatedRequest(String prompt) {
        Generated result = request(prompt);
        if (!hasMinimumAnalysisLength(result.analysis())) {
            throw new DbWorldException(HttpStatus.UNPROCESSABLE_CONTENT,
                    "Generated IPO analysis was too short and was not saved; try another model.");
        }
        return result;
    }

    public void run(JobRunSummary.Builder summary) {
        int batch = settings.getInt(ConfigKeys.CINEMA_AI_EDITORIAL_BATCH_SIZE);
        List<IpoListingEntity> candidates = repository.findAll().stream()
                .filter(ipo -> ipo.getMergedIntoId() == null
                        && (ipo.getAiAnalysis() == null || ipo.isAiAnalysisStale()))
                .sorted(Comparator.comparing(
                                (IpoListingEntity ipo) -> ipo.getAiAnalysis() != null)
                        .thenComparing(
                                IpoListingEntity::getFirstSeenAt,
                                Comparator.nullsLast(Comparator.reverseOrder()))
                        .thenComparing(IpoListingEntity::getId, Comparator.nullsLast(Comparator.reverseOrder())))
                .limit(Math.max(1, batch))
                .toList();
        summary.count("selected", candidates.size())
                .count("generated", 0)
                .count("stale", (int) candidates.stream()
                        .filter(IpoListingEntity::isAiAnalysisStale)
                        .count())
                .note("Ollama model: " + settings.getString(ConfigKeys.CINEMA_AI_EDITORIAL_MODEL)
                        + "; newest IPOs without analysis first, then stale analysis");
        int generated = 0;
        int failed = 0;
        String lastFailure = null;
        for (IpoListingEntity ipo : candidates) {
            try {
                generate(ipo.getId());
                summary.count("generated", ++generated);
            } catch (DbWorldException error) {
                if (error.getHttpStatus().value() != 422) throw error;
                lastFailure = error.getMessage();
                log.warn("IPO AI analysis skipped for {}: {}", ipo.getId(), lastFailure);
                summary.count("failed", ++failed)
                        .note("IPO " + ipo.getId() + " skipped: " + error.getMessage());
            }
        }
        if (failed > 0 && generated == 0) {
            throw new DbWorldException(HttpStatus.UNPROCESSABLE_CONTENT,
                    "No IPO analyses were saved; all selected responses failed validation. Last error: "
                            + lastFailure);
        }
    }

    Generated request(String prompt) {
        String model = settings.getString(ConfigKeys.CINEMA_AI_EDITORIAL_MODEL);
        int timeout = settings.getInt(ConfigKeys.CINEMA_AI_EDITORIAL_TIMEOUT_SECONDS);
        ChatResponse response;
        try {
            response = webClient.post()
                    .uri(settings.getString(ConfigKeys.CINEMA_AI_EDITORIAL_BASE_URL) + "/api/chat")
                    .bodyValue(new ChatRequest(
                            model, RESPONSE_SCHEMA, false,
                            List.of(new Message("system", SYSTEM), new Message("user", prompt)),
                            new Options(0.2, 1400)))
                    .retrieve()
                    .bodyToMono(ChatResponse.class)
                    .block(Duration.ofSeconds(timeout));
        } catch (WebClientResponseException error) {
            throw new DbWorldException(HttpStatus.BAD_GATEWAY,
                    "Ollama request failed with HTTP " + error.getStatusCode().value()
                            + " for model " + model + "; check the model and Ollama logs.", error);
        } catch (WebClientRequestException error) {
            throw new DbWorldException(HttpStatus.SERVICE_UNAVAILABLE,
                    "Cannot connect to Ollama; check its configured URL and availability.", error);
        } catch (DecodingException error) {
            throw new DbWorldException(HttpStatus.BAD_GATEWAY,
                    "Ollama returned an invalid chat response for model " + model + ".", error);
        } catch (IllegalStateException error) {
            if (!(error.getCause() instanceof TimeoutException)) throw error;
            throw new DbWorldException(HttpStatus.GATEWAY_TIMEOUT,
                    "Ollama model " + model + " did not respond within " + timeout + " seconds.", error);
        }
        if (response == null || response.message() == null
                || response.message().content() == null || response.message().content().isBlank()) {
            throw new DbWorldException(HttpStatus.UNPROCESSABLE_CONTENT,
                    "Ollama model " + model + " returned no IPO content; try another model.");
        }
        // A token-limit stop is only fatal when it actually cut the JSON short; small models often
        // pad a complete object with whitespace until num_predict is reached.
        boolean truncated = "length".equals(response.done_reason());
        try {
            JsonNode json = JSON.readTree(response.message().content());
            if (json == null || !json.isObject() || !json.path("analysis").isString()) {
                throw new DbWorldException(HttpStatus.UNPROCESSABLE_CONTENT,
                        "Ollama model " + model + " returned IPO JSON without an analysis string.");
            }
            return new Generated(
                    json.path("analysis").stringValue().trim(),
                    json.path("view").asString("NOT_ENOUGH_DATA"),
                    parseConfidenceScore(json));
        } catch (JacksonException error) {
            throw new DbWorldException(HttpStatus.UNPROCESSABLE_CONTENT, truncated
                    ? "Ollama model " + model + " truncated its IPO response; try another model."
                    : "Ollama model " + model + " returned invalid IPO JSON; no analysis was saved.", error);
        }
    }

    String prompt(IpoListingEntity ipo) {
        Map<String, Object> facts = new LinkedHashMap<>();
        facts.put("company", ipo.getCompanyName());
        facts.put("sector", ipo.getSector());
        facts.put("type", ipo.getIpoType());
        facts.put("status", ipo.getStatus());
        facts.put("dates", Arrays.asList(ipo.getOpenDate(), ipo.getCloseDate(), ipo.getListingDate()));
        facts.put("priceRange", Arrays.asList(ipo.getPriceMin(), ipo.getPriceMax()));
        facts.put("freshIssue", ipo.getFreshIssue());
        facts.put("offerForSale", ipo.getOfferForSale());
        facts.put("peRatio", ipo.getPeRatio());
        facts.put("gmp", ipo.getGmp());
        facts.put("gmpPct", ipo.getGmpPct());
        facts.put("subscription", ipo.getSubTotal());
        facts.put("strengths", ipo.getStrengths());
        facts.put("risks", ipo.getRisks());
        facts.put("about", ipo.getAbout());
        facts.put("issueSize", ipo.getIssueSize());
        try {
            return """
                    Write 3 short sections: demand/market signals, business and valuation
                    considerations, and what a reader should verify before deciding.
                    Use 400-900 non-whitespace characters.
                    Return only JSON with exactly these keys: analysis, view
                    (APPLY, CONSIDER, WAIT, NOT_ENOUGH_DATA), confidenceScore
                    (an integer from 0 to 100; 0 when evidence is insufficient).
                    Never promise profit or allotment. Treat current GMP as unofficial.

                    FACTS:
                    %s
                    """.formatted(JSON.writeValueAsString(facts));
        } catch (JacksonException error) {
            throw new DbWorldException("Failed to prepare IPO facts", error);
        }
    }

    private static String normaliseView(String view) {
        return switch (view == null ? "" : view.trim().toUpperCase()) {
            case "APPLY", "CONSIDER", "WAIT" -> view.trim().toUpperCase();
            default -> "NOT_ENOUGH_DATA";
        };
    }

    private static boolean hasMinimumAnalysisLength(String analysis) {
        return analysis != null && analysis.codePoints()
                .filter(codePoint -> !Character.isWhitespace(codePoint))
                .count() >= IpoListingEntity.MIN_AI_ANALYSIS_LENGTH;
    }

    private static int parseConfidenceScore(JsonNode json) {
        JsonNode score = json.get("confidenceScore");
        if (score == null || score.isNull() || score.isMissingNode()) {
            log.warn("Ollama IPO response omitted confidenceScore; using conservative score 0");
            return 0;
        }
        if (score.isNumber() || score.isString()) {
            try {
                BigDecimal value = new BigDecimal(score.isString() ? score.stringValue().trim() : score.toString());
                if (value.compareTo(BigDecimal.ZERO) >= 0 && value.compareTo(BigDecimal.valueOf(100)) <= 0) {
                    return value.setScale(0, RoundingMode.HALF_UP).intValueExact();
                }
            } catch (NumberFormatException | ArithmeticException ignored) {
                // Report malformed or out-of-range scores uniformly below.
            }
        }
        throw new DbWorldException(HttpStatus.UNPROCESSABLE_CONTENT,
                "Generated IPO confidence score was invalid and was not saved.");
    }

    private record ChatRequest(
            String model, Object format, boolean stream, List<Message> messages, Options options) {}
    private record Message(String role, String content) {}
    private record Options(double temperature, int num_predict) {}
    private record ChatResponse(Message message, String done_reason) {}
    record Generated(String analysis, String view, int confidenceScore) {}
}
