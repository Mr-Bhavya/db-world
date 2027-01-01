package com.db.dbworld.app.media.ingestion.controller;

import com.db.dbworld.app.media.ingestion.entity.IngestionJobEntity;
import com.db.dbworld.app.media.ingestion.queue.IngestionQueueStatusService;
import com.db.dbworld.app.media.ingestion.repository.IngestionJobRepository;
import com.db.dbworld.app.media.ingestion.store.IngestionJobStore;
import com.db.dbworld.app.media.ingestion.tracking.MirrorStatus;
import com.db.dbworld.app.media.ingestion.tracking.TrackingService;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;

import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;

class IngestionJobDetailsTest {
    @Test
    void restoresCompletedSnapshotAndGidAfterLiveStateEviction() {
        IngestionJobEntity entity = new IngestionJobEntity();
        entity.setJobId("job");
        entity.setStatus(MirrorStatus.SUCCESS);
        entity.setGid("saved-gid");
        entity.setFileName("movie.mkv");
        entity.setTotalBytes(4_000_000L);
        entity.setDownloadedBytes(4_000_000L);
        entity.setTrackingSnapshotJson("""
                {"jobId":"job","status":"SUCCESS","elapsedMs":5000,"pausedMs":1000,
                 "transfer":{"downloaded":4000000,"total":4000000},
                 "files":[{"index":1,"name":"movie.mkv","status":"done"}]}
                """);

        Map<String, Object> details = controller(entity).getJobDetails("job").getData();
        assertThat(details).containsEntry("gid", "saved-gid");
        assertThat(details.get("live")).isInstanceOf(Map.class);
        Map<?, ?> snapshot = (Map<?, ?>) details.get("live");
        assertThat(snapshot.get("elapsedMs")).isEqualTo(5000);
        assertThat(snapshot.get("files")).isInstanceOf(List.class);
        Map<?, ?> persisted = (Map<?, ?>) details.get("persisted");
        assertThat(persisted.get("fileName")).isEqualTo("movie.mkv");
        assertThat(persisted.get("totalBytes")).isEqualTo(4_000_000L);
    }

    @Test
    void exposesLegacyHistoryWithoutInventingMissingTransferBytes() {
        IngestionJobEntity entity = new IngestionJobEntity();
        entity.setJobId("old");
        entity.setStatus(MirrorStatus.FAILED);
        Map<String, Object> details = controller(entity).getJobDetails("old").getData();
        assertThat(details).containsKeys("params", "persisted").doesNotContainKey("live");
        assertThat(((Map<?, ?>) details.get("persisted")).get("totalBytes")).isNull();
    }

    private IngestionController controller(IngestionJobEntity entity) {
        TrackingService tracking = mock(TrackingService.class);
        when(tracking.getAll()).thenReturn(Map.of());
        IngestionJobRepository jobs = mock(IngestionJobRepository.class);
        when(jobs.findById(entity.getJobId())).thenReturn(Optional.of(entity));
        IngestionQueueStatusService queue = mock(IngestionQueueStatusService.class);
        when(queue.snapshot()).thenReturn(new IngestionQueueStatusService.QueueStatus(
                null, List.of(), 0, new IngestionQueueStatusService.Aria2Status(false, 0, 0, 0, 0), List.of()));
        return new IngestionController(null, tracking, new IngestionJobStore(), null, jobs,
                null, null, null, null, null, null, null, queue, new ObjectMapper());
    }
}
