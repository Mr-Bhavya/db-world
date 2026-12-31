package com.db.dbworld.app.media.ingestion.processing.strategy;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class FfmpegProcessingStrategyNamingTest {

    @Test
    void keepsOnlyTitleAndReleaseYearWhenTechnicalTagsArePresent() {
        assertThat(FfmpegProcessingStrategy.inferCompactTitle(
                "Hello Kadhal (2026) 1080p 10bit DS4K ZEE5 WEBRip x265-BunnyJMB.mkv"))
                .isEqualTo("Hello Kadhal 2026");
    }

    @Test
    void keepsTitleBeforeResolutionWhenYearIsMissing() {
        assertThat(FfmpegProcessingStrategy.inferCompactTitle(
                "Documentary.Title.1080p.BluRay.x264-Group.mkv"))
                .isEqualTo("Documentary.Title");
    }
}
