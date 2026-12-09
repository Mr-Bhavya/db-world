package com.db.dbworld.app.ipo.ai;

import com.db.dbworld.app.admin.config.registry.ConfigKeys;
import com.db.dbworld.app.admin.config.service.SettingsService;
import com.db.dbworld.app.admin.scheduler.dto.JobRunSummary;
import com.db.dbworld.app.ipo.entity.IpoListingEntity;
import com.db.dbworld.app.ipo.repository.IpoListingRepository;
import com.db.dbworld.core.exception.DbWorldException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.reactive.function.client.ClientResponse;
import org.springframework.web.reactive.function.client.WebClient;
import reactor.core.publisher.Mono;
import tools.jackson.databind.ObjectMapper;

import java.time.LocalDate;
import java.util.ArrayDeque;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Queue;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class IpoAiAnalysisServiceTest {
    private static final ObjectMapper JSON = new ObjectMapper();
    private final IpoListingRepository repository = mock(IpoListingRepository.class);
    private final SettingsService settings = mock(SettingsService.class);
    private final Queue<ClientResponse> responses = new ArrayDeque<>();
    private final AtomicInteger requests = new AtomicInteger();
    private IpoAiAnalysisService service;
    private IpoListingEntity ipo;

    @BeforeEach
    void setUp() {
        when(settings.getString(ConfigKeys.CINEMA_AI_EDITORIAL_BASE_URL)).thenReturn("http://localhost:11434");
        when(settings.getString(ConfigKeys.CINEMA_AI_EDITORIAL_MODEL)).thenReturn("test-model");
        when(settings.getInt(ConfigKeys.CINEMA_AI_EDITORIAL_TIMEOUT_SECONDS)).thenReturn(10);
        WebClient client = WebClient.builder().exchangeFunction(request -> {
            requests.incrementAndGet();
            return Mono.just(responses.remove());
        }).build();
        service = new IpoAiAnalysisService(repository, settings, client);
        ipo = IpoListingEntity.builder().id("ipo-1").companyName("Example").build();
        when(repository.findById("ipo-1")).thenReturn(Optional.of(ipo));
        when(repository.save(any())).thenAnswer(invocation -> invocation.getArgument(0));
    }

    private void respond(String content) {
        respond(content, "stop");
    }

    private void respond(String content, String reason) {
        String body = JSON.writeValueAsString(Map.of("message", Map.of("role", "assistant", "content", content),
                "done_reason", reason));
        responses.add(ClientResponse.create(HttpStatus.OK).header("Content-Type", "application/json").body(body).build());
    }

    private String analysis(String score) {
        return "{\"analysis\":\"" + "Evidence is limited. ".repeat(20)
                + "\",\"view\":\"WAIT\"" + score + "}";
    }

    @Test
    void generatesWithMissingFactsAndMissingConfidence() {
        respond(analysis(""));

        assertThat(service.prompt(ipo)).contains("\"dates\":[null,null,null]", "\"priceRange\":[null,null]");
        service.generate("ipo-1");

        assertThat(ipo.getAiConfidenceScore()).isZero();
        assertThat(ipo.getAiModel()).isEqualTo("test-model");
        verify(repository).save(ipo);
    }

    @Test
    void promptSerializesKnownDatesAlongsideMissingFacts() {
        ipo.setOpenDate(LocalDate.of(2026, 12, 1));

        assertThat(service.prompt(ipo)).contains("2026-12-01", "\"priceRange\":[null,null]");
    }

    @Test
    void retriesShortResponseAndAcceptsNumericStringConfidence() {
        respond("{\"analysis\":\"Too short\",\"view\":\"WAIT\",\"confidenceScore\":20}");
        respond(analysis(",\"confidenceScore\":\"72\""));

        service.generate("ipo-1");

        assertThat(requests).hasValue(2);
        assertThat(ipo.getAiConfidenceScore()).isEqualTo(72);
        verify(repository).save(ipo);
    }

    @Test
    void retriesMalformedAndTruncatedResponsesWithoutSavingInvalidOutput() {
        respond("{not json");
        respond("{\"analysis\":\"Evidence is limited. Evid", "length");

        assertThatThrownBy(() -> service.generate("ipo-1"))
                .isInstanceOf(DbWorldException.class)
                .hasMessageContaining("truncated");
        assertThat(requests).hasValue(2);
        verify(repository, never()).save(any());
    }

    @Test
    void acceptsCompleteJsonEvenWhenTheTokenLimitStoppedTrailingWhitespace() {
        respond(analysis(",\"confidenceScore\":25") + " ".repeat(200), "length");

        service.generate("ipo-1");

        assertThat(requests).hasValue(1);
        assertThat(ipo.getAiConfidenceScore()).isEqualTo(25);
        verify(repository).save(ipo);
    }

    @Test
    void retriesInvalidConfidenceRatherThanSilentlyChangingIt() {
        respond(analysis(",\"confidenceScore\":\"999999999999999999999\""));
        respond(analysis(",\"confidenceScore\":55.5"));

        service.generate("ipo-1");

        assertThat(requests).hasValue(2);
        assertThat(ipo.getAiConfidenceScore()).isEqualTo(56);
    }

    @Test
    void reportsOllamaHttpFailureWithoutRetryingOrSaving() {
        responses.add(ClientResponse.create(HttpStatus.NOT_FOUND).body("model not found").build());

        assertThatThrownBy(() -> service.generate("ipo-1"))
                .isInstanceOf(DbWorldException.class)
                .hasMessageContaining("HTTP 404")
                .hasMessageContaining("test-model");
        assertThat(requests).hasValue(1);
        verify(repository, never()).save(any());
    }

    @Test
    void allInvalidAnalysesFailTheJobAndReportTheFailedCount() {
        when(settings.getInt(ConfigKeys.CINEMA_AI_EDITORIAL_BATCH_SIZE)).thenReturn(1);
        when(repository.findAll()).thenReturn(List.of(ipo));
        respond("{\"analysis\":\"short\"}");
        respond("{\"analysis\":\"still short\"}");
        JobRunSummary.Builder summary = JobRunSummary.builder();

        assertThatThrownBy(() -> service.run(summary))
                .isInstanceOf(DbWorldException.class)
                .hasMessageContaining("all selected responses failed validation");
        assertThat(summary.build().counters()).containsEntry("failed", 1L).containsEntry("generated", 0L);
        verify(repository, never()).save(any());
    }

    @Test
    void batchContinuesAfterInvalidAnalysisAndReportsPartialSuccess() {
        IpoListingEntity next = IpoListingEntity.builder().id("ipo-0").companyName("Other").build();
        when(settings.getInt(ConfigKeys.CINEMA_AI_EDITORIAL_BATCH_SIZE)).thenReturn(2);
        when(repository.findAll()).thenReturn(List.of(ipo, next));
        when(repository.findById("ipo-0")).thenReturn(Optional.of(next));
        respond("{\"analysis\":\"short\"}");
        respond("{\"analysis\":\"still short\"}");
        respond(analysis(",\"confidenceScore\":40"));
        JobRunSummary.Builder summary = JobRunSummary.builder();

        service.run(summary);

        assertThat(summary.build().counters()).containsEntry("failed", 1L).containsEntry("generated", 1L);
        verify(repository).save(next);
    }

    @Test
    void reportsRequestTimeoutWithoutRetrying() {
        when(settings.getInt(ConfigKeys.CINEMA_AI_EDITORIAL_TIMEOUT_SECONDS)).thenReturn(1);
        WebClient client = WebClient.builder().exchangeFunction(request -> {
            requests.incrementAndGet();
            return Mono.never();
        }).build();
        service = new IpoAiAnalysisService(repository, settings, client);

        assertThatThrownBy(() -> service.generate("ipo-1"))
                .isInstanceOf(DbWorldException.class)
                .hasMessageContaining("did not respond within 1 seconds");
        assertThat(requests).hasValue(1);
        verify(repository, never()).save(any());
    }
}
