package com.db.dbworld.app.media.ingestion.tracking.impl;

import com.db.dbworld.app.media.ingestion.tracking.MirrorStatus;
import org.junit.jupiter.api.Test;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

class InMemoryTrackingServiceTest {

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
