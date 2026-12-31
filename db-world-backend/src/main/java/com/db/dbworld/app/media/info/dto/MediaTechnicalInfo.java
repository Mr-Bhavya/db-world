package com.db.dbworld.app.media.info.dto;

import com.fasterxml.jackson.annotation.JsonInclude;

import java.util.List;

@JsonInclude(JsonInclude.Include.NON_NULL)
public record MediaTechnicalInfo(
        String originalFileName,
        String videoSource,
        List<AudioSource> audioSources,
        List<String> detectedSources,
        List<String> platforms,
        List<String> presentationTags,
        String releaseGroup,
        boolean ambiguous
) {
    public record AudioSource(
            int track,
            String source,
            List<String> platforms
    ) {}
}
