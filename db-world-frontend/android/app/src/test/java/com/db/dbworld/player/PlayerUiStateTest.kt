package com.db.dbworld.player

import com.db.dbworld.player.ui.PlayerUiState
import com.db.dbworld.player.ui.infoSheetSections
import org.junit.Assert.assertEquals
import org.junit.Test

class PlayerUiStateTest {
    @Test
    fun switchingToSparseVariantClearsPreviousDetails() {
        val state = PlayerUiState()
        state.applyVariantInfo(PlayerVariant(
            url = "first", label = "First",
            videoSpecs = listOf(PlayerSpec("Resolution", "1080p")),
            fileSpecs = listOf(PlayerSpec("Container", "Matroska")),
            sourceSpecs = listOf(PlayerSpec("Video source", "IT")),
            audioInfo = listOf(PlayerSpec("Hindi", "JHS")),
            badges = listOf(PlayerBadge("1080p", "#ffffff", true)),
            infoSections = listOf(PlayerInfoSection("Video", listOf(PlayerSpec("MaxCLL", "1000 cd/m2")))),
        ))

        state.applyVariantInfo(PlayerVariant(url = "second", label = "Second"))

        assertEquals(emptyList<PlayerSpec>(), state.videoSpecs)
        assertEquals(emptyList<PlayerSpec>(), state.fileSpecs)
        assertEquals(emptyList<PlayerSpec>(), state.sourceSpecs)
        assertEquals(emptyList<PlayerSpec>(), state.audioInfo)
        assertEquals(emptyList<PlayerBadge>(), state.badges)
        assertEquals(emptyList<PlayerInfoSection>(), state.infoSections)
    }

    @Test
    fun switchingVariantsReplacesAllInfoSections() {
        val state = PlayerUiState()
        val sections = listOf(PlayerInfoSection("Overview", listOf(PlayerSpec("Picture quality", "Full HD"))))
        state.applyVariantInfo(PlayerVariant(url = "file", label = "1080p", infoSections = sections))
        assertEquals(sections, state.infoSections)
    }

    @Test
    fun infoNavigationPreservesEveryRowAndAddsLivePlayback() {
        val state = PlayerUiState()
        val settings = "cabac=1 / ref=2 / deblock=1:-1:-1"
        val sections = listOf(
            PlayerInfoSection("Overview", listOf(PlayerSpec("Picture quality", "Full HD"))),
            PlayerInfoSection("Video", listOf(PlayerSpec("Encoding settings", settings))),
            PlayerInfoSection("Audio 1", listOf(PlayerSpec("Language", "Hindi"))),
        )
        state.infoSections = sections
        state.audioTracks = listOf(PlayerTrack(7, "Hindi", "AAC"))
        state.selectedAudioId = 7
        state.selectedSubtitleId = -1
        state.dynamicRange = "HDR10"

        val result = infoSheetSections(state)
        assertEquals(sections, result.dropLast(1))
        assertEquals("Playback", result.last().title)
        assertEquals(true, result.last().rows.contains(PlayerSpec("Playing audio", "Hindi")))
        assertEquals(true, result.last().rows.contains(PlayerSpec("Playing subtitles", "Off")))
        assertEquals(true, result.last().rows.contains(PlayerSpec("Playback dynamic range", "HDR10")))
    }

    @Test
    fun infoNavigationRetainsLegacyFieldsWithoutDuplicateRuntimeRows() {
        val state = PlayerUiState()
        state.videoSpecs = listOf(PlayerSpec("Resolution", "1920 x 1080"))
        state.videoWidth = 1920
        state.videoHeight = 1080
        state.videoCodec = "AVC"
        state.fileSpecs = listOf(PlayerSpec("Container", "Matroska"))
        state.sourceSpecs = listOf(PlayerSpec("Source", "JHS"))

        val result = infoSheetSections(state)
        assertEquals(listOf("Video", "File", "Source", "Audio", "Subtitles", "Playback"), result.map { it.title })
        assertEquals(1, result.first().rows.count { it.name == "Resolution" })
        assertEquals(true, result.first().rows.contains(PlayerSpec("Codec", "AVC")))
    }
}
