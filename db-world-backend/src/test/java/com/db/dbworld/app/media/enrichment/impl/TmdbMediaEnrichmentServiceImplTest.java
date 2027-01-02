package com.db.dbworld.app.media.enrichment.impl;

import com.db.dbworld.app.cinema.catalog.repository.RecordRepository;
import com.db.dbworld.app.media.enrichment.TrackFilter;
import com.db.dbworld.app.media.ingestion.tracking.TrackingService;
import com.db.dbworld.core.exception.ProcessExecutionException;
import com.db.dbworld.core.processor.ProcessExecutor;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.test.util.ReflectionTestUtils;
import tools.jackson.databind.ObjectMapper;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;

class TmdbMediaEnrichmentServiceImplTest {
    @TempDir Path temp;
    private final ProcessExecutor executor = mock(ProcessExecutor.class);

    private TmdbMediaEnrichmentServiceImpl service() {
        var service = new TmdbMediaEnrichmentServiceImpl(mock(RecordRepository.class), executor,
                mock(TrackingService.class), new ObjectMapper());
        ReflectionTestUtils.setField(service, "self", service);
        return service;
    }

    @Test
    void scrubsWithoutCatalogMetadataAndRestoresLanguageAndForcedFlags() throws Exception {
        Path input = Files.writeString(temp.resolve("source.mp4"), "input");
        AtomicReference<List<String>> command = new AtomicReference<>();
        doAnswer(invocation -> {
            List<String> args = invocation.getArgument(0);
            command.set(List.copyOf(args));
            Files.writeString(Path.of(args.getLast()), "processed");
            return null;
        }).when(executor).executeFfmpegCommand(anyList(), any(), any());
        var filter = TrackFilter.builder()
                .allAudioTracks(List.of(new TrackFilter.TrackInfo("hin", "aac", 0, 2, null, false, true)))
                .allSubTracks(List.of(new TrackFilter.TrackInfo("eng", "srt", 0, 0, null, true, true)))
                .build();
        Path output = service().enrich(input, null, null, null, filter, "job");
        assertThat(Files.readString(output)).isEqualTo("processed");
        assertThat(command.get()).containsSubsequence("-map_metadata", "-1", "-map_metadata:s", "-1", "-map_chapters", "-1");
        assertThat(command.get()).containsSubsequence("-metadata:s:a:0", "language=hin");
        assertThat(command.get()).containsSubsequence("-metadata:s:s:0", "language=eng");
        assertThat(command.get()).containsSubsequence("-disposition:s:0", "forced");
        assertThat(command.get()).containsSubsequence("-movflags", "+faststart");
    }

    @Test
    void ffmpegFailureDoesNotReportTheOriginalAsProcessed() throws Exception {
        Path input = Files.writeString(temp.resolve("source.mp4"), "input");
        doThrow(new ProcessExecutionException("failed")).when(executor).executeFfmpegCommand(anyList(), any(), any());
        assertThatThrownBy(() -> service().enrich(input, null, null, null, null, "job"))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("failed");
        assertThat(Files.readString(input)).isEqualTo("input");
    }

    @Test
    void mkvRetriesWithoutSubtitlesAfterUnsupportedSubtitleFailure() throws Exception {
        Path input = Files.writeString(temp.resolve("source.mkv"), "input");
        AtomicReference<Integer> calls = new AtomicReference<>(0);
        doAnswer(invocation -> {
            int call = calls.updateAndGet(value -> value + 1);
            if (call == 1) {
                throw new ProcessExecutionException("Process failed with exit code 218");
            }
            List<String> args = invocation.getArgument(0);
            Files.writeString(Path.of(args.getLast()), "processed");
            return null;
        }).when(executor).executeFfmpegCommand(anyList(), any(), any());

        var filter = TrackFilter.builder()
                .keepAudioLanguages(List.of("hin", "eng"))
                .keepSubtitleLanguages(List.of("hin", "eng"))
                .subStreamCounts(java.util.Map.of("hin", 1, "eng", 3))
                .build();

        Path output = service().enrich(input, null, null, null, filter, "job");

        assertThat(Files.readString(output)).isEqualTo("processed");
        verify(executor, times(2)).executeFfmpegCommand(anyList(), any(), any());
        verify(executor).executeFfmpegCommand(
                argThat(command -> command.contains("-map")
                        && command.contains("-0:s")
                        && command.stream().noneMatch(arg -> arg.startsWith("-metadata:s:s:")
                        || arg.startsWith("-disposition:s:s:")
                        || arg.startsWith("0:s:"))),
                any(), any());
    }
}
