package com.db.dbworld.app.cinema.editorial;

import com.db.dbworld.app.admin.config.registry.ConfigKeys;
import com.db.dbworld.app.admin.config.service.SettingsService;
import com.db.dbworld.app.admin.scheduler.dto.JobRunSummary;
import com.db.dbworld.app.cinema.catalog.repository.RecordRepository;
import com.db.dbworld.core.exception.DbWorldException;
import org.junit.jupiter.api.Test;
import org.springframework.data.domain.Pageable;
import org.springframework.http.HttpStatus;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class RecordEditorialAiSchedulerTest {
    private final RecordRepository repository = mock(RecordRepository.class);
    private final RecordEditorialAiService service = mock(RecordEditorialAiService.class);
    private final SettingsService settings = mock(SettingsService.class);
    private final RecordEditorialAiScheduler scheduler = new RecordEditorialAiScheduler(repository, service, settings);

    @Test
    void reportsFailureWhenAllRecordsFailValidation() {
        when(settings.getInt(ConfigKeys.CINEMA_AI_EDITORIAL_BATCH_SIZE)).thenReturn(1);
        when(repository.findPublishedIdsWithoutEditorial(any(Pageable.class))).thenReturn(List.of(1L));
        when(service.generate(1L, false)).thenThrow(new DbWorldException(HttpStatus.UNPROCESSABLE_CONTENT, "invalid"));
        JobRunSummary.Builder summary = JobRunSummary.builder();

        assertThatThrownBy(() -> scheduler.run(summary))
                .isInstanceOf(DbWorldException.class)
                .hasMessageContaining("all selected responses failed validation");
        assertThat(summary.build().counters()).containsEntry("failed", 1L).containsEntry("generated", 0L);
    }

    @Test
    void continuesAfterInvalidContentAndReportsPartialSuccess() {
        when(settings.getInt(ConfigKeys.CINEMA_AI_EDITORIAL_BATCH_SIZE)).thenReturn(2);
        when(repository.findPublishedIdsWithoutEditorial(any(Pageable.class))).thenReturn(List.of(1L, 2L));
        when(service.generate(1L, false)).thenThrow(new DbWorldException(HttpStatus.UNPROCESSABLE_CONTENT, "invalid"));
        JobRunSummary.Builder summary = JobRunSummary.builder();

        scheduler.run(summary);

        verify(service).generate(2L, false);
        assertThat(summary.build().counters()).containsEntry("failed", 1L).containsEntry("generated", 1L);
    }
}
