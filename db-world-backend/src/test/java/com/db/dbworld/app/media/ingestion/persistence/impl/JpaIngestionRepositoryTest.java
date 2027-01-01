package com.db.dbworld.app.media.ingestion.persistence.impl;

import com.db.dbworld.app.media.ingestion.entity.IngestionJobEntity;
import com.db.dbworld.app.media.ingestion.model.IngestionContext;
import com.db.dbworld.app.media.ingestion.model.IngestionRequest;
import com.db.dbworld.app.media.ingestion.repository.IngestionJobRepository;
import com.db.dbworld.app.media.ingestion.tracking.MirrorStatus;
import com.db.dbworld.app.media.ingestion.tracking.TrackingService;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import tools.jackson.databind.ObjectMapper;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;

class JpaIngestionRepositoryTest {
    @Test
    void persistsPartialTransferAndSafeCompletionSnapshotWithoutRequestSecrets() {
        IngestionJobRepository jobs = mock(IngestionJobRepository.class);
        TrackingService tracking = mock(TrackingService.class);
        ObjectMapper mapper = new ObjectMapper();
        when(tracking.getAll()).thenReturn(Map.of("job", Map.of(
                "status", "FAILED", "elapsedMs", 5000, "pausedMs", 1000,
                "transfer", Map.of("downloaded", 10000L, "total", 20000L))));
        IngestionContext context = new IngestionContext();
        context.setJobId("job");
        context.setStatus(MirrorStatus.FAILED);
        IngestionRequest request = new IngestionRequest();
        request.setUrlProtected(true);
        request.setPassword("test-secret");
        context.setRequest(request);

        new JpaIngestionRepository(jobs, mapper, tracking).save(context);

        ArgumentCaptor<IngestionJobEntity> entity = ArgumentCaptor.forClass(IngestionJobEntity.class);
        verify(jobs).save(entity.capture());
        assertThat(entity.getValue().getDownloadedBytes()).isEqualTo(10000);
        assertThat(entity.getValue().getTotalBytes()).isEqualTo(20000);
        assertThat(entity.getValue().getUrlProtected()).isTrue();
        assertThat(entity.getValue().getTrackingSnapshotJson()).contains("\"elapsedMs\":5000")
                .doesNotContain("test-secret");
    }
}
