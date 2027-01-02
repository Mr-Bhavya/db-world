package com.db.dbworld.app.media.ingestion.processing.strategy;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import com.db.dbworld.app.media.enrichment.TrackFilter;
import com.db.dbworld.app.media.enrichment.SmartTrackFilterService;
import com.db.dbworld.app.media.enrichment.TmdbMediaEnrichmentService;
import com.db.dbworld.app.media.info.dto.MediaFileDto;
import com.db.dbworld.app.media.info.service.MediaInfoService;
import com.db.dbworld.app.media.ingestion.model.DownloadResult;
import com.db.dbworld.app.media.ingestion.model.IngestionContext;
import com.db.dbworld.app.media.ingestion.model.IngestionRequest;
import com.db.dbworld.app.media.ingestion.processing.fs.FileStorageService;
import com.db.dbworld.app.media.ingestion.tracking.TrackingService;
import com.db.dbworld.app.stream.tag.MediaTagResolver;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class FfmpegProcessingStrategyNamingTest {
    @TempDir Path temp;

    @Test
    void processingFailurePreservesEnrichmentErrorDetails() throws Exception {
        Path source = Files.writeString(temp.resolve("Movie.mkv"), "source");
        var context = new IngestionContext();
        context.setJobId("job");
        context.setRequest(new IngestionRequest());
        context.setDownload(DownloadResult.success("download", source, "Movie.mkv", Files.size(source)));
        var storage = mock(FileStorageService.class);
        var mediaInfo = mock(MediaInfoService.class);
        var enrichment = mock(TmdbMediaEnrichmentService.class);
        var filter = mock(SmartTrackFilterService.class);
        var tracking = mock(TrackingService.class);
        when(storage.resolveTempDir(context)).thenReturn(temp);
        when(mediaInfo.collectSourceMediaInfo(source))
                .thenReturn(MediaFileDto.builder().fileSize(Files.size(source)).tracks(List.of()).build());
        when(enrichment.enrich(source, null, null, null, null, "job"))
                .thenThrow(new IllegalStateException("FFmpeg exited with code 1: Invalid data found"));
        var strategy = new FfmpegProcessingStrategy(storage, mediaInfo, enrichment, null, filter,
                null, null, tracking, null);

        var result = strategy.process(context);

        assertThat(result.isSuccess()).isFalse();
        assertThat(result.getErrorMessage())
                .isEqualTo("Media enrichment failed: FFmpeg exited with code 1: Invalid data found");
        assertThat(Files.readString(source)).isEqualTo("source");
    }

    @Test
    void readableCanonicalNameUsesOriginalNameRatherThanTheEnrichmentTempName() {
        var enrichment = org.mockito.Mockito.mock(com.db.dbworld.app.media.enrichment.TmdbMediaEnrichmentService.class);
        var context = new com.db.dbworld.app.media.ingestion.model.IngestionContext();
        context.setRequest(new com.db.dbworld.app.media.ingestion.model.IngestionRequest());
        org.mockito.Mockito.when(enrichment.resolveNamingInfo(null, null, null, null)).thenReturn(java.util.Optional.empty());
        var strategy = new FfmpegProcessingStrategy(null, null, enrichment, null, null, null, null, null, null);
        var info = com.db.dbworld.app.media.info.dto.MediaFileDto.builder()
                .technicalInfo(MediaTagResolver.buildTechnicalInfo("Example.Film.2026.1080p.WEB-DL.x265.mkv"))
                .tracks(List.of(com.db.dbworld.app.media.info.dto.TrackDto.builder()
                        .type("Video").format("HEVC").width(1918).height(800).bitDepth(10).build())).build();
        assertThat(strategy.buildCanonicalFileName(context, temp.resolve("enriched-random.mkv"), info))
                .isEqualTo("Example Film (2026) - 1080p - H265 - 10-bit - WEB-DL.mkv");
    }

    @Test
    void repeatImportsKeepTheirContentsInSequentialVersions() throws Exception {
        Path destination = Files.createDirectory(temp.resolve("final"));
        Path first = Files.writeString(temp.resolve("Movie (2026) - 1080p.mkv"), "first");
        Path firstOutput = FfmpegProcessingStrategy.promoteVersioned(first, destination);
        Path second = Files.writeString(temp.resolve(first.getFileName()), "second");
        Path secondOutput = FfmpegProcessingStrategy.promoteVersioned(second, destination);
        Path third = Files.writeString(temp.resolve(first.getFileName()), "second");
        Path thirdOutput = FfmpegProcessingStrategy.promoteVersioned(third, destination);
        assertThat(secondOutput.getFileName().toString()).isEqualTo("Movie (2026) - 1080p - v2.mkv");
        assertThat(thirdOutput.getFileName().toString()).isEqualTo("Movie (2026) - 1080p - v3.mkv");
        assertThat(Files.readString(firstOutput)).isEqualTo("first");
        assertThat(Files.readString(secondOutput)).isEqualTo("second");
        assertThat(Files.readString(thirdOutput)).isEqualTo("second");
    }

    @Test
    void sourceAssignmentsFollowLanguageFilteringAndReordering() {
        var source = MediaTagResolver.buildTechnicalInfo("Movie.Video.BluRay.A1.ZEE5.WEB-DL.A2.BluRay.mkv");
        var filter = TrackFilter.builder().keepAudioLanguages(List.of("eng", "hin"))
                .allAudioTracks(List.of(
                        new TrackFilter.TrackInfo("hin", "aac", 0, 2, null, false, false),
                        new TrackFilter.TrackInfo("eng", "aac", 0, 2, null, false, true))).build();
        var mapped = FfmpegProcessingStrategy.remapAudioSources(source, filter);
        assertThat(mapped.audioSources()).extracting(s -> s.source()).containsExactly("BluRay", "WEB-DL");
        assertThat(mapped.audioSources()).extracting(s -> s.track()).containsExactly(1, 2);
    }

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
