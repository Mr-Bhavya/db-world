package com.db.dbworld.app.media.info.service.impl;

import com.db.dbworld.app.cinema.catalog.repository.RecordRepository;
import com.db.dbworld.app.cinema.common.events.MediaFilesChangedEvent;
import com.db.dbworld.app.media.info.dto.MediaFileDto;
import com.db.dbworld.app.media.info.dto.MediaFileStatsDto;
import com.db.dbworld.app.media.info.dto.MediaFileSummaryDto;
import com.db.dbworld.app.media.info.dto.MediaTechnicalInfo;
import com.db.dbworld.app.media.info.dto.TrackDto;
import com.db.dbworld.app.media.info.entity.MediaFileEntity;
import com.db.dbworld.app.media.info.entity.track.*;
import com.db.dbworld.app.media.info.repository.MediaFileRepository;
import com.db.dbworld.app.media.info.service.MediaInfoService;
import com.db.dbworld.app.media.info.util.ResolutionUtil;
import com.db.dbworld.app.media.link.SymlinkService;
import com.db.dbworld.app.media.storyboard.StoryboardService;
import com.db.dbworld.app.stream.tag.MediaTagResolver;
import com.db.dbworld.config.AppProperties;
import com.db.dbworld.core.processor.ProcessExecutor;
import com.db.dbworld.infrastructure.storage.MediaDiskGuard;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.log4j.Log4j2;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.dao.IncorrectResultSizeDataAccessException;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.orm.ObjectOptimisticLockingFailureException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.*;
import java.util.concurrent.CompletableFuture;
import java.util.function.Function;
import java.util.stream.Collectors;

@Log4j2
@Service
@RequiredArgsConstructor
public class MediaInfoServiceImpl implements MediaInfoService {

    private final ProcessExecutor processExecutor;
    private final MediaFileRepository mediaFileRepository;
    private final RecordRepository recordRepository;
    private final ApplicationEventPublisher eventPublisher;
    private final ObjectMapper objectMapper;
    private final AppProperties properties;
    private final StoryboardService storyboardService;
    private final SymlinkService symlinkService;
    private final MediaDiskGuard mediaDiskGuard;

    // ──────────────────────────────────────────────────────────────────────────
    // Public API
    // ──────────────────────────────────────────────────────────────────────────

    @Override
    @Transactional
    public MediaFileDto collectAndPersist(Path filePath, Long recordId, String ingestionJobId) {
        return collectAndPersist(filePath, recordId, ingestionJobId, null);
    }

    @Override
    @Transactional
    public MediaFileDto collectAndPersist(Path filePath, Long recordId, String ingestionJobId,
                                          MediaTechnicalInfo technicalInfo) {
        log.debug("collectAndPersist filePath={} recordId={} ingestionJobId={}",
                filePath, recordId, ingestionJobId);
        // This replaces any existing row for the path. With the disk missing, the probe below
        // reads nothing real, so a rescan must not get as far as dropping the old row.
        mediaDiskGuard.requireMountedFor(filePath, "Reading media info");
        String json = getRawJson(filePath);

        // Replace any existing entry for this path (avoids duplicates). Carry the scrub-preview
        // storyboard forward so a re-collect/rescan doesn't drop the thumbnail: stash the sprite
        // before the delete (whose @PostRemove would erase it), copy the geometry onto the new
        // row, then restore the sprite under the new id. A full re-ingest still regenerates it.
        Path stashedSprite = null;
        Integer sbIntervalMs = null, sbCols = null, sbRows = null, sbTileW = null, sbTileH = null, sbCount = null;
        Integer prevSeason = null, prevEpisode = null;
        String replacedId = null;
        MediaTechnicalInfo carriedTechnicalInfo = technicalInfo;
        var existingOpt = mediaFileRepository.findByFilePath(filePath.toAbsolutePath().toString());
        if (existingOpt.isPresent()) {
            MediaFileEntity existing = existingOpt.get();
            replacedId = existing.getId();
            if (carriedTechnicalInfo == null) carriedTechnicalInfo = readTechnicalInfo(existing);
            log.info("Replacing existing MediaInfo entry for {} (id={})",
                    filePath.getFileName(), existing.getId());
            // Carry episode numbers forward so a re-collect/rescan doesn't wipe a value
            // set on ingest or an admin override.
            prevSeason  = existing.getTmdbSeasonNumber();
            prevEpisode = existing.getTmdbEpisodeNumber();
            if (existing.getStoryboardCount() != null) {
                sbIntervalMs = existing.getStoryboardIntervalMs();
                sbCols       = existing.getStoryboardCols();
                sbRows       = existing.getStoryboardRows();
                sbTileW      = existing.getStoryboardTileW();
                sbTileH      = existing.getStoryboardTileH();
                sbCount      = existing.getStoryboardCount();
                stashedSprite = storyboardService.stashSprite(existing.getId());
            }
            mediaFileRepository.delete(existing);
        }

        MediaFileEntity entity = buildEntity(filePath, json, recordId, ingestionJobId);
        if (carriedTechnicalInfo != null) {
            try {
                entity.setTechnicalInfoJson(objectMapper.writeValueAsString(carriedTechnicalInfo));
            } catch (Exception e) {
                log.error("Failed to persist technical info for {}", filePath.getFileName(), e);
                throw new IllegalStateException("Failed to persist media provenance", e);
            }
        }
        // A prior/manual episode value overrides the filename auto-parse from buildEntity.
        if (prevSeason != null || prevEpisode != null) {
            entity.setTmdbSeasonNumber(prevSeason);
            entity.setTmdbEpisodeNumber(prevEpisode);
        }
        if (sbCount != null) {
            entity.setStoryboardIntervalMs(sbIntervalMs);
            entity.setStoryboardCols(sbCols);
            entity.setStoryboardRows(sbRows);
            entity.setStoryboardTileW(sbTileW);
            entity.setStoryboardTileH(sbTileH);
            entity.setStoryboardCount(sbCount);
        }
        MediaFileEntity saved = mediaFileRepository.save(entity);
        if (stashedSprite != null) storyboardService.restoreSprite(stashedSprite, saved.getId());

        // Symlinks are keyed by media-file id, and a re-collect (rescan / re-ingest) assigns a
        // NEW id — leaving the old link orphaned and the new id with none, which breaks
        // streaming and download. Re-point the symlink to the new id and drop the stale one.
        // (First ingest creates its link via the processing pipeline; only re-collects hit this.)
        // Best-effort — never fail persistence over a link.
        if (replacedId != null) {
            try {
                symlinkService.create(saved.getId(), saved.getFilePath());
                if (!replacedId.equals(saved.getId())) {
                    symlinkService.deleteById(replacedId);
                }
            } catch (Exception e) {
                log.warn("collectAndPersist: symlink refresh failed for id={} ({}): {}",
                        saved.getId(), filePath.getFileName(), e.getMessage());
            }
        }

        log.info("MediaInfo persisted: id={}, file={}, tracks={}, recordId={}",
                saved.getId(), filePath.getFileName(), saved.getTracks().size(), recordId);

        // What is playable for this record just changed. Consumed by the media-request
        // auto-fulfiller, which listens AFTER_COMMIT so a rolled-back ingest announces nothing.
        if (recordId != null) {
            eventPublisher.publishEvent(new MediaFilesChangedEvent(recordId));
        }

        return toDto(saved, true);
    }

    @Override
    @Transactional
    public MediaFileDto rescan(String mediaFileId) {
        log.debug("rescan mediaFileId={}", mediaFileId);
        MediaFileEntity existing = mediaFileRepository.findById(mediaFileId)
                .orElseThrow(() -> new IllegalArgumentException("MediaFile not found: " + mediaFileId));

        Path filePath = Path.of(existing.getFilePath());
        Long recordId = existing.getRecord() != null ? existing.getRecord().getId() : null;
        String jobId = existing.getIngestionJobId();

        // Don't delete here — collectAndPersist replaces the existing row for this path and carries
        // the storyboard forward. Deleting first would drop the scrub preview.
        log.info("Rescan re-collecting path={} (id={})", filePath, mediaFileId);
        MediaTechnicalInfo previous = readTechnicalInfo(existing);
        MediaTechnicalInfo refreshed = previous;
        if (previous != null && previous.originalFileName() != null) {
            MediaTechnicalInfo detected = MediaTagResolver.buildTechnicalInfo(previous.originalFileName());
            refreshed = new MediaTechnicalInfo(previous.originalFileName(),
                    previous.videoSource() != null ? previous.videoSource() : detected.videoSource(),
                    previous.audioSources(), detected.detectedSources(), detected.platforms(),
                    detected.presentationTags(), detected.releaseGroup(),
                    previous.videoSource() == null && detected.ambiguous(), previous.sourceFile(),
                    detected.videoPlatforms());
            refreshed = MediaTagResolver.withLanguageAudioProviders(refreshed, existing.getTracks().stream()
                    .filter(AudioTrackEntity.class::isInstance)
                    .sorted(Comparator.comparing(TrackEntity::getStreamOrder, Comparator.nullsLast(Comparator.naturalOrder())))
                    .map(track -> ((AudioTrackEntity) track).getLanguage()).toList());
        }
        return collectAndPersist(filePath, recordId, jobId, refreshed);
    }

    @Override
    @Transactional(readOnly = true)
    public List<MediaFileDto> getByRecordId(Long recordId) {
        return mediaFileRepository.findByRecord_Id(recordId).stream()
                .map(this::toDto)
                .toList();
    }

    @Override
    @Transactional(readOnly = true)
    public Optional<MediaFileDto> getById(String id) {
        return mediaFileRepository.findById(id).map(this::toDto);
    }

    @Override
    @Transactional(readOnly = true)
    public Optional<MediaFileDto> getAdminById(String id) {
        return mediaFileRepository.findById(id).map(entity -> toDto(entity, true));
    }

    @Override
    @Transactional(readOnly = true)
    public Optional<MediaFileDto> getByFilePath(String filePath) {
        // Tolerant lookup — `findByFilePath` returns Optional<> and Spring Data
        // throws IncorrectResultSizeDataAccessException when the DB happens to
        // hold duplicate rows for the same path (a buggy ingestion run can
        // produce them). Fall back to the list variant and take the newest.
        try {
            return mediaFileRepository.findByFilePath(filePath).map(this::toDto);
        } catch (IncorrectResultSizeDataAccessException e) {
            List<MediaFileEntity> dupes = mediaFileRepository.findAllByFilePath(filePath);
            log.warn("getByFilePath: {} duplicate rows for path {} — returning newest",
                    dupes.size(), filePath);
            return dupes.stream()
                    .max(Comparator.comparing(MediaFileEntity::getCreatedAt))
                    .map(this::toDto);
        }
    }

    @Override
    @Transactional
    public void deleteByFilePath(String filePath) {
        log.info("deleteByFilePath path={}", filePath);
        // Two race scenarios this method has to survive:
        //  1. Admin HTTP delete and FileWatcherService's OS-event handler
        //     fire on the same path concurrently. Hibernate cascades through
        //     `tracks` (cascade=ALL + orphanRemoval), so whichever transaction
        //     commits second tries to DELETE FROM media_tracks WHERE id=? for
        //     rows the first tx already removed, gets row-count 0, and throws
        //     StaleObjectStateException.
        //  2. Multiple MediaFile rows exist for the same filePath (legacy data
        //     from the torrent-metadata-confused-as-payload bug). Spring
        //     Data's `deleteByFilePath` loads all matches and cascades each;
        //     pre-loading with our list variant gives us per-entity
        //     control + a clear log line.
        List<MediaFileEntity> matches = mediaFileRepository.findAllByFilePath(filePath);
        if (matches.isEmpty()) {
            log.debug("deleteByFilePath: nothing to delete (already gone) — {}", filePath);
            return;
        }
        if (matches.size() > 1) {
            log.warn("deleteByFilePath: {} duplicate rows for path {} — deleting all",
                    matches.size(), filePath);
        }
        for (MediaFileEntity entity : matches) {
            try {
                mediaFileRepository.delete(entity);
            } catch (ObjectOptimisticLockingFailureException e) {
                log.debug("deleteByFilePath: row id={} concurrently deleted (race) — {}",
                        entity.getId(), filePath);
            }
        }
    }

    @Override
    @Transactional
    public void deleteByRecordId(Long recordId) {
        log.info("deleteByRecordId recordId={}", recordId);
        mediaFileRepository.deleteAllByRecord_Id(recordId);
    }

    @Override
    @Transactional(readOnly = true)
    public List<MediaFileDto> findAll() {
        return mediaFileRepository.findAll().stream().map(this::toDto).toList();
    }

    @Override
    @Transactional(readOnly = true)
    public Page<MediaFileSummaryDto> getPagedSummary(String q, Boolean linked, String sort, int page, int size) {
        Sort jpaSort = switch (sort != null ? sort : "newest") {
            case "oldest"    -> Sort.by("createdAt").ascending();
            case "largest"   -> Sort.by("fileSize").descending();
            case "smallest"  -> Sort.by("fileSize").ascending();
            case "name-asc"  -> Sort.by("fileName").ascending();
            case "name-desc" -> Sort.by("fileName").descending();
            default          -> Sort.by("createdAt").descending();
        };

        PageRequest pageable = PageRequest.of(page, size, jpaSort);
        String qParam = (q != null && !q.isBlank()) ? q.strip() : null;

        Page<String> idPage;
        if (linked == null) {
            idPage = mediaFileRepository.findIdsByQ(qParam, pageable);
        } else if (linked) {
            idPage = mediaFileRepository.findLinkedIdsByQ(qParam, pageable);
        } else {
            idPage = mediaFileRepository.findUnlinkedIdsByQ(qParam, pageable);
        }

        if (!idPage.hasContent()) {
            return Page.empty(pageable);
        }

        List<MediaFileEntity> entities = mediaFileRepository.findAllByIdIn(idPage.getContent());
        Map<String, MediaFileEntity> byId = entities.stream()
                .collect(Collectors.toMap(MediaFileEntity::getId, Function.identity()));

        List<MediaFileSummaryDto> summaries = idPage.getContent().stream()
                .map(byId::get)
                .filter(Objects::nonNull)
                .map(this::toSummaryDto)
                .toList();

        return new PageImpl<>(summaries, pageable, idPage.getTotalElements());
    }

    @Override
    @Transactional(readOnly = true)
    public MediaFileStatsDto getStats() {
        long total  = mediaFileRepository.countTotal();
        long linked = mediaFileRepository.countLinked();
        return MediaFileStatsDto.builder()
                .total(total)
                .linked(linked)
                .unlinked(total - linked)
                .totalSize(mediaFileRepository.sumFileSize())
                .hdrCount(mediaFileRepository.countHdr())
                .uhdCount(mediaFileRepository.countUhd())
                .build();
    }

    private static boolean hasFps(VideoTrackEntity v) {
        return v.getFrameRate() != null && !v.getFrameRate().isBlank();
    }

    /**
     * Whether {@code cand} is a better "primary video" than {@code cur}. Attached cover
     * art (image-codec video tracks) always loses to a real stream; otherwise a track
     * with a frame rate beats one without, and finally the taller wins. This keeps the
     * summary resolution reading the film's dimensions, not an embedded poster's.
     */
    private static boolean isBetterVideo(VideoTrackEntity cand, VideoTrackEntity cur) {
        boolean candArt = ResolutionUtil.isCoverArt(cand.getFormat());
        boolean curArt  = ResolutionUtil.isCoverArt(cur.getFormat());
        if (candArt != curArt) return !candArt;
        boolean candFps = hasFps(cand), curFps = hasFps(cur);
        if (candFps != curFps) return candFps;
        int candH = cand.getHeight() != null ? cand.getHeight() : -1;
        int curH  = cur.getHeight()  != null ? cur.getHeight()  : -1;
        return candH > curH;
    }

    private MediaFileSummaryDto toSummaryDto(MediaFileEntity entity) {
        MediaFileSummaryDto.MediaFileSummaryDtoBuilder b = MediaFileSummaryDto.builder()
                .id(entity.getId())
                .recordId(entity.getRecord() != null ? entity.getRecord().getId() : null)
                .fileName(entity.getFileName())
                .filePath(entity.getFilePath())
                .fileSize(entity.getFileSize())
                .mimeType(entity.getMimeType())
                .ingestionJobId(entity.getIngestionJobId())
                .technicalInfo(displayTechnicalInfo(entity, false))
                .tmdbSeasonNumber(entity.getTmdbSeasonNumber())
                .tmdbEpisodeNumber(entity.getTmdbEpisodeNumber())
                .createdAt(entity.getCreatedAt())
                .updatedAt(entity.getUpdatedAt())
                .hasStoryboard(entity.getStoryboardCount() != null && entity.getStoryboardCount() > 0);

        VideoTrackEntity primaryVideo = null;
        AudioTrackEntity primaryAudio = null;
        GeneralTrackEntity general    = null;
        int videoCount = 0, audioCount = 0, textCount = 0;

        for (TrackEntity t : entity.getTracks()) {
            if (t instanceof GeneralTrackEntity g) {
                general = g;
            } else if (t instanceof VideoTrackEntity v) {
                videoCount++;
                if (primaryVideo == null || isBetterVideo(v, primaryVideo)) {
                    primaryVideo = v;
                }
            } else if (t instanceof AudioTrackEntity a) {
                audioCount++;
                if (primaryAudio == null ||
                    ("yes".equalsIgnoreCase(a.getDefaultTrack()) && !"yes".equalsIgnoreCase(primaryAudio.getDefaultTrack()))) {
                    primaryAudio = a;
                }
            } else if (t instanceof TextTrackEntity) {
                textCount++;
            }
        }

        if (general != null) {
            b.duration(general.getDuration())
             .videoCount(general.getVideoCount() != null ? general.getVideoCount() : videoCount)
             .audioCount(general.getAudioCount() != null ? general.getAudioCount() : audioCount)
             .textCount(general.getTextCount()  != null ? general.getTextCount()  : textCount);
        } else {
            b.videoCount(videoCount).audioCount(audioCount).textCount(textCount);
        }

        if (primaryVideo != null) {
            ResolutionUtil.ResolutionInfo res = ResolutionUtil.compute(
                    primaryVideo.getWidth(), primaryVideo.getHeight(), primaryVideo.getDisplayAspectRatio());
            b.videoHeight(primaryVideo.getHeight())
             .videoWidth(primaryVideo.getWidth())
             .videoCodec(primaryVideo.getFormat())
             .hdrFormat(primaryVideo.getHdrFormat())
             .frameRate(primaryVideo.getFrameRate())
             .videoBitRate(primaryVideo.getBitRate())
             .displayWidth(res.displayWidth())
             .displayHeight(res.displayHeight())
             .resolutionLabel(res.label())
             .displayAspectRatio(primaryVideo.getDisplayAspectRatio())
             .anamorphic(res.anamorphic());
        }

        if (primaryAudio != null) {
            b.audioFormat(primaryAudio.getFormat())
             .audioChannels(primaryAudio.getChannels())
             .audioLanguage(primaryAudio.getLanguage());
        }

        return b.build();
    }

    @Override
    @Transactional
    public MediaFileDto updateEpisodeNumbers(String id, Integer season, Integer episode) {
        MediaFileEntity entity = mediaFileRepository.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("MediaFile not found: " + id));
        entity.setTmdbSeasonNumber(season);
        entity.setTmdbEpisodeNumber(episode);
        MediaFileDto dto = toDto(mediaFileRepository.save(entity));
        // A file that was already here can start answering an episode request the moment its
        // numbering is corrected, so this counts as a change to what the record holds.
        if (entity.getRecord() != null) {
            eventPublisher.publishEvent(new MediaFilesChangedEvent(entity.getRecord().getId()));
        }
        return dto;
    }

    @Override
    @Transactional(readOnly = true)
    public void generateStoryboard(String mediaFileId) {
        MediaFileEntity entity = mediaFileRepository.findById(mediaFileId)
                .orElseThrow(() -> new IllegalArgumentException("MediaFile not found: " + mediaFileId));

        Path filePath = Path.of(entity.getFilePath());
        // Says why, instead of the "source file not found" a missing disk would produce below.
        mediaDiskGuard.requireMountedFor(filePath, "Storyboard generation");
        if (!Files.exists(filePath)) {
            throw new IllegalStateException("Source file not found on disk: " + entity.getFilePath());
        }
        long durationMs = resolveDurationMs(entity);
        if (durationMs <= 0) {
            throw new IllegalStateException("Unknown duration — rescan metadata before generating a storyboard");
        }

        // Generation runs up to ~100 ffmpeg seeks; keep it off the request thread.
        // StoryboardService.generate is fully best-effort and persists its own geometry.
        log.info("Storyboard generation requested for {} (durationMs={})", mediaFileId, durationMs);
        CompletableFuture.runAsync(() -> storyboardService.generate(mediaFileId, filePath, durationMs));
    }

    /** Longest track duration (ms) — general track first, else the max across tracks; 0 when unknown. */
    private long resolveDurationMs(MediaFileEntity entity) {
        long best = 0L;
        for (TrackEntity t : entity.getTracks()) {
            Long d = null;
            if      (t instanceof GeneralTrackEntity g) d = g.getDuration();
            else if (t instanceof VideoTrackEntity v)   d = v.getDuration();
            else if (t instanceof AudioTrackEntity a)   d = a.getDuration();
            if (d != null && d > best) best = d;
        }
        return best;
    }

    @Override
    public String getRawJson(Path filePath) {
        try {
            return processExecutor.runMediaInfoCommand(filePath);
        } catch (Exception e) {
            log.warn("MediaInfo probe failed for path={}: {}", filePath, e.getMessage(), e);
            throw new RuntimeException("MediaInfo failed: " + e.getMessage(), e);
        }
    }

    @Transactional(readOnly = true)
    @Override
    public MediaFileDto collectMediaInfo(Path filePath) {
        return probeMediaInfo(filePath, toRelativePath(filePath));
    }

    @Override
    @Transactional(readOnly = true)
    public MediaFileDto collectSourceMediaInfo(Path filePath) {
        return probeMediaInfo(filePath, null);
    }

    private MediaFileDto probeMediaInfo(Path filePath, String relativePath) {
        String json = getRawJson(filePath);
        List<TrackDto> trackDtos;
        try {
            trackDtos = parseTracks(json);
        } catch (tools.jackson.core.JacksonException e) {
            throw new IllegalStateException("Failed to parse MediaInfo JSON", e);
        }

        try {
            return MediaFileDto.builder()
                    .fileName(filePath.getFileName().toString())
                    .filePath(relativePath)
                    .fileSize(Files.exists(filePath) ? Files.size(filePath) : null)
                    .tracks(trackDtos)
                    .build();
        } catch (IOException e) {
            throw new UncheckedIOException("Failed to read media file size: " + filePath, e);
        }
    }

    /**
     * MediaInfo JSON → track DTOs. Split out of {@link #collectMediaInfo(Path)} so the
     * mapping can be exercised from fixtures: that method reads the file first, which made
     * every branch of {@code mapTrackToDto} unreachable in tests without a real media file.
     * Pure apart from the injected ObjectMapper — no filesystem access.
     * Package-private for unit testing.
     */
    List<TrackDto> parseTracks(String json) {
        JsonNode root = objectMapper.readTree(json);
        JsonNode tracks = root.path("media").path("track");

        List<TrackDto> trackDtos = new ArrayList<>();

        if (tracks.isArray()) {
            int order = 0;

            for (JsonNode node : tracks) {
                String type = node.path("@type").asText("");

                TrackDto dto = mapTrackToDto(type, node, order++);
                if (dto != null) trackDtos.add(dto);
            }
        }
        return trackDtos;
    }

    private String toRelativePath(Path filePath) {

        Path absolute = filePath.toAbsolutePath().normalize();

        Path streamRoot = properties.getStreamPath().toAbsolutePath().normalize();
        Path externalRoot = properties.getExternalVideosPath().toAbsolutePath().normalize();

        Path relative;

        if (absolute.startsWith(streamRoot)) {
            relative = streamRoot.relativize(absolute);
        } else if (absolute.startsWith(externalRoot)) {
            relative = externalRoot.relativize(absolute);
        } else {
            throw new RuntimeException("File outside allowed directories: " + absolute);
        }

        return "/" + relative.toString().replace("\\", "/");
    }

    // ──────────────────────────────────────────────────────────────────────────
    // Entity builder
    // ──────────────────────────────────────────────────────────────────────────

    private MediaFileEntity buildEntity(Path filePath, String json, Long recordId, String ingestionJobId) {
        MediaFileEntity entity = new MediaFileEntity();
        entity.setFilePath(filePath.toAbsolutePath().toString());
        entity.setFileName(filePath.getFileName().toString());
        entity.setIngestionJobId(ingestionJobId);
        entity.setRawMediaInfoJson(json);

        try {
            entity.setFileSize(Files.size(filePath));
        } catch (Exception ignored) { /* File size is best-effort metadata; the probe result is usable without it. */ }

        if (recordId != null) {
            recordRepository.findById(recordId).ifPresent(entity::setRecord);
        }

        parseTracksInto(entity, json);
        applyEpisodeFromFileName(entity);

        return entity;
    }

    /** SxxEyy in a filename (also tolerates "S01 E02", "S1.E2", "s01_e02"). */
    private static final java.util.regex.Pattern SEASON_EPISODE =
            java.util.regex.Pattern.compile("(?i)s(\\d{1,2})\\s*[._-]?\\s*e(\\d{1,3})");

    /**
     * Auto-detect season/episode from the filename on ingest so episodes link without
     * manual entry. Skipped when a value is already present (e.g. carried forward from a
     * prior row) so it never clobbers an admin override.
     */
    private void applyEpisodeFromFileName(MediaFileEntity entity) {
        if (entity.getTmdbSeasonNumber() != null || entity.getTmdbEpisodeNumber() != null) return;
        String name = entity.getFileName();
        if (name == null) return;
        var m = SEASON_EPISODE.matcher(name);
        if (m.find()) {
            try {
                entity.setTmdbSeasonNumber(Integer.parseInt(m.group(1)));
                entity.setTmdbEpisodeNumber(Integer.parseInt(m.group(2)));
                log.debug("Auto-detected S{}E{} from filename {}", m.group(1), m.group(2), name);
            } catch (NumberFormatException ignored) { /* leave unset */ }
        }
    }

    private void parseTracksInto(MediaFileEntity entity, String json) {
        try {
            JsonNode root = objectMapper.readTree(json);
            JsonNode tracks = root.path("media").path("track");

            if (!tracks.isArray()) {
                log.warn("MediaInfo JSON has no track array for {}", entity.getFileName());
                return;
            }

            int streamOrder = 0;
            for (JsonNode trackNode : tracks) {
                String type = trackNode.path("@type").asText("");
                TrackEntity track = buildTrack(type, trackNode, streamOrder++);
                if (track != null) entity.addTrack(track);
            }
        } catch (Exception e) {
            log.warn("Failed to parse MediaInfo JSON for {}: {}", entity.getFileName(), e.getMessage(), e);
        }
    }

    private TrackEntity buildTrack(String type, JsonNode node, int order) {
        String extraJson = node.toString();

        return switch (type) {
            case "General" -> {
                GeneralTrackEntity t = new GeneralTrackEntity();
                t.setStreamOrder(order);
                t.setExtraJson(extraJson);
                t.setFormat(text(node, "Format"));
                t.setFormatVersion(text(node, "Format_Version"));
                t.setFileSize(longVal(node, "FileSize"));
                t.setDuration(parseDurationMs(node, "Duration"));
                t.setOverallBitRate(longVal(node, "OverallBitRate"));
                t.setVideoCount(intVal(node, "VideoCount"));
                t.setAudioCount(intVal(node, "AudioCount"));
                t.setTextCount(intVal(node, "TextCount"));
                t.setFileExtension(text(node, "FileExtension"));
                t.setTitle(text(node, "Title"));
                t.setEncodedApplication(text(node, "Encoded_Application"));
                t.setEncodedDate(text(node, "Encoded_Date"));
                yield t;
            }
            case "Video" -> {
                VideoTrackEntity t = new VideoTrackEntity();
                t.setStreamOrder(order);
                t.setExtraJson(extraJson);
                t.setFormat(text(node, "Format"));
                t.setCodecId(text(node, "CodecID"));
                t.setProfile(text(node, "Format_Profile"));
                t.setWidth(intVal(node, "Width"));
                t.setHeight(intVal(node, "Height"));
                t.setDisplayAspectRatio(text(node, "DisplayAspectRatio_String"));
                t.setFrameRate(text(node, "FrameRate"));
                t.setBitRate(longVal(node, "BitRate"));
                t.setBitDepth(intVal(node, "BitDepth"));
                t.setColorSpace(text(node, "ColorSpace"));
                t.setHdrFormat(text(node, "HDR_Format"));
                t.setHdrFormatCompatibility(text(node, "HDR_Format_Compatibility"));
                t.setDuration(parseDurationMs(node, "Duration"));
                t.setStreamSize(longVal(node, "StreamSize"));
                t.setDefaultTrack(text(node, "Default"));
                t.setForced(text(node, "Forced"));
                yield t;
            }
            case "Audio" -> {
                AudioTrackEntity t = new AudioTrackEntity();
                t.setStreamOrder(order);
                t.setExtraJson(extraJson);
                t.setFormat(text(node, "Format"));
                t.setFormatCommercial(text(node, "Format_Commercial_IfAny"));
                t.setCodecId(text(node, "CodecID"));
                t.setLanguage(resolveLanguage(text(node, "Language")));
                t.setTitle(text(node, "Title"));
                t.setChannels(intVal(node, "Channels"));
                t.setChannelLayout(text(node, "ChannelLayout"));
                t.setSamplingRate(longVal(node, "SamplingRate"));
                t.setBitRate(longVal(node, "BitRate"));
                t.setBitRateMode(text(node, "BitRate_Mode"));
                t.setCompressionMode(text(node, "Compression_Mode"));
                t.setDuration(parseDurationMs(node, "Duration"));
                t.setStreamSize(longVal(node, "StreamSize"));
                t.setDefaultTrack(text(node, "Default"));
                t.setForced(text(node, "Forced"));
                yield t;
            }
            case "Text" -> {
                TextTrackEntity t = new TextTrackEntity();
                t.setStreamOrder(order);
                t.setExtraJson(extraJson);
                t.setFormat(text(node, "Format"));
                t.setCodecId(text(node, "CodecID"));
                t.setLanguage(resolveLanguage(text(node, "Language")));
                t.setTitle(text(node, "Title"));
                t.setDefaultTrack(text(node, "Default"));
                t.setForced(text(node, "Forced"));
                t.setStreamSize(longVal(node, "StreamSize"));
                t.setFrameRate(text(node, "FrameRate"));
                t.setFrameCount(longVal(node, "FrameCount"));
                yield t;
            }
            case "Image" -> {
                ImageTrackEntity t = new ImageTrackEntity();
                t.setStreamOrder(order);
                t.setExtraJson(extraJson);
                t.setFormat(text(node, "Format"));
                t.setWidth(intVal(node, "Width"));
                t.setHeight(intVal(node, "Height"));
                t.setTitle(text(node, "Title"));
                t.setStreamSize(longVal(node, "StreamSize"));
                // Derive MIME type from format
                String fmt = text(node, "Format");
                if (fmt != null) {
                    t.setMimeType(fmt.equalsIgnoreCase("PNG") ? "image/png" : "image/jpeg");
                }
                t.setSource("EMBEDDED");
                yield t;
            }
            default -> {
                log.debug("Skipping unsupported track type: {}", type);
                yield null;
            }
        };
    }

    // ──────────────────────────────────────────────────────────────────────────
    // DTO mapper
    // ──────────────────────────────────────────────────────────────────────────

    @Override
    public MediaFileDto toDto(MediaFileEntity entity) {
        return toDto(entity, false);
    }

    private MediaFileDto toDto(MediaFileEntity entity, boolean includeSourceFile) {
        List<TrackDto> trackDtos = entity.getTracks().stream()
                .sorted(Comparator.comparing(TrackEntity::getStreamOrder, Comparator.nullsLast(Comparator.naturalOrder())))
                .map(this::toTrackDto)
                .toList();

        return MediaFileDto.builder()
                .id(entity.getId())
                .recordId(entity.getRecord() != null ? entity.getRecord().getId() : null)
                .recordType(entity.getRecord() != null && entity.getRecord().getType() != null
                        ? entity.getRecord().getType().name() : null)
                .recordName(entity.getRecord() != null ? entity.getRecord().getName() : null)
                .fileName(entity.getFileName())
                .filePath(entity.getFilePath())
                .fileSize(entity.getFileSize())
                .mimeType(entity.getMimeType())
                .ingestionJobId(entity.getIngestionJobId())
                .technicalInfo(displayTechnicalInfo(entity, includeSourceFile))
                .tmdbSeasonNumber(entity.getTmdbSeasonNumber())
                .tmdbEpisodeNumber(entity.getTmdbEpisodeNumber())
                .createdAt(entity.getCreatedAt())
                .updatedAt(entity.getUpdatedAt())
                .storyboardIntervalMs(entity.getStoryboardIntervalMs())
                .storyboardCols(entity.getStoryboardCols())
                .storyboardRows(entity.getStoryboardRows())
                .storyboardTileW(entity.getStoryboardTileW())
                .storyboardTileH(entity.getStoryboardTileH())
                .storyboardCount(entity.getStoryboardCount())
                .tracks(trackDtos)
                .build();
    }

    private MediaTechnicalInfo readTechnicalInfo(MediaFileEntity entity) {
        if (entity.getTechnicalInfoJson() == null || entity.getTechnicalInfoJson().isBlank()) return null;
        try {
            return objectMapper.readValue(entity.getTechnicalInfoJson(), MediaTechnicalInfo.class);
        } catch (Exception e) {
            log.warn("Failed to read technical info for mediaFileId={}: {}", entity.getId(), e.getMessage());
            return null;
        }
    }

    private MediaTechnicalInfo displayTechnicalInfo(MediaFileEntity entity, boolean includeSourceFile) {
        MediaTechnicalInfo info = readTechnicalInfo(entity);
        return info == null || includeSourceFile ? info : info.withoutSourceFile();
    }

    @SuppressWarnings("unchecked")
    private TrackDto toTrackDto(TrackEntity track) {
        // getTrackType() reads from the discriminator column which is insertable=false/updatable=false —
        // it is only populated when Hibernate reads the entity back from DB.
        // For newly persisted (not re-fetched) entities it is null, so we derive the type
        // from the class hierarchy to ensure getPrimaryVideoTrack() etc. always work.
        String trackType;
        if      (track instanceof VideoTrackEntity)   trackType = "Video";
        else if (track instanceof AudioTrackEntity)   trackType = "Audio";
        else if (track instanceof TextTrackEntity)    trackType = "Text";
        else if (track instanceof ImageTrackEntity)   trackType = "Image";
        else if (track instanceof GeneralTrackEntity) trackType = "General";
        else                                          trackType = track.getTrackType();

        TrackDto.TrackDtoBuilder b = TrackDto.builder()
                .type(trackType)
                .streamOrder(track.getStreamOrder());

        // Parse extra JSON for the `extra` map
        Map<String, Object> extra = null;
        try {
            if (track.getExtraJson() != null) {
                extra = objectMapper.readValue(track.getExtraJson(), Map.class);
            }
        } catch (Exception ignored) { /* Malformed extraJson leaves the extra map empty rather than failing the track. */ }

        b.rawMediaInfo(extra);

        if (track instanceof GeneralTrackEntity g) {
            b.format(g.getFormat())
             .fileSize(g.getFileSize())
             .duration(g.getDuration())
             .overallBitRate(g.getOverallBitRate())
             .videoCount(g.getVideoCount())
             .audioCount(g.getAudioCount())
             .textCount(g.getTextCount());
        } else if (track instanceof VideoTrackEntity v) {
            ResolutionUtil.ResolutionInfo res = ResolutionUtil.compute(
                    v.getWidth(), v.getHeight(), v.getDisplayAspectRatio());
            b.format(v.getFormat())
             .width(v.getWidth())
             .height(v.getHeight())
             .frameRate(v.getFrameRate())
             .bitRate(v.getBitRate())
             .bitDepth(v.getBitDepth())
             .colorSpace(v.getColorSpace())
             .hdrFormat(v.getHdrFormat())
             .hdrFormatCompatibility(v.getHdrFormatCompatibility())
             .duration(v.getDuration())
             .defaultTrack(v.getDefaultTrack())
             .forced(v.getForced())
             .displayAspectRatio(v.getDisplayAspectRatio())
             .displayWidth(res.displayWidth())
             .displayHeight(res.displayHeight())
             .resolutionLabel(res.label());
        } else if (track instanceof AudioTrackEntity a) {
            b.format(a.getFormat())
             .language(a.getLanguage())
             .title(a.getTitle())
             .channels(a.getChannels())
             .samplingRate(a.getSamplingRate())
             .bitRate(a.getBitRate())
             .duration(a.getDuration())
             .defaultTrack(a.getDefaultTrack())
             .forced(a.getForced());
        } else if (track instanceof TextTrackEntity t) {
            b.format(t.getFormat())
             .language(t.getLanguage())
             .title(t.getTitle())
             .defaultTrack(t.getDefaultTrack())
             .forced(t.getForced());
        } else if (track instanceof ImageTrackEntity img) {
            b.format(img.getFormat())
             .width(img.getWidth())
             .height(img.getHeight())
             .title(img.getTitle())
             .mimeType(img.getMimeType())
             .source(img.getSource())
             .tmdbPosterPath(img.getTmdbPosterPath());
        }

        return b.build();
    }

    private TrackDto mapTrackToDto(String type, JsonNode node, int order) {
        Map extra = objectMapper.convertValue(node, Map.class);

        TrackDto.TrackDtoBuilder b = TrackDto.builder()
                .type(type)
                .streamOrder(order)
                .rawMediaInfo(extra);

        switch (type) {

            case "General" -> {
                b.format(text(node, "Format"))
                        .fileSize(longVal(node, "FileSize"))
                        .duration(parseDurationMs(node, "Duration"))
                        .overallBitRate(longVal(node, "OverallBitRate"))
                        .videoCount(intVal(node, "VideoCount"))
                        .audioCount(intVal(node, "AudioCount"))
                        .textCount(intVal(node, "TextCount"));
            }

            case "Video" -> {
                Integer w = intVal(node, "Width");
                Integer h = intVal(node, "Height");
                String dar = text(node, "DisplayAspectRatio_String");
                ResolutionUtil.ResolutionInfo res = ResolutionUtil.compute(w, h, dar);
                b.format(text(node, "Format"))
                        .width(w)
                        .height(h)
                        .frameRate(text(node, "FrameRate"))
                        .bitRate(longVal(node, "BitRate"))
                        .bitDepth(intVal(node, "BitDepth"))
                        .colorSpace(text(node, "ColorSpace"))
                        .hdrFormat(text(node, "HDR_Format"))
                        .hdrFormatCompatibility(text(node, "HDR_Format_Compatibility"))
                        .duration(parseDurationMs(node, "Duration"))
                        .defaultTrack(text(node, "Default"))
                        .forced(text(node, "Forced"))
                        .displayAspectRatio(dar)
                        .displayWidth(res.displayWidth())
                        .displayHeight(res.displayHeight())
                        .resolutionLabel(res.label());
            }

            case "Audio" -> {
                b.format(text(node, "Format"))
                        .language(resolveLanguage(text(node, "Language")))
                        .title(text(node, "Title"))
                        .channels(intVal(node, "Channels"))
                        .samplingRate(longVal(node, "SamplingRate"))
                        .bitRate(longVal(node, "BitRate"))
                        .duration(parseDurationMs(node, "Duration"))
                        .defaultTrack(text(node, "Default"))
                        .forced(text(node, "Forced"));
            }

            case "Text" -> {
                b.format(text(node, "Format"))
                        .language(resolveLanguage(text(node, "Language")))
                        .title(text(node, "Title"))
                        .defaultTrack(text(node, "Default"))
                        .forced(text(node, "Forced"));
            }

            case "Image" -> {
                b.format(text(node, "Format"))
                        .width(intVal(node, "Width"))
                        .height(intVal(node, "Height"))
                        .title(text(node, "Title"));
            }

            default -> {
                return null;
            }
        }

        return b.build();
    }

    // ──────────────────────────────────────────────────────────────────────────
    // JSON extraction helpers
    // ──────────────────────────────────────────────────────────────────────────

    private String text(JsonNode node, String field) {
        JsonNode n = node.get(field);
        return (n != null && !n.isNull()) ? n.asText(null) : null;
    }

    private Long longVal(JsonNode node, String field) {
        JsonNode n = node.get(field);
        if (n == null || n.isNull()) return null;
        try { return n.asLong(); } catch (Exception e) { return null; }
    }

    private Integer intVal(JsonNode node, String field) {
        JsonNode n = node.get(field);
        if (n == null || n.isNull()) return null;
        try { return n.asInt(); } catch (Exception e) { return null; }
    }

    private String resolveLanguage(String raw) {
        if (raw == null) return null;
        String resolved = MediaTagResolver.resolveLanguage(raw);
        return "Unknown".equalsIgnoreCase(resolved) ? raw : resolved;
    }

    /**
     * MediaInfo reports Duration as floating-point seconds in JSON.
     * Convert to milliseconds for storage.
     */
    private Long parseDurationMs(JsonNode node, String field) {
        JsonNode n = node.get(field);
        if (n == null || n.isNull()) return null;
        try {
            double seconds = Double.parseDouble(n.asText());
            return (long) (seconds * 1000);
        } catch (Exception e) {
            return null;
        }
    }
}
