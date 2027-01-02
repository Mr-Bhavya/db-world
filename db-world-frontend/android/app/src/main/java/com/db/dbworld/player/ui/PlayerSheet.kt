package com.db.dbworld.player.ui

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.MutableTransitionState
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.material3.ScrollableTabRow
import androidx.compose.material3.Tab
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.db.dbworld.player.PlayerInfoSection
import com.db.dbworld.player.PlayerSpec

/**
 * Bottom-sheet modal matching the React player's Sheet: dim scrim + a rounded dark card that
 * slides up, with a drag handle and title.
 */
@Composable
fun PlayerSheet(title: String, onDismiss: () -> Unit, content: @Composable ColumnScope.() -> Unit) {
    // Card slides up on open.
    val visible = remember { MutableTransitionState(false).apply { targetState = true } }
    Box(Modifier.fillMaxSize().background(Color(0x99000000)).clickable(onClick = onDismiss)) {
        AnimatedVisibility(
            visibleState = visible,
            modifier = Modifier.align(Alignment.BottomCenter),
            enter = slideInVertically(initialOffsetY = { it }) + fadeIn(),
            exit = slideOutVertically(targetOffsetY = { it }) + fadeOut(),
        ) {
            Column(
                Modifier.fillMaxWidth(0.62f).widthIn(max = 720.dp).heightIn(max = 400.dp)
                    .clip(RoundedCornerShape(topStart = 18.dp, topEnd = 18.dp))
                    .background(PlayerTheme.SheetBg)
                    // Swallow taps so tapping inside the card doesn't reach the scrim's dismiss.
                    .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null) {}
                    .navigationBarsPadding()
                    .padding(horizontal = 20.dp, vertical = 14.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                // Tappable grab handle — a tap on it dismisses, like a real bottom sheet.
                Box(
                    Modifier.clip(RoundedCornerShape(12.dp)).clickable(onClick = onDismiss)
                        .padding(horizontal = 22.dp, vertical = 6.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Box(Modifier.width(40.dp).height(4.dp).clip(RoundedCornerShape(2.dp)).background(Color(0x59FFFFFF)))
                }
                Row(Modifier.fillMaxWidth().padding(bottom = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(title, color = PlayerTheme.Text, fontSize = 16.sp, fontWeight = FontWeight.Bold,
                        modifier = Modifier.weight(1f))
                    IconButton(onClick = onDismiss, modifier = Modifier.size(44.dp)) {
                        Icon(Icons.Filled.Close, contentDescription = "Close", tint = PlayerTheme.TextDim,
                            modifier = Modifier.size(20.dp))
                    }
                }
                Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState())) {
                    content()
                }
            }
        }
    }
}

/** A small muted section header inside a sheet. */
@Composable
fun SheetSection(label: String) {
    Text(label, color = PlayerTheme.TextMuted, fontSize = 12.sp, fontWeight = FontWeight.SemiBold,
        modifier = Modifier.padding(top = 12.dp, bottom = 2.dp))
}

/** A selectable sheet row: label (+ optional subtitle) left, teal check when selected. */
@Composable
fun SheetRow(label: String, selected: Boolean, subtitle: String? = null, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 52.dp).clip(RoundedCornerShape(12.dp))
            .background(if (selected) Color(0x0D14B8A6) else Color.Transparent)
            .clickable(onClick = onClick)
            .padding(horizontal = 12.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            Modifier.width(3.dp).height(30.dp).clip(RoundedCornerShape(2.dp))
                .background(if (selected) PlayerTheme.Teal else Color.Transparent),
        )
        Spacer(Modifier.width(10.dp))
        Column(Modifier.weight(1f)) {
            Text(label, color = if (selected) PlayerTheme.Teal else PlayerTheme.Text, fontSize = 15.sp,
                fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal)
            if (subtitle != null) Text(
                subtitle, color = PlayerTheme.TextMuted, fontSize = 11.5.sp,
                overflow = TextOverflow.Clip,
                modifier = Modifier.padding(top = 2.dp),
            )
        }
        if (selected) Icon(Icons.Filled.Check, contentDescription = "Selected", tint = PlayerTheme.Teal,
            modifier = Modifier.size(18.dp))
    }
}

/** Netflix-style Audio & Subtitles panel: two side-by-side columns. */
@Composable
fun AudioSubtitleSheet(
    state: PlayerUiState,
    onSelectAudio: (Int) -> Unit,
    onSelectSubtitle: (Int) -> Unit,
    onDismiss: () -> Unit,
) {
    val visible = remember { MutableTransitionState(false).apply { targetState = true } }
    Box(Modifier.fillMaxSize().background(Color(0x99000000)).clickable(onClick = onDismiss)) {
        AnimatedVisibility(
            visibleState = visible,
            modifier = Modifier.align(Alignment.BottomCenter),
            enter = slideInVertically(initialOffsetY = { it }) + fadeIn(),
            exit = slideOutVertically(targetOffsetY = { it }) + fadeOut(),
        ) {
            Column(
                Modifier.fillMaxWidth(0.64f).widthIn(max = 760.dp)
                    .clip(RoundedCornerShape(topStart = 18.dp, topEnd = 18.dp))
                    .background(PlayerTheme.SheetBg)
                    .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null) {}
                    .navigationBarsPadding()
                    .padding(horizontal = 20.dp, vertical = 14.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Box(
                    Modifier.clip(RoundedCornerShape(12.dp)).clickable(onClick = onDismiss)
                        .padding(horizontal = 22.dp, vertical = 6.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Box(Modifier.width(40.dp).height(4.dp).clip(RoundedCornerShape(2.dp)).background(Color(0x59FFFFFF)))
                }
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Text("Audio & Subtitles", color = PlayerTheme.Text, fontSize = 17.sp,
                        fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                    IconButton(onClick = onDismiss, modifier = Modifier.size(44.dp)) {
                        Icon(Icons.Filled.Close, contentDescription = "Close", tint = PlayerTheme.TextDim)
                    }
                }
                Text(
                    if (state.subtitleTracks.isEmpty()) "No embedded subtitles detected"
                    else "${state.subtitleTracks.size} selectable caption track${if (state.subtitleTracks.size == 1) "" else "s"}",
                    color = PlayerTheme.TextMuted, fontSize = 12.sp,
                    modifier = Modifier.padding(bottom = 4.dp),
                )
                Row(Modifier.fillMaxWidth().heightIn(max = 190.dp)) {
                    Column(Modifier.weight(1f).verticalScroll(rememberScrollState())) {
                        SheetSection("Audio")
                        if (state.audioTracks.isEmpty()) {
                            Text("None", color = PlayerTheme.TextMuted, fontSize = 14.sp, modifier = Modifier.padding(8.dp))
                        }
                        state.audioTracks.forEach { t -> SheetRow(t.label, t.id == state.selectedAudioId, t.detail.ifEmpty { null }) { onSelectAudio(t.id) } }
                    }
                    Box(Modifier.width(1.dp).fillMaxHeight().padding(vertical = 4.dp).background(Color(0x1FFFFFFF)))
                    Spacer(Modifier.width(14.dp))
                    Column(Modifier.weight(1f).verticalScroll(rememberScrollState())) {
                        SheetSection("Subtitles")
                        SheetRow("Off", state.selectedSubtitleId < 0) { onSelectSubtitle(-1) }
                        state.subtitleTracks.forEach { t -> SheetRow(t.label, t.id == state.selectedSubtitleId, t.detail.ifEmpty { null }) { onSelectSubtitle(t.id) } }
                    }
                }
            }
        }
    }
}

/** Playback-speed picker: a horizontal segmented control (web-player style), 1× highlighted. */
@Composable
fun SpeedSheet(speeds: List<Float>, current: Float, onSelect: (Float) -> Unit, onDismiss: () -> Unit) {
    PlayerSheet("Playback speed", onDismiss) {
        Row(
            Modifier.fillMaxWidth().padding(top = 14.dp, bottom = 6.dp)
                .clip(RoundedCornerShape(14.dp)).background(Color(0x0FFFFFFF)).padding(4.dp),
            horizontalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            speeds.forEach { s ->
                val sel = s == current
                Column(
                    Modifier.weight(1f).clip(RoundedCornerShape(11.dp))
                        .background(if (sel) Color(0x2414B8A6) else Color.Transparent)
                        .clickable { onSelect(s) }.padding(vertical = 10.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Text(
                        if (s == 1f) "1×" else "${if (s % 1f == 0f) s.toInt().toString() else s.toString()}×",
                        color = if (sel) PlayerTheme.Teal else PlayerTheme.TextDim,
                        fontSize = 15.sp, fontWeight = if (sel) FontWeight.Bold else FontWeight.Medium,
                    )
                    Box(
                        Modifier.padding(top = 5.dp).width(18.dp).height(2.dp)
                            .clip(RoundedCornerShape(1.dp))
                            .background(if (sel) PlayerTheme.Teal else Color.Transparent),
                    )
                }
            }
        }
        Text("1× is normal speed", color = PlayerTheme.TextMuted, fontSize = 12.sp,
            modifier = Modifier.padding(top = 6.dp, start = 2.dp))
    }
}

/** Read-only media details with live playback values and the current file's metadata. */
@Composable
fun InfoSheet(state: PlayerUiState, onDismiss: () -> Unit) {
    val visible = remember { MutableTransitionState(false).apply { targetState = true } }
    val sections = infoSheetSections(state)
    var selectedTitle by remember(state.infoSections, state.fileSpecs) { mutableStateOf(sections.first().title) }
    val selected = sections.indexOfFirst { it.title == selectedTitle }.coerceAtLeast(0)
    BoxWithConstraints(Modifier.fillMaxSize().background(Color(0x99000000)).clickable(onClick = onDismiss)) {
        val landscape = maxWidth > maxHeight
        AnimatedVisibility(
            visibleState = visible,
            modifier = Modifier.align(Alignment.BottomCenter),
            enter = slideInVertically(initialOffsetY = { it }) + fadeIn(),
            exit = slideOutVertically(targetOffsetY = { it }) + fadeOut(),
        ) {
            Column(
                Modifier.widthIn(max = 800.dp).fillMaxWidth(if (landscape) 0.92f else 1f).fillMaxHeight(0.9f)
                    .clip(RoundedCornerShape(topStart = 18.dp, topEnd = 18.dp))
                    .background(PlayerTheme.SheetBg)
                    .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null) {}
                    .navigationBarsPadding()
                    .padding(horizontal = 20.dp, vertical = 14.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Box(
                    Modifier.clip(RoundedCornerShape(12.dp)).clickable(onClick = onDismiss)
                        .padding(horizontal = 22.dp, vertical = 6.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Box(Modifier.width(40.dp).height(4.dp).clip(RoundedCornerShape(2.dp)).background(Color(0x59FFFFFF)))
                }
                Row(Modifier.fillMaxWidth().padding(bottom = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text("Media info", color = PlayerTheme.Text, fontSize = 16.sp,
                        fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                    IconButton(onClick = onDismiss, modifier = Modifier.size(44.dp)) {
                        Icon(Icons.Filled.Close, contentDescription = "Close", tint = PlayerTheme.TextDim,
                            modifier = Modifier.size(20.dp))
                    }
                }
                ScrollableTabRow(selectedTabIndex = selected, edgePadding = 0.dp,
                    containerColor = PlayerTheme.SheetBg, contentColor = PlayerTheme.Teal) {
                    sections.forEachIndexed { index, section ->
                        Tab(selected = index == selected, onClick = { selectedTitle = section.title },
                            text = { Text(section.title, color = if (index == selected) PlayerTheme.Text else PlayerTheme.TextMuted) })
                    }
                }
                BoxWithConstraints(Modifier.fillMaxWidth().weight(1f)) {
                    val columns = if (maxWidth >= 520.dp) 2 else 1
                    key(sections[selected].title) {
                        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
                            Text(sections[selected].title, color = PlayerTheme.Text, fontSize = 18.sp,
                                fontWeight = FontWeight.Bold, modifier = Modifier.padding(vertical = 12.dp))
                            InfoGrid(sections[selected].rows, columns)
                        }
                    }
                }
            }
        }
    }
}

internal fun infoSheetSections(state: PlayerUiState): List<PlayerInfoSection> {
    val sections = state.infoSections.toMutableList()
    if (sections.isEmpty()) {
        val video = state.videoSpecs.toMutableList()
        fun addVideo(name: String, detail: String) {
            if (video.none { it.name == name }) video.add(PlayerSpec(name, detail))
        }
        if (state.videoWidth > 0 && state.videoHeight > 0) addVideo("Resolution", "${state.videoWidth} x ${state.videoHeight}")
        if (state.videoCodec.isNotBlank()) addVideo("Codec", state.videoCodec)
        if (state.frameRate > 0f) addVideo("Frame rate", fpsText(state.frameRate))
        if (video.isNotEmpty()) sections.add(PlayerInfoSection("Video", video))
        if (state.fileSpecs.isNotEmpty()) sections.add(PlayerInfoSection("File", state.fileSpecs))
        if (state.sourceSpecs.isNotEmpty()) sections.add(PlayerInfoSection("Source", state.sourceSpecs))
        val audio = state.audioInfo.ifEmpty { state.audioTracks.map { PlayerSpec(it.label, it.detail) } }
        sections.add(PlayerInfoSection("Audio", audio.ifEmpty { listOf(PlayerSpec("Tracks", "None")) }))
        sections.add(PlayerInfoSection("Subtitles", state.subtitleTracks.map { PlayerSpec(it.label, it.detail) }
            .ifEmpty { listOf(PlayerSpec("Tracks", "None")) }))
    }
    val playback = buildList {
        state.audioTracks.find { it.id == state.selectedAudioId }?.let { add(PlayerSpec("Playing audio", it.label)) }
        add(PlayerSpec("Playing subtitles", if (state.selectedSubtitleId < 0) "Off"
            else state.subtitleTracks.find { it.id == state.selectedSubtitleId }?.label ?: "Unknown track"))
        if (state.videoWidth > 0 && state.videoHeight > 0) add(PlayerSpec("Playback resolution", "${state.videoWidth} x ${state.videoHeight}"))
        if (state.videoCodec.isNotBlank()) add(PlayerSpec("Playback codec", state.videoCodec))
        if (state.dynamicRange.isNotBlank() && state.dynamicRange != "\u2014") add(PlayerSpec("Playback dynamic range", state.dynamicRange))
        add(PlayerSpec("Speed", "${if (state.speed % 1f == 0f) state.speed.toInt().toString() else state.speed.toString()}x"))
        add(PlayerSpec("Decoder", when (state.decoderMode) { 1 -> "Hardware"; 2 -> "Software (FFmpeg)"; else -> "Auto (HW to SW)" }))
    }
    sections.add(PlayerInfoSection("Playback", playback))
    return sections
}

@Composable
private fun InfoGrid(rows: List<PlayerSpec>, columns: Int) {
    rows.filter { it.name != "Encoding settings" }.chunked(columns).forEach { group ->
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(24.dp)) {
            group.forEach { row ->
                Column(Modifier.weight(1f).padding(vertical = 8.dp)) {
                    Text(row.name, color = PlayerTheme.TextMuted, fontSize = 12.sp)
                    Text(row.detail, color = PlayerTheme.Text, fontSize = if (row.name == "Picture quality") 28.sp else 14.sp,
                        fontWeight = FontWeight.Medium, modifier = Modifier.padding(top = 4.dp))
                    Box(Modifier.fillMaxWidth().padding(top = 8.dp).height(0.5.dp).background(PlayerTheme.Text.copy(alpha = 0.1f)))
                }
            }
            if (group.size < columns) Spacer(Modifier.weight(1f))
        }
    }
    rows.filter { it.name == "Encoding settings" }.forEach { row ->
        var expanded by remember(row.detail) { mutableStateOf(false) }
        TextButton(onClick = { expanded = !expanded }) {
            Text(if (expanded) "Hide encoding settings" else "Show encoding settings", color = PlayerTheme.Teal)
        }
        if (expanded) Text(row.detail.replace(" / ", "\n"), color = PlayerTheme.Text, fontSize = 12.sp,
            modifier = Modifier.fillMaxWidth().heightIn(max = 180.dp).verticalScroll(rememberScrollState()).padding(8.dp))
    }
}

private fun fpsText(fps: Float): String = when {
    fps <= 0f -> "—"
    fps % 1f == 0f -> "${fps.toInt()} fps"
    else -> "%.3f".format(fps).trimEnd('0').trimEnd('.') + " fps"
}
