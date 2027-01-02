package com.db.dbworld.app.media.ingestion.processing.strategy;

import com.db.dbworld.app.admin.config.registry.ConfigKeys;
import com.db.dbworld.app.admin.config.service.SettingsService;
import com.db.dbworld.app.media.enrichment.SmartTrackFilterService;
import com.db.dbworld.app.media.enrichment.TmdbMediaEnrichmentService;
import com.db.dbworld.app.media.enrichment.TrackFilter;
import com.db.dbworld.app.media.info.dto.MediaFileDto;
import com.db.dbworld.app.media.info.dto.MediaTechnicalInfo;
import com.db.dbworld.app.media.info.dto.TrackDto;
import com.db.dbworld.app.media.info.service.MediaInfoService;
import com.db.dbworld.app.media.info.util.ResolutionUtil;
import com.db.dbworld.app.media.ingestion.model.IngestionContext;
import com.db.dbworld.app.media.ingestion.model.ProcessingResult;
import com.db.dbworld.app.media.ingestion.processing.fs.FileStorageService;
import com.db.dbworld.app.media.ingestion.spi.ProcessingStrategy;
import com.db.dbworld.app.media.ingestion.tracking.FileSubStep;
import com.db.dbworld.app.media.ingestion.tracking.TrackingService;
import com.db.dbworld.app.cinema.catalog.tags.services.NewContentTaggingService;
import com.db.dbworld.app.media.link.SymlinkService;
import com.db.dbworld.app.media.storyboard.StoryboardService;
import com.db.dbworld.app.stream.tag.MediaTagResolver;
import com.db.dbworld.utils.PathSanitizer;
import lombok.RequiredArgsConstructor;
import lombok.extern.log4j.Log4j2;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.FileAlreadyExistsException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/**
 * Moves the downloaded file from temp to the final directory, then:
 *  1. Embeds TMDB cover art (poster / episode still) via FFmpeg
 *  2. Renames the file for TV series: {Title}.S{SS}E{EE}.{EpisodeName}.{ext}
 *  3. Sets FFmpeg metadata title (episode name for series, movie title for films)
 *  4. Collects and persists MediaInfo metadata via MediaInfoService
 *
 * Order = 10 → runs after ExtractionProcessingStrategy (Order = 1).
 */
@Log4j2
@Component
@Order(10)
@RequiredArgsConstructor
public class FfmpegProcessingStrategy implements ProcessingStrategy {
    private static final Pattern SEASON_EPISODE_PATTERN = Pattern.compile("(?i)[._ -]S(\\d{2})E(\\d{2})(?:[._ -]|$)");
    private static final Pattern RELEASE_YEAR_PATTERN = Pattern.compile("(?i)(?:^|[ ._\\[(])(19|20)\\d{2}(?:$|[ ._\\])])");
    private static final Pattern RESOLUTION_PATTERN = Pattern.compile("(?i)(?:^|[ ._\\[(])(\\d{3,4}p|4k|8k|uhd)(?:$|[ ._\\])])");
    private static final Set<String> MEDIA_EXTENSIONS = Set.of(
            "mkv", "mp4", "avi", "mov", "ts", "m2ts", "m4v", "wmv", "flv", "webm", "mpg", "mpeg"
    );
    private final FileStorageService         fileStorageService;
    private final MediaInfoService           mediaInfoService;
    private final TmdbMediaEnrichmentService enrichmentService;
    private final SymlinkService             symlinkService;
    private final SmartTrackFilterService    smartTrackFilterService;
    private final StoryboardService          storyboardService;
    private final NewContentTaggingService   newContentTaggingService;
    private final TrackingService            trackingService;
    private final SettingsService            settingsService;

    @Override
    public boolean supports(IngestionContext ctx) {
        return ctx.getDownload() != null && ctx.getDownload().isSuccess()
                && ctx.getDownload().getFilePath() != null;
    }

    @Override
    public ProcessingResult process(IngestionContext ctx) {
        log.debug("[{}] FfmpegProcessingStrategy.process — sourceFile={}",
                ctx.getJobId(),
                ctx.getDownload() != null ? ctx.getDownload().getFilePath() : null);
        ProcessingResult result = new ProcessingResult();
        try {
            Path sourceFile = ctx.getDownload().getFilePath();
            if (sourceFile == null) {
                result.setSuccess(false);
                result.setErrorMessage("Source file path is null");
                return result;
            }
            // After ZIP extraction the path is a directory — process every media file inside
            if (Files.isDirectory(sourceFile)) {
                return processDirectory(ctx, sourceFile);
            }
            if (!Files.exists(sourceFile)) {
                result.setSuccess(false);
                result.setErrorMessage("Downloaded temp file not found: " + sourceFile);
                return result;
            }
            trackingService.initFiles(ctx.getJobId(), List.of(sourceFile.getFileName().toString()));
            ProcessingResult single = processSingleFile(ctx, sourceFile, 1);
            trackingService.finishFile(ctx.getJobId(), 1, single.isSuccess());
            return single;
        } catch (IOException e) {
            log.error("[{}] FfmpegProcessingStrategy failed: {}", ctx.getJobId(), e.getMessage(), e);
            ctx.logError("FFMPEG", "Failed: " + e.getMessage());
            result.setSuccess(false);
            result.setErrorMessage(e.getMessage());
            return result;
        }
    }

    // ── Multi-file: after ZIP/RAR extraction ─────────────────────────────────

    private ProcessingResult processDirectory(IngestionContext ctx, Path dir) throws IOException {
        List<Path> mediaFiles;
        try (var stream = Files.walk(dir)) {
            mediaFiles = stream
                    .filter(Files::isRegularFile)
                    .filter(p -> MEDIA_EXTENSIONS.contains(extension(p.getFileName().toString()).toLowerCase(Locale.ROOT)))
                    .sorted()
                    .collect(Collectors.toList());
        }

        if (mediaFiles.isEmpty()) {
            ProcessingResult result = new ProcessingResult();
            result.setSuccess(false);
            result.setErrorMessage("No media files found in extracted directory: " + dir);
            return result;
        }

        Integer originalSeason  = ctx.getRequest().getSeason();
        Integer originalEpisode = ctx.getRequest().getEpisode();

        // Partition: episode files carry a detectable SxxExx pattern; everything else
        // is an extra/sample/featurette.
        List<Path> episodeFiles = mediaFiles.stream()
                .filter(f -> detectFromFilename(f) != null)
                .collect(Collectors.toList());

        boolean playlistJob = ctx.getRequest().getPlaylistItems() != null
                && !ctx.getRequest().getPlaylistItems().isEmpty();

        List<Path> toProcess;
        boolean perFileEpisode;
        if (playlistJob) {
            // A playlist is an explicit N-file job — process EVERY downloaded file (not just the
            // largest), deriving each file's season/episode from its SxxExx name when present.
            toProcess = mediaFiles;
            perFileEpisode = true;
        } else if (!episodeFiles.isEmpty()) {
            // Season pack (one or more episodes): process each detected episode with its
            // OWN season/episode, ignoring any single value on the request; skip files
            // without an SxxExx pattern so samples/extras don't collide or mis-tag.
            toProcess = episodeFiles;
            perFileEpisode = true;
            int skipped = mediaFiles.size() - episodeFiles.size();
            if (skipped > 0) {
                ctx.log("FFMPEG", "Skipping " + skipped + " non-episode file(s) without an SxxExx pattern");
            }
        } else {
            // No episodes detected → single title (movie / single file). Pick the largest
            // media file so a bundled "sample" clip is ignored, keeping the user's
            // season/episode (if any) for that one file.
            Path main = mediaFiles.stream()
                    .max(Comparator.comparingLong(this::sizeQuietly))
                    .orElse(mediaFiles.getFirst());
            toProcess = List.of(main);
            perFileEpisode = false;
            if (mediaFiles.size() > 1) {
                ctx.log("FFMPEG", "No SxxExx episodes detected — processing largest file: " + main.getFileName());
            }
        }

        ctx.log("FFMPEG", "Processing " + toProcess.size() + " of " + mediaFiles.size() + " media file(s)");

        // Register the files up front so the UI can render the full per-file breakdown
        // (N of M) immediately, before any single file starts processing.
        trackingService.initFiles(ctx.getJobId(),
                toProcess.stream().map(p -> p.getFileName().toString()).collect(Collectors.toList()));

        Path lastFinalFile = null;
        Map<String, Object> lastMediaInfo = null;
        int successCount = 0;
        int fileIndex = 0;

        for (Path file : toProcess) {
            fileIndex++;
            if (perFileEpisode) {
                EpisodeRef ref = detectFromFilename(file);
                if (ref != null) {
                    ctx.getRequest().setSeason(ref.season());
                    ctx.getRequest().setEpisode(ref.episode());
                } else {
                    // No SxxExx in the name (e.g. a playlist item with no episode metadata) —
                    // keep the request's own season/episode (may be null → processed untagged).
                    ctx.getRequest().setSeason(originalSeason);
                    ctx.getRequest().setEpisode(originalEpisode);
                }
            }

            ctx.log("FFMPEG", "Processing (" + fileIndex + "/" + toProcess.size() + "): " + file.getFileName());
            try {
                ProcessingResult fileResult = processSingleFile(ctx, file, fileIndex);
                trackingService.finishFile(ctx.getJobId(), fileIndex, fileResult.isSuccess());
                if (fileResult.isSuccess()) {
                    lastFinalFile = fileResult.getFinalFile();
                    lastMediaInfo = fileResult.getMediaInfo();
                    successCount++;
                } else {
                    ctx.logError("FFMPEG", "Failed on " + file.getFileName() + ": " + fileResult.getErrorMessage());
                }
            } catch (Exception e) {
                trackingService.finishFile(ctx.getJobId(), fileIndex, false);
                ctx.logError("FFMPEG", "Error on " + file.getFileName() + ": " + e.getMessage());
            }

            // Restore original request values for the next iteration
            ctx.getRequest().setSeason(originalSeason);
            ctx.getRequest().setEpisode(originalEpisode);
        }

        ProcessingResult result = new ProcessingResult();
        if (successCount == 0) {
            result.setSuccess(false);
            result.setErrorMessage("No media files were processed successfully in " + dir);
        } else {
            result.setFinalFile(lastFinalFile);
            result.setMediaInfo(lastMediaInfo);
            result.setSuccess(true);
            ctx.log("FFMPEG", "Completed: " + successCount + "/" + toProcess.size() + " file(s) processed");
        }
        return result;
    }

    private long sizeQuietly(Path p) {
        try { return Files.size(p); } catch (IOException e) { return 0L; }
    }

    // ── Single-file processing ────────────────────────────────────────────────

    private ProcessingResult processSingleFile(IngestionContext ctx, Path sourceFile, int fileIndex) throws IOException {
        ProcessingResult result = new ProcessingResult();
        MediaTechnicalInfo technicalInfo = MediaTagResolver.buildTechnicalInfo(
                sourceFile.getFileName().toString());
        MediaFileDto sourceInfo = mediaInfoService.collectSourceMediaInfo(sourceFile);
        technicalInfo = MediaTagResolver.withLanguageAudioProviders(technicalInfo, sourceInfo.getTracks().stream()
                .filter(track -> "Audio".equals(track.getType())).map(TrackDto::getLanguage).toList());
        technicalInfo = new MediaTechnicalInfo(technicalInfo.originalFileName(), technicalInfo.videoSource(),
                technicalInfo.audioSources(), technicalInfo.detectedSources(), technicalInfo.platforms(),
                technicalInfo.presentationTags(), technicalInfo.releaseGroup(), technicalInfo.ambiguous(),
                new MediaTechnicalInfo.SourceFile(sourceInfo.getFileSize(), Files.probeContentType(sourceFile),
                        sourceInfo.getTracks().stream().map(track ->
                                new MediaTechnicalInfo.SourceTrack(track.getType(), track.getRawMediaInfo())).toList()),
                technicalInfo.videoPlatforms());

        // ── 1. Stage file in temp working directory ────────────────────
        Path workingFile = stageForProcessing(ctx, sourceFile);
        TrackFilter effectiveFilter = smartTrackFilterService.resolve(
                workingFile, ctx.getRequest().getTrackFilter());
        technicalInfo = remapAudioSources(technicalInfo, effectiveFilter);

        // ── 2. TMDB enrichment: cover art + series naming + metadata ───
        trackingService.startFileSubStep(ctx.getJobId(), fileIndex, FileSubStep.FFMPEG);
        Path stagedFile = enrichWithTmdb(ctx, workingFile, effectiveFilter);

        // ── 3. Collect metadata, rename in temp, then move to final ────
        // Clean up orphan records left by any previous failed run for this record
        purgeOrphanTempRecords(ctx, stagedFile.getParent());

        trackingService.startFileSubStep(ctx.getJobId(), fileIndex, FileSubStep.MEDIA_INFO);
        MediaFileDto mediaInfo = mediaInfoService.collectAndPersist(
                stagedFile,
                ctx.getRecordId(),
                ctx.getJobId(),
                technicalInfo
        );
        ctx.log("MEDIA_INFO", "Persisted: id=" + mediaInfo.getId()
                + ", tracks=" + (mediaInfo.getTracks() != null ? mediaInfo.getTracks().size() : 0));

        // Track the most-recently persisted DTO so we can roll back on failure
        MediaFileDto latestDto = mediaInfo;
        try {
            Path canonicalTempFile = renameCanonicalFile(ctx, stagedFile, mediaInfo);
            MediaFileDto canonicalDto = canonicalTempFile.equals(stagedFile)
                    ? mediaInfo
                    : recollectMediaInfo(ctx, stagedFile, canonicalTempFile, mediaInfo);
            latestDto = canonicalDto;

            Path finalFile = moveToFinalLocation(ctx, canonicalTempFile);
            MediaFileDto finalDto = finalFile.equals(canonicalTempFile)
                    ? canonicalDto
                    : repersistAtFinalLocation(ctx, canonicalTempFile, finalFile, canonicalDto);
            latestDto = finalDto;
            trackingService.updateFilePercent(ctx.getJobId(), fileIndex, FileSubStep.MEDIA_INFO, 100);

            symlinkService.create(finalDto.getId(), finalDto.getFilePath());

            // Scrub-preview storyboard (best-effort; never fails ingestion). Admin-toggleable.
            if (settingsService.getBoolean(ConfigKeys.INGESTION_STORYBOARD_ENABLED)) {
                try {
                    ctx.log("STORYBOARD", "Generating scrub-preview storyboard…");
                    trackingService.startFileSubStep(ctx.getJobId(), fileIndex, FileSubStep.STORYBOARD);
                    storyboardService.generate(finalDto.getId(), finalFile, resolveDurationMs(finalDto),
                            (done, total) -> {
                                ctx.log("STORYBOARD", done + "/" + total + " tiles");
                                trackingService.updateFilePercent(ctx.getJobId(), fileIndex,
                                        FileSubStep.STORYBOARD, total > 0 ? done * 100.0 / total : 0);
                            });
                } catch (Exception e) {
                    ctx.logError("STORYBOARD", "Generation failed (non-fatal): " + e.getMessage());
                }
            } else {
                ctx.log("STORYBOARD", "Storyboard generation disabled in settings — skipping");
            }

            // Flag new season/episode so the record resurfaces on the home rail (TV only; best-effort).
            try {
                EpisodeRef ref = resolveEpisodeRef(ctx, finalFile);
                newContentTaggingService.evaluate(ctx.getRecordId(), finalDto.getId(),
                        ref != null ? ref.season() : null, ref != null ? ref.episode() : null);
            } catch (Exception e) {
                ctx.logError("NEW_CONTENT", "New-content flagging failed (non-fatal): " + e.getMessage());
            }

            log.info("[{}] FFmpeg processing complete — finalFile={}, mediaFileId={}",
                    ctx.getJobId(), finalFile.getFileName(), finalDto.getId());

            result.setFinalFile(finalFile);
            result.setSuccess(true);
            result.setMediaInfo(toMediaInfoMap(finalDto));
            return result;

        } catch (Exception e) {
            // Roll back the persisted media-file record so it doesn't appear as an orphan in the UI
            String orphanPath = latestDto.getFilePath();
            if (orphanPath != null) {
                log.error("[{}] FFmpeg processing failed — rolling back orphan media-file record: {}",
                        ctx.getJobId(), orphanPath, e);
                ctx.logError("FFMPEG", "Rolling back orphan media-file record: " + orphanPath);
                try {
                    mediaInfoService.deleteByFilePath(orphanPath);
                } catch (Exception rollbackEx) {
                    log.warn("[{}] Rollback of orphan record failed for {}: {}",
                            ctx.getJobId(), orphanPath, rollbackEx.getMessage(), rollbackEx);
                }
            } else {
                log.error("[{}] FFmpeg processing failed (no orphan to roll back)", ctx.getJobId(), e);
            }
            if (e instanceof IOException) throw (IOException) e;
            throw new IOException(e);
        }
    }

    private EpisodeRef detectFromFilename(Path file) {
        Matcher matcher = SEASON_EPISODE_PATTERN.matcher(file.getFileName().toString());
        if (!matcher.find()) return null;
        try {
            return new EpisodeRef(Integer.parseInt(matcher.group(1)), Integer.parseInt(matcher.group(2)));
        } catch (NumberFormatException e) {
            return null;
        }
    }

    // ──────────────────────────────────────────────────────────────────────────

    private Path enrichWithTmdb(IngestionContext ctx, Path movedFile, TrackFilter effectiveFilter) throws IOException {
        try {
            EpisodeRef episodeRef = resolveEpisodeRef(ctx, movedFile);

            if (episodeRef != null && ctx.getRequest().getSeason() == null) {
                ctx.getRequest().setSeason(episodeRef.season());
                ctx.getRequest().setEpisode(episodeRef.episode());
            }

            Path enriched = enrichmentService.enrich(
                    movedFile,
                    ctx.getRecordId(),
                    episodeRef != null ? episodeRef.season() : null,
                    episodeRef != null ? episodeRef.episode() : null,
                    effectiveFilter,
                    ctx.getJobId()
            );
            if (!enriched.equals(movedFile)) {
                ctx.log("FFMPEG", "Enriched → " + enriched.getFileName());
            } else {
                ctx.log("FFMPEG", "Final file → " + enriched.getFileName());
            }
            return enriched;
        } catch (Exception e) {
            ctx.logError("FFMPEG", "Enrichment failed: " + e.getMessage());
            throw new IOException("Media enrichment failed: " + e.getMessage(), e);
        }
    }

    private MediaFileDto recollectMediaInfo(IngestionContext ctx, Path previousFile, Path canonicalFile,
                                            MediaFileDto previousDto) {
        try {
            mediaInfoService.deleteByFilePath(previousFile.toAbsolutePath().toString());
            MediaFileDto dto = mediaInfoService.collectAndPersist(
                    canonicalFile,
                    ctx.getRecordId(),
                    ctx.getJobId(),
                    previousDto.getTechnicalInfo()
            );
            ctx.log("MEDIA_INFO", "Re-persisted after rename: " + canonicalFile.getFileName());
            return dto;
        } catch (Exception e) {
            throw new RuntimeException(e);
        }
    }

    private MediaFileDto repersistAtFinalLocation(IngestionContext ctx, Path previousFile, Path finalFile,
                                                  MediaFileDto previousDto) {
        try {
            mediaInfoService.deleteByFilePath(previousFile.toAbsolutePath().toString());
            MediaFileDto dto = mediaInfoService.collectAndPersist(
                    finalFile, ctx.getRecordId(), ctx.getJobId(), previousDto.getTechnicalInfo());
            ctx.log("MEDIA_INFO", "Persisted final output: " + finalFile.getFileName());
            return dto;
        } catch (Exception e) {
            throw new RuntimeException(e);
        }
    }

    private Map<String, Object> toMediaInfoMap(MediaFileDto dto) {
        return Map.of(
                "mediaFileId", dto.getId(),
                "fileName", dto.getFileName() != null ? dto.getFileName() : ""
        );
    }

    /** Total runtime in ms from the general track, falling back to the primary video track. */
    private long resolveDurationMs(MediaFileDto dto) {
        if (dto == null) return 0L;
        TrackDto general = dto.getGeneralTrack();
        if (general != null && general.getDuration() != null) return general.getDuration();
        TrackDto video = dto.getPrimaryVideoTrack();
        if (video != null && video.getDuration() != null) return video.getDuration();
        return 0L;
    }

    // Deletes any media-file DB records pointing to the given temp directory that were
    // left behind by a previous failed job for the same record. Non-fatal: logs and continues.
    private void purgeOrphanTempRecords(IngestionContext ctx, Path tempDir) {
        try {
            String tempDirStr = tempDir.toAbsolutePath().toString();
            mediaInfoService.getByRecordId(ctx.getRecordId()).stream()
                    .filter(dto -> dto.getFilePath() != null && dto.getFilePath().startsWith(tempDirStr))
                    .forEach(dto -> {
                        ctx.log("FFMPEG", "Purging orphan media-file from previous run: " + dto.getFilePath());
                        try { mediaInfoService.deleteByFilePath(dto.getFilePath()); } catch (Exception e) {
                            ctx.logError("FFMPEG", "Could not purge orphan: " + e.getMessage());
                        }
                    });
        } catch (Exception e) {
            ctx.logError("FFMPEG", "Orphan purge failed (non-fatal): " + e.getMessage());
        }
    }

    private Path renameCanonicalFile(IngestionContext ctx, Path file, MediaFileDto mediaInfo) throws IOException {
        String desiredName = buildCanonicalFileName(ctx, file, mediaInfo);
        if (desiredName == null || desiredName.isBlank() || desiredName.equals(file.getFileName().toString())) {
            return file;
        }
        Path renamed = file.getParent().resolve(desiredName);
        try {
            Files.move(file, renamed);
        } catch (IOException e) {
            throw new IOException("Failed to rename " + file.getFileName() + " → " + renamed.getFileName() + ": " + e.getMessage(), e);
        }
        ctx.log("FFMPEG", "Canonical rename → " + renamed.getFileName());
        return renamed;
    }

    String buildCanonicalFileName(IngestionContext ctx, Path file, MediaFileDto mediaInfo) {
        String originalName = mediaInfo.getTechnicalInfo() != null ? mediaInfo.getTechnicalInfo().originalFileName() : null;
        Path namingFile = originalName != null ? file.resolveSibling(originalName) : file;
        EpisodeRef episodeRef = resolveEpisodeRef(ctx, namingFile);
        Optional<TmdbMediaEnrichmentService.MediaNamingInfo> namingInfo =
                enrichmentService.resolveNamingInfo(ctx.getRecordId(),
                        episodeRef != null ? episodeRef.season() : null,
                        episodeRef != null ? episodeRef.episode() : null,
                        ctx.getJobId());

        String ext = extension(file.getFileName().toString());
        TrackDto video = mediaInfo.getPrimaryVideoTrack();

        String resolution = video == null ? null : video.getResolutionLabel();
        if (resolution == null && video != null) {
            resolution = ResolutionUtil.compute(video.getWidth(), video.getHeight(), video.getDisplayAspectRatio()).label();
        }
        String bitDepth = normalizeBitDepth(video);

        StringBuilder name = new StringBuilder();
        if (episodeRef != null) {
            String seriesTitle = namingInfo.map(TmdbMediaEnrichmentService.MediaNamingInfo::seriesTitle)
                    .filter(t -> !t.isBlank())
                    .orElseGet(() -> inferSeriesTitle(namingFile, namingInfo));
            name.append(sanitizeToken(seriesTitle))
                    .append(" - S").append(String.format("%02d", episodeRef.season()))
                    .append("E").append(String.format("%02d", episodeRef.episode()));
            namingInfo.map(TmdbMediaEnrichmentService.MediaNamingInfo::episodeName)
                    .filter(t -> !t.isBlank()).ifPresent(episodeName -> name.append(" - ").append(sanitizeToken(episodeName)));
        } else {
            String title = namingInfo.map(TmdbMediaEnrichmentService.MediaNamingInfo::title)
                    .filter(t -> !t.isBlank())
                    .orElseGet(() -> inferCompactTitle(namingFile.getFileName().toString()));
            String releaseYear = namingInfo.map(TmdbMediaEnrichmentService.MediaNamingInfo::releaseYear)
                    .filter(y -> !y.isBlank()).orElse(null);
            if (namingInfo.isEmpty()) {
                String sourceName = namingFile.getFileName().toString();
                Matcher year = RELEASE_YEAR_PATTERN.matcher(sourceName);
                if (year.find()) {
                    releaseYear = sourceName.substring(year.start(1), year.start(1) + 4);
                    if (title.endsWith(releaseYear)) title = title.substring(0, title.length() - 4).replaceAll("[. _]+$", "");
                }
            }
            name.append(sanitizeToken(title));
            if (releaseYear != null) name.append(" (").append(releaseYear).append(")");
        }

        appendSegment(name, resolution);
        appendSegment(name, video != null ? MediaTagResolver.resolveVideoCodec(video.getFormat()) : null);
        if (bitDepth != null && !"8Bit".equals(bitDepth)) {
            appendSegment(name, bitDepth);
        }
        if (mediaInfo.getTechnicalInfo() != null) {
            appendSegment(name, mediaInfo.getTechnicalInfo().videoSource());
        }
        return name.append(".").append(ext.toLowerCase(Locale.ROOT)).toString();
    }

    static String inferCompactTitle(String filename) {
        String base = stripStaticExtension(filename);
        Matcher year = RELEASE_YEAR_PATTERN.matcher(base);
        if (year.find()) {
            int end = year.start(1) + year.group(1).length() + 2;
            return base.substring(0, end).replace("(", "").replace(")", "").trim();
        }
        Matcher resolution = RESOLUTION_PATTERN.matcher(base);
        if (resolution.find()) {
            return base.substring(0, resolution.start(1)).replaceAll("[. _]+$", "").trim();
        }
        return base;
    }

    private Path stageForProcessing(IngestionContext ctx, Path sourceFile) throws IOException {
        Path tempDir = fileStorageService.resolveTempDir(ctx);
        Files.createDirectories(tempDir);

        boolean localSource = ctx.getRequest().getLocalFilePath() != null;
        if (!localSource
                && sourceFile.toAbsolutePath().normalize().startsWith(tempDir.toAbsolutePath().normalize())) {
            return sourceFile;
        }

        Path stagedRoot = localSource ? tempDir.resolve("source-copy") : tempDir;
        Files.createDirectories(stagedRoot);
        Path staged = stagedRoot.resolve(sourceFile.getFileName().toString());
        if (sourceFile.toAbsolutePath().normalize().equals(staged.toAbsolutePath().normalize())) {
            staged = stagedRoot.resolve("copy-" + sourceFile.getFileName());
        }
        ctx.log("FFMPEG", "Staging in temp: " + sourceFile.getFileName() + " → " + tempDir);
        try {
            if (localSource) {
                Files.copy(sourceFile, staged, StandardCopyOption.REPLACE_EXISTING);
            } else {
                Files.move(sourceFile, staged, StandardCopyOption.REPLACE_EXISTING);
            }
        } catch (IOException e) {
            throw new IOException("Failed to stage " + sourceFile.getFileName() + " to temp: " + e.getMessage(), e);
        }
        return staged;
    }

    private Path moveToFinalLocation(IngestionContext ctx, Path file) throws IOException {
        Path finalDir = fileStorageService.resolveFinalDir(ctx);
        Files.createDirectories(finalDir);

        Path normalizedFile     = file.toAbsolutePath().normalize();
        Path normalizedFinalDir = finalDir.toAbsolutePath().normalize();
        if (normalizedFile.getParent() != null
                && normalizedFile.getParent().equals(normalizedFinalDir)) {
            return file; // already in final dir
        }

        Path finalPath = promoteVersioned(file, finalDir);
        if (!finalPath.getFileName().equals(file.getFileName())) {
            ctx.log("FFMPEG", "Duplicate detected — renaming to: " + finalPath.getFileName());
        }
        ctx.log("FFMPEG", "Promoting to final: " + file.getFileName() + " → " + finalDir);
        return finalPath;
    }

    /**
     * Returns a path in {@code targetDir} for the given {@code fileName} that does
     * not currently exist on disk.
     *
     * If {@code fileName} is free → returns it as-is.
     * Otherwise appends " - v2", " - v3", etc. Never replaces an earlier import.
     */
    static synchronized Path promoteVersioned(Path file, Path targetDir) throws IOException {
        String fileName = file.getFileName().toString();
        int dot = fileName.lastIndexOf('.');
        String base = dot > 0 ? fileName.substring(0, dot) : fileName;
        String ext = dot > 0 ? fileName.substring(dot) : "";
        for (int version = 1; version <= 10000; version++) {
            Path candidate = targetDir.resolve(base + (version == 1 ? "" : " - v" + version) + ext);
            if (Files.exists(candidate)) continue;
            try {
                return Files.move(file, candidate);
            } catch (FileAlreadyExistsException e) {
                // Another importer claimed this version. Try the next, without overwriting.
            }
        }
        throw new IOException("No available media version for " + fileName);
    }

    private void appendSegment(StringBuilder builder, String value) {
        if (value != null && !value.isBlank()) {
            builder.append(" - ").append(value);
        }
    }

    static MediaTechnicalInfo remapAudioSources(MediaTechnicalInfo info, TrackFilter filter) {
        if (filter == null || filter.getKeepAudioLanguages() == null || filter.getKeepAudioLanguages().isEmpty()
                || filter.getAllAudioTracks() == null) return info;
        List<MediaTechnicalInfo.AudioSource> mapped = new ArrayList<>();
        int outputTrack = 0;
        for (String language : filter.getKeepAudioLanguages()) {
            for (int inputTrack = 0; inputTrack < filter.getAllAudioTracks().size(); inputTrack++) {
                if (!language.equals(filter.getAllAudioTracks().get(inputTrack).lang())) continue;
                outputTrack++;
                int sourceTrack = inputTrack + 1;
                int targetTrack = outputTrack;
                info.audioSources().stream().filter(s -> s.track() == sourceTrack).findFirst()
                        .ifPresent(s -> mapped.add(new MediaTechnicalInfo.AudioSource(targetTrack, s.source(), s.platforms())));
            }
        }
        return new MediaTechnicalInfo(info.originalFileName(), info.videoSource(), mapped, info.detectedSources(),
                info.platforms(), info.presentationTags(), info.releaseGroup(), info.ambiguous(), info.sourceFile(),
                info.videoPlatforms());
    }

    private String sanitizeToken(String value) {
        if (value == null || value.isBlank()) return null;
        return PathSanitizer.sanitizePathComponent(value)
                .replaceAll("[.\\s]+", " ").trim();
    }

    private String normalizeBitDepth(TrackDto video) {
        if (video == null || video.getBitDepth() == null) return null;
        return video.getBitDepth() == 8 ? "8Bit" : video.getBitDepth() + "-bit";
    }

    private String inferSeriesTitle(Path file, Optional<TmdbMediaEnrichmentService.MediaNamingInfo> namingInfo) {
        String candidate = namingInfo.map(TmdbMediaEnrichmentService.MediaNamingInfo::title)
                .filter(t -> !t.isBlank())
                .orElseGet(() -> stripExt(file.getFileName().toString()));
        return candidate.replaceAll("(?i)[. _-]S\\d{2}E\\d{2}.*$", "").replace('.', ' ').trim();
    }

    private static String stripStaticExtension(String filename) {
        int extension = filename.lastIndexOf('.');
        return extension > 0 ? filename.substring(0, extension) : filename;
    }

    private EpisodeRef resolveEpisodeRef(IngestionContext ctx, Path file) {
        if (ctx.getRequest().getSeason() != null && ctx.getRequest().getEpisode() != null) {
            return new EpisodeRef(ctx.getRequest().getSeason(), ctx.getRequest().getEpisode());
        }
        Matcher matcher = SEASON_EPISODE_PATTERN.matcher(file.getFileName().toString());
        if (!matcher.find()) {
            return null;
        }
        try {
            return new EpisodeRef(Integer.parseInt(matcher.group(1)), Integer.parseInt(matcher.group(2)));
        } catch (NumberFormatException e) {
            return null;
        }
    }

    private record EpisodeRef(int season, int episode) {}

    private String extension(String name) {
        int dot = name.lastIndexOf('.');
        return dot > 0 ? name.substring(dot + 1) : "mkv";
    }

    private String stripExt(String name) {
        int dot = name.lastIndexOf('.');
        return dot > 0 ? name.substring(0, dot) : name;
    }
}
