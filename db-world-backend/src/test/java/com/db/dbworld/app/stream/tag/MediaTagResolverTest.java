package com.db.dbworld.app.stream.tag;

import org.junit.jupiter.api.Test;
import com.db.dbworld.app.media.info.dto.MediaTechnicalInfo;

import static org.assertj.core.api.Assertions.assertThat;

class MediaTagResolverTest {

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
