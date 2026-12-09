package com.db.dbworld.app.cinema.editorial;

import com.db.dbworld.app.cinema.catalog.dto.RecordDto;
import com.db.dbworld.app.cinema.catalog.entities.RecordEntity;
import com.db.dbworld.app.cinema.catalog.repository.RecordRepository;
import com.db.dbworld.app.cinema.catalog.service.CatalogService;
import com.db.dbworld.app.cinema.review.dto.UserReviewDto;
import com.db.dbworld.app.cinema.review.service.UserReviewService;
import com.db.dbworld.app.admin.config.service.SettingsService;
import com.db.dbworld.app.admin.config.registry.ConfigKeys;
import com.db.dbworld.app.cinema.tmdb.dto.TmdbDto;
import com.db.dbworld.core.exception.DbWorldException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpStatus;
import org.springframework.web.reactive.function.client.ClientResponse;
import org.springframework.web.reactive.function.client.WebClient;
import reactor.core.publisher.Mono;
import tools.jackson.databind.ObjectMapper;

import java.util.ArrayDeque;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Queue;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class RecordEditorialAiServiceTest {

    private static final ObjectMapper JSON = new ObjectMapper();
    CatalogService catalog = mock(CatalogService.class);
    RecordRepository repository = mock(RecordRepository.class);
    UserReviewService reviews = mock(UserReviewService.class);
    ApplicationEventPublisher publisher = mock(ApplicationEventPublisher.class);
    SettingsService settings = mock(SettingsService.class);
    Queue<ClientResponse> responses = new ArrayDeque<>();
    AtomicInteger requests = new AtomicInteger();
    RecordEditorialAiService service;
    RecordEntity entity;

    @BeforeEach
    void setUp() {
        when(settings.getString(ConfigKeys.CINEMA_AI_EDITORIAL_BASE_URL)).thenReturn("http://localhost:11434");
        when(settings.getString(ConfigKeys.CINEMA_AI_EDITORIAL_MODEL)).thenReturn("test-model");
        when(settings.getInt(ConfigKeys.CINEMA_AI_EDITORIAL_TIMEOUT_SECONDS)).thenReturn(10);
        WebClient webClient = WebClient.builder().exchangeFunction(request -> {
            requests.incrementAndGet();
            return Mono.just(responses.remove());
        }).build();
        service = new RecordEditorialAiService(catalog, repository, reviews, publisher, settings, webClient);
        entity = RecordEntity.builder().id(1L).name("Example").build();
        when(repository.findById(1L)).thenReturn(Optional.of(entity));
        when(catalog.getRecord(1L)).thenReturn(new RecordDto());
        when(reviews.getByRecord(eq(1L), any())).thenReturn(List.of());
    }

    private void respond(String content, String reason) {
        String body = JSON.writeValueAsString(Map.of("message", Map.of("role", "assistant", "content", content),
                "done_reason", reason));
        responses.add(ClientResponse.create(HttpStatus.OK).header("Content-Type", "application/json").body(body).build());
    }

    private String editorial(String fields) {
        return "{\"editorialNote\":\"" + "Evidence remains limited. ".repeat(20) + "\"" + fields + "}";
    }

    @Test
    void promptUsesFactsAndRatingsButDoesNotIncludeUserIdentity() {
        TmdbDto tmdb = new TmdbDto();
        tmdb.setTitle("Inception");
        tmdb.setOverview("A thief enters dreams.");
        tmdb.setVoteAverage(8.8);
        tmdb.setVoteCount(30_000);
        RecordDto record = new RecordDto();
        record.setTmdb(tmdb);
        UserReviewDto review = UserReviewDto.builder()
                .username("private-name")
                .rating(9)
                .content("Excellent ideas and pacing.")
                .build();

        String prompt = service.buildPrompt(record, List.of(review));

        assertThat(prompt)
                .contains("Inception")
                .contains("Excellent ideas and pacing.")
                .contains("30000")
                .doesNotContain("private-name");
    }

    @Test
    void validationRejectsShortGeneratedText() {
        assertThatThrownBy(() -> service.validate("Too generic."))
                .isInstanceOf(DbWorldException.class)
                .hasMessageContaining("too short");
    }

    @Test
    void missingOptionalSignalsDoNotCauseJacksonCoercionErrors() {
        respond(editorial(""), "stop");

        service.generate(1L, false);

        assertThat(entity.getAiVerdict()).isEqualTo("NOT_ENOUGH_DATA");
        assertThat(entity.getAiQualityScore()).isNull();
        assertThat(entity.getEditorialSource()).isEqualTo("AI");
        verify(repository).save(entity);
    }

    @Test
    void retriesMalformedResponseAndAcceptsNumericStringScore() {
        respond("{not json", "stop");
        respond(editorial(",\"verdict\":\"MAY_ENJOY\",\"qualityScore\":\"72\""), "stop");

        service.generate(1L, false);

        assertThat(requests).hasValue(2);
        assertThat(entity.getAiQualityScore()).isEqualTo(72);
        assertThat(entity.getAiVerdict()).isEqualTo("MAY_ENJOY");
        verify(repository).save(entity);
    }

    @Test
    void retriesShortResponseButDoesNotSaveTruncatedOutput() {
        respond("{\"editorialNote\":\"short\"}", "stop");
        respond("{\"editorialNote\":\"Evidence remains limited. Evidence rem", "length");

        assertThatThrownBy(() -> service.generate(1L, false))
                .isInstanceOf(DbWorldException.class)
                .hasMessageContaining("truncated");
        assertThat(requests).hasValue(2);
        verify(repository, never()).save(any());
        verify(publisher, never()).publishEvent(any(Object.class));
    }

    @Test
    void acceptsCompleteJsonEvenWhenTheTokenLimitStoppedTrailingWhitespace() {
        respond(editorial(",\"qualityScore\":50") + "\n".repeat(200), "length");

        service.generate(1L, false);

        assertThat(requests).hasValue(1);
        assertThat(entity.getAiQualityScore()).isEqualTo(50);
        verify(repository).save(entity);
    }

    @Test
    void retriesInvalidScoreWithoutSilentlyDroppingIt() {
        respond(editorial(",\"qualityScore\":\"999999999999999999\""), "stop");
        respond(editorial(",\"qualityScore\":55.5"), "stop");

        service.generate(1L, false);

        assertThat(requests).hasValue(2);
        assertThat(entity.getAiQualityScore()).isEqualTo(56);
    }

    @Test
    void httpFailureIsExplicitAndNotRetried() {
        responses.add(ClientResponse.create(HttpStatus.NOT_FOUND).build());

        assertThatThrownBy(() -> service.generate(1L, false))
                .isInstanceOf(DbWorldException.class)
                .hasMessageContaining("HTTP 404", "test-model");
        assertThat(requests).hasValue(1);
        verify(repository, never()).save(any());
    }

    @Test
    void timeoutIsExplicitAndNotRetried() {
        when(settings.getInt(ConfigKeys.CINEMA_AI_EDITORIAL_TIMEOUT_SECONDS)).thenReturn(1);
        WebClient webClient = WebClient.builder().exchangeFunction(request -> {
            requests.incrementAndGet();
            return Mono.never();
        }).build();
        service = new RecordEditorialAiService(catalog, repository, reviews, publisher, settings, webClient);

        assertThatThrownBy(() -> service.generate(1L, false))
                .isInstanceOf(DbWorldException.class)
                .hasMessageContaining("did not respond within 1 seconds");
        assertThat(requests).hasValue(1);
        verify(repository, never()).save(any());
    }

    @Test
    void statusRecognizesImplicitLatestTag() {
        responses.add(ClientResponse.create(HttpStatus.OK).header("Content-Type", "application/json")
                .body("{\"models\":[{\"name\":\"test-model:latest\"}]}").build());

        assertThat(service.status().ready()).isTrue();
    }

    @Test
    void existingManualContentStillRequiresConfirmation() {
        entity.setEditorialSource("MANUAL");
        entity.setEditorialNote("Existing manual note");

        assertThatThrownBy(() -> service.generate(1L, false))
                .isInstanceOf(DbWorldException.class)
                .hasMessageContaining("Confirm regeneration");
        assertThat(requests).hasValue(0);
        verify(repository, never()).save(any());
    }
}
