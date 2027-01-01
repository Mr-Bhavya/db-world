package com.db.dbworld.app.media.ingestion.tracking.impl;

import com.db.dbworld.app.media.ingestion.tracking.MirrorStatus;
import com.db.dbworld.app.media.ingestion.tracking.ProgressSnapshot;
import com.db.dbworld.app.media.ingestion.pipeline.PipelineStepType;
import org.junit.jupiter.api.Test;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

class InMemoryTrackingServiceTest {

    @Test
    void retainsDownloadBytesAcrossProcessingAndCompletion() {
        InMemoryTrackingService service = new InMemoryTrackingService();
        service.updateStep("job", PipelineStepType.DOWNLOAD);
        service.updateJobMeta("job", "HTTP", null, "https://example.org/movie", 1L, "Movie");
        service.updateFileName("job", "movie.mkv");
        service.updateProgress("job", ProgressSnapshot.downloading(4_000_000, 4_000_000, 1024, 0));
        service.updateStep("job", PipelineStepType.FFMPEG);
        service.updateProgress("job", new ProgressSnapshot(3000, 3000, 0, 0, "processing"));
        service.complete("job");

        Map<String, Object> summary = castSummary(service.getAll().get("job"));
        assertThat(castSummary(summary.get("transfer"))).containsEntry("downloaded", 4_000_000L)
                .containsEntry("total", 4_000_000L);
        assertThat(castSummary(summary.get("progress"))).containsEntry("downloaded", 3000L);
        assertThat(summary.get("completedAt")).isNotNull();
        assertThat(summary).containsEntry("fileName", "movie.mkv").containsEntry("recordName", "Movie")
                .containsEntry("uri", "https://example.org/movie");
    }

    @Test
    void pausesActiveElapsedAndReportsPausedDuration() throws Exception {
        InMemoryTrackingService service = new InMemoryTrackingService();
        service.updateStatus("job", MirrorStatus.DOWNLOADING);
        Thread.sleep(30);
        long beforePause = longValue(service.getAll().get("job"), "elapsedMs");

        service.updateStatus("job", MirrorStatus.PAUSED);
        Thread.sleep(80);
        Map<String, Object> paused = castSummary(service.getAll().get("job"));
        assertThat(longValue(paused, "elapsedMs"))
                .isLessThanOrEqualTo(longValue(service.getAll().get("job"), "elapsedMs") + 5);
        assertThat(longValue(paused, "pausedForMs")).isGreaterThanOrEqualTo(50);

        service.updateStatus("job", MirrorStatus.DOWNLOADING);
        Thread.sleep(30);
        Map<String, Object> resumed = castSummary(service.getAll().get("job"));
        assertThat(longValue(resumed, "elapsedMs")).isGreaterThan(beforePause);
        assertThat(longValue(resumed, "pausedMs")).isGreaterThanOrEqualTo(50);
        assertThat(longValue(resumed, "pausedForMs")).isZero();
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> castSummary(Object value) {
        return (Map<String, Object>) value;
    }

    private static long longValue(Object value, String key) {
        return ((Number) castSummary(value).get(key)).longValue();
    }

    private static long longValue(Map<String, Object> value, String key) {
        return ((Number) value.get(key)).longValue();
    }
}
