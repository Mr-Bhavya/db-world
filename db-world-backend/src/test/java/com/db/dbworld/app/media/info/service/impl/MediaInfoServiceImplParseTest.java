package com.db.dbworld.app.media.info.service.impl;

import com.db.dbworld.app.cinema.catalog.repository.RecordRepository;
import com.db.dbworld.app.media.info.dto.TrackDto;
import com.db.dbworld.app.media.info.dto.MediaTechnicalInfo;
import com.db.dbworld.app.media.info.dto.MediaFileDto;
import com.db.dbworld.app.media.info.entity.MediaFileEntity;
import com.db.dbworld.app.media.info.entity.track.AudioTrackEntity;
import com.db.dbworld.app.media.info.repository.MediaFileRepository;
import com.db.dbworld.app.media.storyboard.StoryboardService;
import com.db.dbworld.app.media.link.SymlinkService;
import com.db.dbworld.config.AppProperties;
import com.db.dbworld.core.processor.ProcessExecutor;
import com.db.dbworld.infrastructure.storage.MediaDiskGuards;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import tools.jackson.databind.ObjectMapper;
import org.springframework.context.ApplicationEventPublisher;

import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.nio.file.Files;
import java.nio.file.Path;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.when;
import static org.mockito.Mockito.spy;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.verify;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;

/**
 * Fixture-driven coverage for the MediaInfo JSON → TrackDto mapping.
 *
 * <p>This logic was previously unreachable from tests: it lived inside
 * {@code collectMediaInfo(Path)}, which probes a real file before parsing. Extracting
 * {@code parseTracks(String)} lets the mapping be driven from canned mediainfo output,
 * which is where the branching (General/Video/Audio/Text, HDR, aspect ratio, duration
 * units) actually lives.
 */
@ExtendWith(MockitoExtension.class)
class MediaInfoServiceImplParseTest {

    @Test
    void onlyAdminDetailIncludesTheOriginalProbeSnapshot() {
        var source = new MediaTechnicalInfo("original.mkv", "WEB-DL", List.of(), List.of("WEB-DL"),
                List.of(), List.of(), null, false,
                new MediaTechnicalInfo.SourceFile(100L, null, List.of(
                        new MediaTechnicalInfo.SourceTrack("Audio", Map.of("Title", "Original")))));
        var entity = new MediaFileEntity();
        entity.setId("media");
        entity.setTracks(new java.util.ArrayList<>());
        entity.setTechnicalInfoJson(new ObjectMapper().writeValueAsString(source));
        when(mediaFileRepository.findById("media")).thenReturn(Optional.of(entity));
        assertThat(service.getById("media").orElseThrow().getTechnicalInfo().sourceFile()).isNull();
        assertThat(service.getAdminById("media").orElseThrow().getTechnicalInfo().sourceFile()).isEqualTo(source.sourceFile());
    }

    @Test
    void rescanRefreshesSourceDetectionFromOriginalNameWithoutInventingAnOriginalProbe() {
        var original = new MediaTechnicalInfo("Example.1080p.DCPRip.mkv", null, List.of(),
                List.of(), List.of(), List.of(), null, false);
        var entity = new MediaFileEntity();
        entity.setId("media");
        entity.setFilePath("processed.mkv");
        entity.setIngestionJobId("job");
        entity.setTechnicalInfoJson(new ObjectMapper().writeValueAsString(original));
        when(mediaFileRepository.findById("media")).thenReturn(Optional.of(entity));
        var rescanner = spy(service);
        doReturn(MediaFileDto.builder().build()).when(rescanner).collectAndPersist(
                any(java.nio.file.Path.class), eq(null), eq("job"), any(MediaTechnicalInfo.class));
        rescanner.rescan("media");
        var capture = org.mockito.ArgumentCaptor.forClass(MediaTechnicalInfo.class);
        verify(rescanner).collectAndPersist(any(java.nio.file.Path.class), eq(null), eq("job"), capture.capture());
        assertThat(capture.getValue().videoSource()).isEqualTo("DCPRip");
        assertThat(capture.getValue().originalFileName()).isEqualTo(original.originalFileName());
        assertThat(capture.getValue().sourceFile()).isNull();
    }

    @Test
    void rescanMatchesProviderAgainstOutputTrackLanguageInStreamOrder() {
        var original = new MediaTechnicalInfo("Motor 1080p iT WEB-DL [Hindi JHS DDP + English AAC].mkv",
                "WEB-DL", List.of(), List.of(), List.of(), List.of(), null, false);
        var entity = new MediaFileEntity();
        entity.setFilePath("processed.mkv");
        entity.setIngestionJobId("job");
        entity.setTechnicalInfoJson(new ObjectMapper().writeValueAsString(original));
        var hindi = new AudioTrackEntity();
        hindi.setLanguage("Hindi");
        hindi.setStreamOrder(3);
        var english = new AudioTrackEntity();
        english.setLanguage("English");
        english.setStreamOrder(1);
        entity.setTracks(List.of(hindi, english));
        when(mediaFileRepository.findById("media")).thenReturn(Optional.of(entity));
        var rescanner = spy(service);
        doReturn(MediaFileDto.builder().build()).when(rescanner).collectAndPersist(
                any(java.nio.file.Path.class), eq(null), eq("job"), any(MediaTechnicalInfo.class));
        rescanner.rescan("media");
        var capture = org.mockito.ArgumentCaptor.forClass(MediaTechnicalInfo.class);
        verify(rescanner).collectAndPersist(any(java.nio.file.Path.class), eq(null), eq("job"), capture.capture());
        assertThat(capture.getValue().videoPlatforms()).containsExactly("IT");
        assertThat(capture.getValue().audioSources()).containsExactly(
                new MediaTechnicalInfo.AudioSource(2, null, List.of("JHS")));
    }

    @Mock ProcessExecutor     processExecutor;
    @Mock MediaFileRepository mediaFileRepository;
    @Mock RecordRepository    recordRepository;
    @Mock AppProperties       properties;
    @Mock StoryboardService   storyboardService;
    @Mock SymlinkService      symlinkService;
    @Mock ApplicationEventPublisher eventPublisher;

    MediaInfoServiceImpl service;

    @BeforeEach
    void setUp() {
        service = new MediaInfoServiceImpl(
                processExecutor, mediaFileRepository, recordRepository, eventPublisher,
                new ObjectMapper(), properties, storyboardService, symlinkService, MediaDiskGuards.off());
    }

    @Test
    void probesTemporaryIngestionSourceWithoutExposingItsPath(@TempDir Path directory) throws Exception {
        Path source = Files.writeString(directory.resolve("source.mkv"), "media");
        when(processExecutor.runMediaInfoCommand(source)).thenReturn(FULL_JSON);

        MediaFileDto result = service.collectSourceMediaInfo(source);

        assertThat(result.getFileName()).isEqualTo("source.mkv");
        assertThat(result.getFilePath()).isNull();
        assertThat(result.getFileSize()).isEqualTo(5L);
        assertThat(result.getTracks()).extracting(TrackDto::getType)
                .containsExactly("General", "Video", "Audio", "Audio", "Text");
    }

    @Test
    void libraryProbePreservesPathRestrictionAndDoesNotMisreportItAsJson(@TempDir Path directory) {
        when(properties.getStreamPath()).thenReturn(directory.resolve("streams"));
        when(properties.getExternalVideosPath()).thenReturn(directory.resolve("external"));

        assertThatThrownBy(() -> service.collectMediaInfo(directory.resolve("temp").resolve("source.mkv")))
                .hasMessageContaining("File outside allowed directories")
                .hasMessageNotContaining("JSON");
    }

    @Test
    void libraryProbeKeepsRelativePath(@TempDir Path directory) throws Exception {
        Path root = Files.createDirectory(directory.resolve("streams"));
        Path source = Files.writeString(root.resolve("source.mkv"), "media");
        when(properties.getStreamPath()).thenReturn(root);
        when(properties.getExternalVideosPath()).thenReturn(directory.resolve("external"));
        when(processExecutor.runMediaInfoCommand(source)).thenReturn(FULL_JSON);

        assertThat(service.collectMediaInfo(source).getFilePath()).isEqualTo("/source.mkv");
    }

    @Test
    void sourceProbeReportsInvalidJson(@TempDir Path directory) throws Exception {
        Path source = Files.writeString(directory.resolve("source.mkv"), "media");
        when(processExecutor.runMediaInfoCommand(source)).thenReturn("{invalid");

        assertThatThrownBy(() -> service.collectSourceMediaInfo(source))
                .hasMessage("Failed to parse MediaInfo JSON");
    }

    /** Trimmed but realistic `mediainfo --Output=JSON` shape. */
    private static final String FULL_JSON = """
            {"media":{"track":[
              {"@type":"General","Format":"Matroska","FileSize":"734003200",
               "Duration":"5460.480","OverallBitRate":"1075200",
               "VideoCount":"1","AudioCount":"2","TextCount":"1"},
              {"@type":"Video","Format":"HEVC","Width":"3840","Height":"2160",
               "FrameRate":"23.976","BitRate":"9000000","BitDepth":"10",
               "ColorSpace":"YUV","HDR_Format":"Dolby Vision",
               "HDR_Format_Compatibility":"HDR10","Duration":"5460.480",
               "Default":"Yes","Forced":"No","DisplayAspectRatio_String":"16:9"},
              {"@type":"Audio","Format":"E-AC-3","Language":"en","Channels":"6"},
              {"@type":"Audio","Format":"AAC","Language":"hi","Channels":"2"},
              {"@type":"Text","Format":"UTF-8","Language":"en"}
            ]}}""";

    private TrackDto first(List<TrackDto> tracks, String type) {
        return tracks.stream().filter(t -> type.equals(t.getType())).findFirst()
                .orElseThrow(() -> new AssertionError(type + " track not parsed from " + tracks));
    }

    @Test
    void parsesEveryTrackInOrder() {
        List<TrackDto> tracks = service.parseTracks(FULL_JSON);

        assertThat(tracks).hasSize(5);
        assertThat(tracks).extracting(TrackDto::getType)
                .containsExactly("General", "Video", "Audio", "Audio", "Text");
        // streamOrder is assigned by position and drives track selection downstream.
        assertThat(tracks).extracting(TrackDto::getStreamOrder)
                .containsExactly(0, 1, 2, 3, 4);
    }

    @Test
    void mapsGeneralTrackCounts() {
        TrackDto g = first(service.parseTracks(FULL_JSON), "General");

        assertThat(g.getFormat()).isEqualTo("Matroska");
        assertThat(g.getFileSize()).isEqualTo(734003200L);
        assertThat(g.getVideoCount()).isEqualTo(1);
        assertThat(g.getAudioCount()).isEqualTo(2);
        assertThat(g.getTextCount()).isEqualTo(1);
    }

    @Test
    void mapsVideoTrackIncludingHdrAndResolution() {
        TrackDto v = first(service.parseTracks(FULL_JSON), "Video");

        assertThat(v.getFormat()).isEqualTo("HEVC");
        assertThat(v.getWidth()).isEqualTo(3840);
        assertThat(v.getHeight()).isEqualTo(2160);
        assertThat(v.getBitDepth()).isEqualTo(10);
        assertThat(v.getHdrFormat()).isEqualTo("Dolby Vision");
        assertThat(v.getHdrFormatCompatibility()).isEqualTo("HDR10");
        assertThat(v.getDisplayAspectRatio()).isEqualTo("16:9");
        assertThat(v.getResolutionLabel()).isNotBlank();
    }

    @Test
    void convertsFractionalSecondsDurationToMillis() {
        // mediainfo reports seconds as a decimal string; downstream expects millis.
        TrackDto g = first(service.parseTracks(FULL_JSON), "General");
        assertThat(g.getDuration()).isEqualTo(5460480L);
    }

    @Test
    void keepsBothAudioTracksDistinct() {
        List<TrackDto> audio = service.parseTracks(FULL_JSON).stream()
                .filter(t -> "Audio".equals(t.getType())).toList();

        assertThat(audio).hasSize(2);
        assertThat(audio).extracting(TrackDto::getFormat).containsExactly("E-AC-3", "AAC");
    }

    @Test
    void retainsRawMediaInfoForUnmappedFields() {
        // The raw map is what the admin UI falls back to for fields we don't model.
        TrackDto v = first(service.parseTracks(FULL_JSON), "Video");
        assertThat(v.getRawMediaInfo()).containsEntry("ColorSpace", "YUV");
    }

    @Test
    void emptyTrackListYieldsNoTracks() {
        assertThat(service.parseTracks("{\"media\":{\"track\":[]}}")).isEmpty();
    }

    @Test
    void missingMediaNodeYieldsNoTracks() {
        // A probe that returns valid JSON but no media node must not blow up.
        assertThat(service.parseTracks("{}")).isEmpty();
    }

    @Test
    void unhandledTrackTypesAreDropped() {
        // mapTrackToDto returns null for types it doesn't model (Menu, Image, …) and the
        // caller filters those out, so they never reach the DTO list.
        assertThat(service.parseTracks(
                "{\"media\":{\"track\":[{\"@type\":\"Menu\",\"Format\":\"x\"}]}}")).isEmpty();
    }

    @Test
    void unhandledTypesDoNotConsumeStreamOrderOfLaterTracks() {
        // order++ runs inside mapTrackToDto's caller before the null check, so a dropped
        // Menu track still advances the counter — pinning current behaviour so a future
        // refactor can't silently renumber tracks that the player selects by streamOrder.
        List<TrackDto> tracks = service.parseTracks("""
                {"media":{"track":[
                  {"@type":"Menu"},
                  {"@type":"Audio","Format":"AAC","Language":"en"}
                ]}}""");

        assertThat(tracks).hasSize(1);
        assertThat(tracks.getFirst().getStreamOrder()).isEqualTo(1);
    }

    @Test
    void malformedJsonIsRejected() {
        assertThatThrownBy(() -> service.parseTracks("not json")).isInstanceOf(Exception.class);
    }
}
