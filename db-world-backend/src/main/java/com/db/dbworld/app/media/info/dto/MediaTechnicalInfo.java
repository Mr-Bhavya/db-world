package com.db.dbworld.app.media.info.dto;

import com.fasterxml.jackson.annotation.JsonInclude;

import java.util.List;
import java.util.Map;

@JsonInclude(JsonInclude.Include.NON_NULL)
public record MediaTechnicalInfo(
        String originalFileName,
        String videoSource,
        List<AudioSource> audioSources,
        List<String> detectedSources,
        List<String> platforms,
        List<String> presentationTags,
        String releaseGroup,
        boolean ambiguous,
        SourceFile sourceFile,
        List<String> videoPlatforms
) {
    public MediaTechnicalInfo(String originalFileName, String videoSource, List<AudioSource> audioSources,
                              List<String> detectedSources, List<String> platforms, List<String> presentationTags,
                              String releaseGroup, boolean ambiguous) {
        this(originalFileName, videoSource, audioSources, detectedSources, platforms, presentationTags,
                releaseGroup, ambiguous, null, null);
    }

    public MediaTechnicalInfo(String originalFileName, String videoSource, List<AudioSource> audioSources,
                              List<String> detectedSources, List<String> platforms, List<String> presentationTags,
                              String releaseGroup, boolean ambiguous, SourceFile sourceFile) {
        this(originalFileName, videoSource, audioSources, detectedSources, platforms, presentationTags,
                releaseGroup, ambiguous, sourceFile, null);
    }

    public record SourceFile(Long fileSize, String mimeType, List<SourceTrack> tracks) {}

    public record SourceTrack(String type, Map<String, Object> rawMediaInfo) {}

    public MediaTechnicalInfo withoutSourceFile() {
        return new MediaTechnicalInfo(originalFileName, videoSource, audioSources, detectedSources, platforms,
                presentationTags, releaseGroup, ambiguous, null, videoPlatforms);
    }

    public record AudioSource(
            int track,
            String source,
            List<String> platforms
    ) {}
}
