package com.db.dbworld.player

import com.db.dbworld.player.ui.PlayerUiState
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
}
