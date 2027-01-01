package com.db.dbworld.app.stream.tag;

import org.junit.jupiter.api.Test;
import com.db.dbworld.app.media.info.dto.MediaTechnicalInfo;

import static org.assertj.core.api.Assertions.assertThat;

class MediaTagResolverTest {

    @Test
    void extractsProvidersInContextAndMatchesAudioByUniqueLanguage() {
        var amazon = MediaTagResolver.buildTechnicalInfo(
                "Bhaje.Vaayu.Vegam.2024.1080p.AMZN.WEB-DL.Hindi.DDP2.0.H.264-4kHdHub.Com.mkv");
        assertThat(amazon.videoPlatforms()).containsExactly("AMZN");
        assertThat(amazon.withoutSourceFile().videoPlatforms()).containsExactly("AMZN");
        assertThat(amazon.audioSources()).isEmpty();

        var motor = MediaTagResolver.buildTechnicalInfo(
                "Motor City (2025) 1080p 10bit iT WEB-DL HEVC x265 [Hindi JHS DDP 5.1 192kbps + English DDP 5.1] ESubs NERD RUDR.mkv");
        var matched = MediaTagResolver.withLanguageAudioProviders(motor, java.util.List.of("English", "Hindi"));
        assertThat(matched.videoPlatforms()).containsExactly("IT");
        assertThat(matched.audioSources()).containsExactly(
                new MediaTechnicalInfo.AudioSource(2, null, java.util.List.of("JHS")));
        assertThat(MediaTagResolver.withLanguageAudioProviders(motor, java.util.List.of("Hindi", "Hindi"))
                .audioSources()).isEmpty();
        var conflicting = MediaTagResolver.buildTechnicalInfo(
                "Motor.1080p.iT.WEB-DL.[Hindi JHS AMZN DDP].mkv");
        assertThat(MediaTagResolver.withLanguageAudioProviders(conflicting, java.util.List.of("Hindi"))
                .audioSources()).isEmpty();
        assertThat(MediaTagResolver.buildTechnicalInfo("It (2017) 1080p WEB-DL.mkv").videoPlatforms()).isEmpty();
        assertThat(MediaTagResolver.buildTechnicalInfo("It WEB-DL.mkv").videoPlatforms()).isEmpty();
        assertThat(MediaTagResolver.buildTechnicalInfo("Movie.1080p.DSNP.WEB-DL.mkv").videoPlatforms())
                .containsExactly("DSNP");
        assertThat(MediaTagResolver.buildTechnicalInfo(
                "Movie.1080p.Video.BluRay.A1.ZEE5.WEB-DL.mkv").videoPlatforms()).isEmpty();
        assertThat(MediaTagResolver.buildTechnicalInfo(
                "Movie.1080p.BluRay.[Hindi.AMZN.WEB-DL].mkv").videoPlatforms()).isEmpty();
        assertThat(MediaTagResolver.buildTechnicalInfo(
                "Harry Potter (2011) 720p 10bit BluRay x265 [Hindi HE-AAC 5.1Ch + English AAC 5.1].mkv")
                .videoPlatforms()).isEmpty();
    }

    @Test
    void recognizesParenthesizedAndDcpSourceClaimsWithoutInventingAudioSources() {
        var info = MediaTagResolver.buildTechnicalInfo(
                "Avengers Doomsday (2026) REPACK 1080p 10bit DCPRip x265 [Hindi (Clean) + English].mkv");
        assertThat(info.videoSource()).isEqualTo("DCPRip");
        assertThat(info.audioSources()).isEmpty();
        assertThat(MediaTagResolver.resolveSourceType("Movie (WEB-DL).mkv")).isEqualTo("WEB-DL");
    }

    @Test
    void sourceProbeSurvivesJsonPersistenceAndOlderPayloadsRemainReadable() {
        var mapper = new tools.jackson.databind.ObjectMapper();
        var original = MediaTagResolver.buildTechnicalInfo("Movie.1080p.WEB-DL.mkv");
        var snapshot = new MediaTechnicalInfo(original.originalFileName(), original.videoSource(),
                original.audioSources(), original.detectedSources(), original.platforms(), original.presentationTags(),
                original.releaseGroup(), original.ambiguous(),
                new MediaTechnicalInfo.SourceFile(1234L, null, java.util.List.of(
                        new MediaTechnicalInfo.SourceTrack("Audio", java.util.Map.of("Title", "Original track", "Language", "hin")))));
        var restored = mapper.readValue(mapper.writeValueAsString(snapshot), MediaTechnicalInfo.class);
        assertThat(restored).isEqualTo(snapshot);
        assertThat(mapper.readValue(mapper.writeValueAsString(original), MediaTechnicalInfo.class).sourceFile()).isNull();
    }

    @Test
    void explicitPhysicalSourceOverridesProviderDefaults() {
        assertThat(MediaTagResolver.resolveSourceType(
                "Movie.1080p.ZEE5.WEBRip.HEVC.mkv")).isEqualTo("WEBRip");
        assertThat(MediaTagResolver.resolveSourceType(
                "Movie.1080p.NF.BluRay.x264.mkv")).isEqualTo("BluRay");
        assertThat(MediaTagResolver.resolveSourceType(
                "Movie.1080p.BlueRip.x265.mkv")).isEqualTo("BDRip");
        assertThat(MediaTagResolver.resolveSourceType("Movie.1080p.x265.mkv")).isNull();
    }

    @Test
    void extractsFeatureTagsAndTrailingReleaseGroup() {
        String filename = "Movie.2160p.DS4K.IMAX.ZEE5.WEBRip.x265-BunnyJMB.mkv";

        assertThat(MediaTagResolver.resolveFeatureTags(filename))
                .containsExactly("DS4K", "IMAX");
        assertThat(MediaTagResolver.resolveReleaseGroup(filename)).isEqualTo("BunnyJMB");
    }

    @Test
    void preservesMixedVideoAndAudioSources() {
        String filename = "Movie.1080p.ZEE5.BluRay.Hindi.WEB-DL.DDP5.1-Encoder.mkv";

        assertThat(MediaTagResolver.resolveSourceLabels(filename)).containsExactly("ZEE5");
        assertThat(MediaTagResolver.resolveSourceTypes(filename))
                .containsExactly("BluRay", "WEB-DL");
        assertThat(MediaTagResolver.buildTechnicalInfo(filename).videoSource()).isNull();
        assertThat(MediaTagResolver.buildTechnicalInfo(filename).ambiguous()).isTrue();
    }

    @Test
    void honorsExplicitVideoAndAudioSourceLabels() {
        String filename = "Movie.1080p.Audio.WEB-DL.Video.BluRay-Encoder.mkv";

        assertThat(MediaTagResolver.resolveSourceAssignment(filename))
                .isEqualTo(new MediaTagResolver.SourceAssignment("BluRay", "WEB-DL"));
    }

    @Test
    void buildsStructuredMetadataForMultipleAudioSources() {
        String filename = "Movie.1080p.Video.BluRay.A1.ZEE5.WEB-DL.A2.BluRay-BunnyJMB.mkv";
        var metadata = MediaTagResolver.buildTechnicalInfo(filename);

        assertThat(metadata.originalFileName()).isEqualTo(filename);
        assertThat(metadata.videoSource()).isEqualTo("BluRay");
        assertThat(metadata.audioSources()).extracting(MediaTechnicalInfo.AudioSource::track)
                .containsExactly(1, 2);
        assertThat(metadata.audioSources()).extracting(MediaTechnicalInfo.AudioSource::source)
                .containsExactly("WEB-DL", "BluRay");
        assertThat(metadata.releaseGroup()).isEqualTo("BunnyJMB");
    }

    @Test
    void doesNotTreatCodecsOrPhysicalFormatsAsReleaseGroups() {
        assertThat(MediaTagResolver.resolveReleaseGroup("Movie.1080p.x265.mkv")).isNull();
        assertThat(MediaTagResolver.resolveReleaseGroup("Movie.1080p-WEB-DL.mkv")).isNull();
    }
}
