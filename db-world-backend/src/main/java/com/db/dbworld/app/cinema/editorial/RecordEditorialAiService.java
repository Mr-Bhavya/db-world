package com.db.dbworld.app.cinema.editorial;

import com.db.dbworld.app.cinema.catalog.dto.RecordDto;
import com.db.dbworld.app.cinema.catalog.entities.RecordEntity;
import com.db.dbworld.app.cinema.catalog.repository.RecordRepository;
import com.db.dbworld.app.cinema.catalog.service.CatalogService;
import com.db.dbworld.app.cinema.common.events.RecordChangedEvent;
import com.db.dbworld.app.cinema.review.dto.UserReviewDto;
import com.db.dbworld.app.cinema.review.service.UserReviewService;
import com.db.dbworld.app.admin.config.registry.ConfigKeys;
import com.db.dbworld.app.admin.config.service.SettingsService;
import com.db.dbworld.core.exception.DbWorldException;
import jakarta.persistence.EntityNotFoundException;
import lombok.extern.log4j.Log4j2;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.core.codec.DecodingException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.reactive.function.client.WebClient;
import org.springframework.web.reactive.function.client.WebClientException;
import org.springframework.web.reactive.function.client.WebClientRequestException;
import org.springframework.web.reactive.function.client.WebClientResponseException;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeoutException;

@Log4j2
@Service
public class RecordEditorialAiService {

    private static final ObjectMapper JSON = new ObjectMapper();
    private static final String SYSTEM_PROMPT = """
            You write useful, original editorial context for a movie and TV catalogue.
            Use only facts in the supplied JSON. Never invent awards, plot events, cast,
            availability, file quality, audience reaction, or critical consensus.
            Reviews are supplied only to infer broad themes; never quote or closely
            paraphrase them. Do not repeat the supplied synopsis or use promotional
            language. Keep the result factual, spoiler-light, and specific to this title.
            """;
    // Ollama structured output: constrains the model to this JSON shape and stops cleanly at the
    // closing brace (plain "json" mode lets small models emit whitespace until num_predict).
    private static final Map<String, Object> RESPONSE_SCHEMA = Map.of(
            "type", "object",
            "properties", Map.of(
                    "editorialNote", Map.of("type", "string"),
                    "verdict", Map.of("type", "string",
                            "enum", List.of("WORTH_WATCHING", "MAY_ENJOY", "SKIP_FOR_NOW", "NOT_ENOUGH_DATA")),
                    "qualityScore", Map.of("type", "integer"),
                    "bestFor", Map.of("type", "string"),
                    "considerations", Map.of("type", "string")),
            "required", List.of("editorialNote", "verdict", "qualityScore", "bestFor", "considerations"));

    private final CatalogService catalogService;
    private final RecordRepository recordRepository;
    private final UserReviewService reviewService;
    private final ApplicationEventPublisher publisher;
    private final SettingsService settingsService;
    private final WebClient webClient;

    public RecordEditorialAiService(
            CatalogService catalogService,
            RecordRepository recordRepository,
            UserReviewService reviewService,
            ApplicationEventPublisher publisher,
            SettingsService settingsService,
            @Qualifier("recordEditorialAiWebClient") WebClient webClient) {
        this.catalogService = catalogService;
        this.recordRepository = recordRepository;
        this.reviewService = reviewService;
        this.publisher = publisher;
        this.settingsService = settingsService;
        this.webClient = webClient;
    }

    public String model() {
        return settingsService.getString(ConfigKeys.CINEMA_AI_EDITORIAL_MODEL);
    }

    public OllamaStatus status() {
        String baseUrl = settingsService.getString(ConfigKeys.CINEMA_AI_EDITORIAL_BASE_URL);
        String configuredModel = model();
        try {
            ListModelsResponse response = webClient.get()
                    .uri(baseUrl + "/api/tags")
                    .retrieve()
                    .bodyToMono(ListModelsResponse.class)
                    .block(Duration.ofSeconds(10));
            if (response == null || response.models() == null) {
                return new OllamaStatus(false, baseUrl, configuredModel, "Ollama returned an invalid model list.");
            }
            boolean available = response.models().stream()
                    .anyMatch(item -> item != null && modelMatches(configuredModel, item.name()));
            return new OllamaStatus(available, baseUrl, configuredModel, available
                    ? "Ollama and the configured model are ready."
                    : "Ollama is reachable, but the configured model is not installed.");
        } catch (WebClientException | DecodingException | IllegalStateException error) {
            return new OllamaStatus(false, baseUrl, configuredModel, error.getMessage());
        }
    }

    /**
     * Deliberately not transactional: the Ollama call can take minutes, and holding a pooled
     * connection for that long starves the pool and trips Hikari leak detection. The record is
     * re-read right before saving so concurrent admin edits are not overwritten.
     */
    public RecordDto generate(Long recordId, boolean overwrite) {
        RecordDto record = catalogService.getRecord(recordId);
        ensureReplaceable(loadEntity(recordId), overwrite);

        List<UserReviewDto> reviews = reviewService.getByRecord(recordId, null);
        String prompt = buildPrompt(record, reviews);
        GeneratedEditorial generated;
        try {
            generated = validatedRequest(prompt);
        } catch (DbWorldException error) {
            if (error.getHttpStatus() != HttpStatus.UNPROCESSABLE_CONTENT) throw error;
            generated = validatedRequest("""
                    The previous response was invalid or too short. Return a complete JSON
                    object with an editorialNote of 500-900 non-whitespace characters,
                    preserving the same evidence boundaries. Include verdict, qualityScore,
                    bestFor and considerations. Do not add commentary outside JSON.

                    ORIGINAL TASK:
                    %s
                    """.formatted(prompt));
        }

        RecordEntity entity = loadEntity(recordId);
        ensureReplaceable(entity, overwrite);
        entity.setEditorialNote(generated.editorialNote());
        entity.setEditorialSource("AI");
        entity.setEditorialModel(model());
        entity.setAiVerdict(generated.verdict());
        entity.setAiQualityScore(generated.qualityScore());
        entity.setAiBestFor(generated.bestFor());
        entity.setAiConsiderations(generated.considerations());
        entity.setEditorialUpdatedAt(Instant.now());
        recordRepository.save(entity);
        publisher.publishEvent(new RecordChangedEvent(recordId));

        log.info("AI editorial generated: recordId={}, model={}, chars={}",
                recordId, model(), generated.editorialNote().length());
        return catalogService.getRecord(recordId);
    }

    private RecordEntity loadEntity(Long recordId) {
        return recordRepository.findById(recordId)
                .orElseThrow(() -> new EntityNotFoundException("Record not found: " + recordId));
    }

    private static void ensureReplaceable(RecordEntity entity, boolean overwrite) {
        if (!overwrite
                && "MANUAL".equalsIgnoreCase(entity.getEditorialSource())
                && entity.getEditorialNote() != null
                && !entity.getEditorialNote().isBlank()) {
            throw new DbWorldException(
                    HttpStatus.CONFLICT,
                    "This record has manually written editorial content. Confirm regeneration to replace it.");
        }
    }

    private GeneratedEditorial validatedRequest(String prompt) {
        GeneratedEditorial generated = requestEditorial(prompt);
        validate(generated.editorialNote());
        return generated;
    }

    GeneratedEditorial requestEditorial(String prompt) {
        String configuredModel = model();
        int timeout = settingsService.getInt(ConfigKeys.CINEMA_AI_EDITORIAL_TIMEOUT_SECONDS);
        OllamaChatResponse response;
        try {
            response = webClient.post()
                    .uri(settingsService.getString(ConfigKeys.CINEMA_AI_EDITORIAL_BASE_URL) + "/api/chat")
                    .bodyValue(new OllamaChatRequest(
                            configuredModel, RESPONSE_SCHEMA, false,
                            List.of(new Message("system", SYSTEM_PROMPT), new Message("user", prompt)),
                            new Options(0.25, 1400)))
                    .retrieve()
                    .bodyToMono(OllamaChatResponse.class)
                    .block(Duration.ofSeconds(timeout));
        } catch (WebClientResponseException error) {
            throw new DbWorldException(HttpStatus.BAD_GATEWAY,
                    "Ollama request failed with HTTP " + error.getStatusCode().value()
                            + " for model " + configuredModel + "; check the model and Ollama logs.", error);
        } catch (WebClientRequestException error) {
            throw new DbWorldException(HttpStatus.SERVICE_UNAVAILABLE,
                    "Cannot connect to Ollama; check its configured URL and availability.", error);
        } catch (DecodingException error) {
            throw new DbWorldException(HttpStatus.BAD_GATEWAY,
                    "Ollama returned an invalid chat response for model " + configuredModel + ".", error);
        } catch (IllegalStateException error) {
            if (!(error.getCause() instanceof TimeoutException)) throw error;
            throw new DbWorldException(HttpStatus.GATEWAY_TIMEOUT,
                    "Ollama model " + configuredModel + " did not respond within " + timeout + " seconds.", error);
        }

        if (response == null || response.message() == null
                || response.message().content() == null || response.message().content().isBlank()) {
            throw new DbWorldException(
                    HttpStatus.UNPROCESSABLE_CONTENT,
                    "Ollama model " + configuredModel + " returned no editorial content; try another model.");
        }

        // A token-limit stop is only fatal when it actually cut the JSON short; small models often
        // pad a complete object with whitespace until num_predict is reached.
        boolean truncated = "length".equals(response.done_reason());
        try {
            JsonNode parsed = JSON.readTree(response.message().content());
            if (parsed == null || !parsed.isObject() || !parsed.path("editorialNote").isString()) {
                throw new DbWorldException(HttpStatus.UNPROCESSABLE_CONTENT,
                        "Ollama model " + configuredModel + " returned JSON without an editorialNote string.");
            }
            String note = parsed.path("editorialNote").stringValue();
            String verdict = optionalString(parsed, "verdict");
            String bestFor = optionalString(parsed, "bestFor");
            String considerations = optionalString(parsed, "considerations");
            Integer score = parseQualityScore(parsed);
            GeneratedEditorial result = new GeneratedEditorial(
                    note.trim(),
                    normaliseVerdict(verdict),
                    score,
                    bestFor == null ? null : bestFor.trim(),
                    considerations == null ? null : considerations.trim());
            validateSignals(result);
            return result;
        } catch (JacksonException error) {
            throw new DbWorldException(
                    HttpStatus.UNPROCESSABLE_CONTENT,
                    truncated
                            ? "Ollama model " + configuredModel + " truncated its editorial response; try another model."
                            : "Ollama model " + configuredModel + " returned invalid editorial JSON; no content was saved.",
                    error);
        }
    }

    private static String optionalString(JsonNode json, String field) {
        JsonNode node = json.get(field);
        if (node == null || node.isNull()) return null;
        if (!node.isString()) {
            throw new DbWorldException(HttpStatus.UNPROCESSABLE_CONTENT,
                    "Generated editorial field " + field + " was not a string.");
        }
        return node.stringValue();
    }

    private static Integer parseQualityScore(JsonNode json) {
        JsonNode score = json.get("qualityScore");
        if (score == null || score.isNull()) {
            log.warn("Ollama editorial response omitted qualityScore; leaving the score unset");
            return null;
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
                "Generated AI quality score was invalid and was not saved.");
    }

    private static boolean modelMatches(String configuredModel, String installedModel) {
        if (configuredModel == null || installedModel == null) return false;
        return configuredModel.equals(installedModel)
                || (configuredModel.lastIndexOf(':') < configuredModel.lastIndexOf('/') + 1
                    && (configuredModel + ":latest").equals(installedModel));
    }

    String buildPrompt(RecordDto record, List<UserReviewDto> reviews) {
        Map<String, Object> facts = new LinkedHashMap<>();
        facts.put("type", record.getType());
        facts.put("title", record.getTmdb() == null ? record.getName() : record.getTmdb().getTitle());
        facts.put("overview", record.getTmdb() == null ? null : record.getTmdb().getOverview());
        facts.put("tagline", record.getTmdb() == null ? null : record.getTmdb().getTagline());
        facts.put("genres", record.getTmdb() == null || record.getTmdb().getGenres() == null
                ? List.of()
                : record.getTmdb().getGenres().stream().map(g -> g.getName()).toList());
        facts.put("originalLanguage", record.getTmdb() == null ? null : record.getTmdb().getOriginalLanguage());
        facts.put("certification", record.getTmdb() == null ? null : record.getTmdb().getCertification());
        facts.put("tmdbRating", record.getTmdb() == null ? null : record.getTmdb().getVoteAverage());
        facts.put("tmdbVoteCount", record.getTmdb() == null ? null : record.getTmdb().getVoteCount());
        facts.put("dbWorldAvailability", record.getAvailability());
        facts.put("dbWorldReviewCount", reviews.size());
        facts.put("dbWorldAverageRating", reviews.isEmpty() ? null
                : reviews.stream().mapToInt(UserReviewDto::getRating).average().orElse(0));
        facts.put("publicReviewThemes", reviews.stream()
                .filter(review -> review.getContent() != null && !review.getContent().isBlank())
                .sorted((a, b) -> Integer.compare(
                        b.getRating(),
                        a.getRating()))
                .limit(8)
                .map(review -> Map.of(
                        "rating", review.getRating(),
                        "text", truncate(review.getContent(), 600)))
                .toList());
        facts.put("tmdbReviewSnippets", record.getTmdb() == null || record.getTmdb().getReviews() == null
                ? List.of()
                : record.getTmdb().getReviews().stream()
                    .filter(review -> review.getContent() != null)
                    .limit(6)
                    .map(review -> Map.of("text", truncate(review.getContent(), 600)))
                    .toList());

        try {
            return """
                    Write 3-4 short paragraphs as a useful "DB World take".
                    Cover: (1) what kind of experience to expect, (2) who it is best for,
                    (3) a cautious audience-rating/review interpretation, and (4) DB World
                    availability when it is genuinely useful.
                    Use 400-900 non-whitespace characters. Do not repeat the overview.
                    Return only valid JSON with keys:
                    editorialNote, verdict (WORTH_WATCHING, MAY_ENJOY, SKIP_FOR_NOW, or NOT_ENOUGH_DATA),
                    qualityScore (integer 0-100, a conservative evidence confidence score—not a user rating),
                    bestFor (one short sentence), and considerations (one cautious sentence).
                    Never label something DO_NOT_WATCH; use SKIP_FOR_NOW only when supplied facts
                    indicate a poor availability or audience fit.

                    FACTS:
                    %s
                    """.formatted(JSON.writeValueAsString(facts));
        } catch (JacksonException error) {
            throw new DbWorldException("Failed to prepare editorial facts", error);
        }
    }

    void validate(String editorial) {
        if (!hasMinimumEditorialLength(editorial)) {
            throw new DbWorldException(
                    HttpStatus.UNPROCESSABLE_CONTENT,
                    "Generated editorial content was too short and was not saved.");
        }

        if (editorial.length() > 5000) {
            throw new DbWorldException(
                    HttpStatus.UNPROCESSABLE_CONTENT,
                    "Generated editorial content exceeded 5,000 characters and was not saved.");
        }
    }

    private static boolean hasMinimumEditorialLength(String editorial) {
        return editorial != null && editorial.codePoints()
                .filter(codePoint -> !Character.isWhitespace(codePoint))
                .count() >= RecordEntity.MIN_INDEXABLE_EDITORIAL_LENGTH;
    }

    private static void validateSignals(GeneratedEditorial generated) {
        if (generated.qualityScore() != null
                && (generated.qualityScore() < 0 || generated.qualityScore() > 100)) {
            throw new DbWorldException(
                    HttpStatus.UNPROCESSABLE_CONTENT,
                    "Generated AI quality score was outside 0-100 and was not saved.");
        }
        if (generated.bestFor() != null && generated.bestFor().length() > 1200
                || generated.considerations() != null && generated.considerations().length() > 1200) {
            throw new DbWorldException(
                    HttpStatus.UNPROCESSABLE_CONTENT,
                    "Generated AI summary was too long and was not saved.");
        }
    }

    private static String normaliseVerdict(String value) {
        if (value == null) return "NOT_ENOUGH_DATA";
        return switch (value.trim().toUpperCase(java.util.Locale.ROOT)) {
            case "WORTH_WATCHING", "MAY_ENJOY", "SKIP_FOR_NOW" ->
                    value.trim().toUpperCase(java.util.Locale.ROOT);
            default -> "NOT_ENOUGH_DATA";
        };
    }

    private static String truncate(String value, int max) {
        if (value == null || value.length() <= max) return value;
        return value.substring(0, max);
    }

    private record OllamaChatRequest(
            String model,
            Object format,
            boolean stream,
            List<Message> messages,
            Options options) {
    }

    private record Message(String role, String content) {
    }

    private record Options(double temperature, int num_predict) {
    }

    private record OllamaChatResponse(Message message, String done_reason) {
    }

    private record ListModelsResponse(List<ModelItem> models) {
    }

    private record ModelItem(String name) {
    }

    public record OllamaStatus(
            boolean ready,
            String baseUrl,
            String model,
            String message) {
    }

    record GeneratedEditorial(
            String editorialNote,
            String verdict,
            Integer qualityScore,
            String bestFor,
            String considerations) {
    }
}
