// Shared hybrid video player. Renders ALL UI (controls/gestures) in React; the
// video layer is native ExoPlayer (Android, behind a transparent WebView) or an
// HTML5 <video> (web), abstracted by playerAdapter. Phase 1: transport + scrub +
// double-tap seek + brightness/volume gestures + rotation/lock + speed + buffering.
// Audio/subtitle/quality + settings sheet + episodes arrive in later phases.
import React, { useEffect, useRef, useState, useCallback, useContext, useMemo } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
import CircularProgress from '@mui/material/CircularProgress';
import PlayArrowIcon     from '@mui/icons-material/PlayArrow';
import PauseIcon         from '@mui/icons-material/Pause';
import Replay10Icon      from '@mui/icons-material/Replay10';
import Forward10Icon     from '@mui/icons-material/Forward10';
import CloseIcon         from '@mui/icons-material/Close';
import ScreenRotationIcon from '@mui/icons-material/ScreenRotation';
import LockIcon          from '@mui/icons-material/Lock';
import LockOpenIcon      from '@mui/icons-material/LockOpen';
import SpeedIcon         from '@mui/icons-material/Speed';
import BrightnessHighIcon from '@mui/icons-material/BrightnessHigh';
import VolumeUpIcon      from '@mui/icons-material/VolumeUp';
import VolumeDownIcon    from '@mui/icons-material/VolumeDown';
import VolumeOffIcon     from '@mui/icons-material/VolumeOff';
import HighQualityIcon   from '@mui/icons-material/HighQuality';
import AudiotrackIcon    from '@mui/icons-material/Audiotrack';
import CheckIcon         from '@mui/icons-material/Check';
import PlaylistPlayIcon  from '@mui/icons-material/PlaylistPlay';
import SkipNextIcon      from '@mui/icons-material/SkipNext';
import ErrorOutlineIcon  from '@mui/icons-material/ErrorOutline';
import FullscreenIcon     from '@mui/icons-material/Fullscreen';
import FullscreenExitIcon from '@mui/icons-material/FullscreenExit';
import PictureInPictureAltIcon from '@mui/icons-material/PictureInPictureAlt';
import InfoOutlinedIcon  from '@mui/icons-material/InfoOutlined';
import LiveTvIcon        from '@mui/icons-material/LiveTv';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { FixedSizeList } from 'react-window';
import { createPlayerAdapter } from './playerAdapter';
import { usePlayerReporting } from './usePlayerReporting';
import { isNativePlayerEnabled } from './nativePlayerFlag';
import { videoSpecs, fileSpecs, sourceOverview, techBadges, qualityLabel, variantDetail, mbps } from './mediaSpecs';
import { tmdbImg } from '../../api/cinemaApi';

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5];   // Netflix-style set
const SPEED_NORMAL_IDX = SPEEDS.indexOf(1);
const HIDE_MS = 3500;
const TEAL = '#0d9488';   // app theme accent
const PLAYER_TEXT = 'var(--mui-palette-text-primary)';
const PLAYER_MUTED = 'var(--mui-palette-text-secondary)';
const PLAYER_WARNING = 'var(--mui-palette-warning-main)';
// Shared popover look — the episode list and the Next-episode preview use the same panel
// style so they read as one design language.
const PANEL_LOOK = {
  background: 'rgba(14,14,14,0.98)',
  border: '1px solid rgba(255,255,255,0.12)',
  borderRadius: 12,
  backdropFilter: 'blur(10px)',
  WebkitBackdropFilter: 'blur(10px)',
  boxShadow: '0 12px 40px rgba(0,0,0,0.6)',
};

// UI scale factor for large monitors / TVs — controls, text and panels grow so the
// player is legible from across a room. Provided via context so the reusable buttons
// (IconBtn/CtrlBtn) and the settings-sheet rows scale without threading a prop everywhere.
const ScaleCtx = React.createContext(1);
const scaleFor = (w) => (w >= 3000 ? 1.9 : w >= 2200 ? 1.55 : w >= 1600 ? 1.28 : 1);

// Remembered selections (global, per device).
const PREF_AUDIO = 'dbworld:player:audioLang';
const PREF_SUB   = 'dbworld:player:subLang';
const PREF_BRIGHTNESS = 'dbworld:player:brightness';
const PREF_VOLUME = 'dbworld:player:volume';
const DEFAULT_AUDIO = 'Hindi';
const DEFAULT_SUB   = 'off';
const lsGet = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } };
// ── Track-label helpers ──────────────────────────────────────────────────────
// Build rich, human labels from whatever track metadata is present (web seeds from
// the file's MediaInfo; native ExoPlayer emits a subset). Every part is optional so
// a sparse track still renders something sensible.
const chLayout = (t) => {
  const n = Number(t.channels);
  if (n >= 8) return '7.1';
  if (n >= 6) return '5.1';
  if (n === 2) return 'Stereo';
  if (n === 1) return 'Mono';
  // channels missing → accept only an already-clean token ("5.1", "Stereo"), never
  // MediaInfo's raw channel-position dump ("L R C LFE Ls Rs").
  const cl = String(t.channelLayout || '').trim();
  if (/^\d(\.\d)?$/.test(cl)) return cl;
  if (/^(mono|stereo|surround)$/i.test(cl)) return cl;
  return '';
};
// Atmos rides on E-AC3 (JOC) or TrueHD — detect it separately so the label reads
// "DDP Atmos" / "TrueHD Atmos" instead of a plain channel count.
const isAtmos = (t) => /ATMOS|JOC/.test(String(t.formatCommercial || t.format || t.codecId || t.codec || '').toUpperCase());
const audioCodec = (t) => {
  const raw = String(t.formatCommercial || t.format || t.codecId || t.codec || '').toUpperCase();
  if (!raw) return '';
  if (raw.includes('E-AC-3') || raw.includes('EAC3') || raw.includes('E-AC3')) return 'DDP';   // Dolby Digital Plus
  if (raw.includes('TRUEHD') || raw.includes('TRUE-HD'))return 'TrueHD';
  if (raw.includes('DTS-HD') || raw.includes('DTSHD'))  return 'DTS-HD';
  if (raw.includes('DTS'))                              return 'DTS';
  if (raw.includes('AC-3') || raw.includes('AC3'))      return 'DD';    // Dolby Digital
  if (raw.includes('AAC'))                              return 'AAC';
  if (raw.includes('OPUS'))                             return 'Opus';
  if (raw.includes('FLAC'))                             return 'FLAC';
  if (raw.includes('MP3') || raw.includes('MPEG AUDIO'))return 'MP3';
  if (raw.includes('VORBIS'))                           return 'Vorbis';
  if (raw.includes('PCM'))                              return 'PCM';
  return t.format || t.formatCommercial || '';
};
const kbps = (bps) => bps > 0 ? `${Math.round(bps / 1000)} kbps` : '';
// Bitrate can arrive as a NUMBER (native ExoPlayer, bps) or a pre-formatted STRING from the
// backend MediaInfo (e.g. "625 kb/s"). Render either; empty when truly absent.
const bitrateText = (t) => {
  const n = Number(t.bitRate);
  if (Number.isFinite(n) && n > 0) return kbps(n);
  if (typeof t.bitRate === 'string' && t.bitRate.trim()) return t.bitRate.trim();
  return '';
};
const audioLabel = (t) => {
  const codec = audioCodec(t);
  // "DDP Atmos" / "TrueHD Atmos" / "Atmos", else "DDP 5.1" / "AAC Stereo".
  const codecCh = isAtmos(t)
    ? [codec, 'Atmos', chLayout(t)].filter(Boolean).join(' ')   // "DDP Atmos 5.1"
    : [codec, chLayout(t)].filter(Boolean).join(' ');           // "DDP 5.1"
  const name = t.language || t.title || codec || `Audio ${(Number(t.id) || 0) + 1}`;
  return [name, name === codecCh ? '' : codecCh, bitrateText(t)].filter(Boolean).join(' · ');
};
// Native ExoPlayer often labels a track with a raw channel-position dump
// ("Hindi DDP L R C LFE Ls Rs") and omits structured fields. When the file's MediaInfo
// is available (the `audio` prop that seeds the web menu), copy channels/format/bitRate
// onto the matching native track — same index when counts match, else by language — so
// audioLabel() can render "Hindi · DDP Atmos 5.1 · 548 kbps".
function enrichAudioTracks(nativeTracks, meta) {
  if (!Array.isArray(nativeTracks) || !nativeTracks.length) return nativeTracks || [];
  if (!Array.isArray(meta) || !meta.length) return nativeTracks;
  const sameLen = nativeTracks.length === meta.length;
  const used = new Set();
  const byLang = (lang) => {
    const i = meta.findIndex((m, idx) => !used.has(idx)
      && String(m.language || '').toLowerCase() === String(lang || '').toLowerCase());
    if (i < 0) return null;
    used.add(i); return meta[i];
  };
  return nativeTracks.map((t, i) => {
    const m = sameLen ? meta[i] : byLang(t.language);
    if (!m) return t;
    return {
      ...t,
      language:         t.language || m.language,
      channels:         t.channels ?? m.channels,
      channelLayout:    t.channelLayout || m.channelLayout,
      format:           t.format || m.format,
      formatCommercial: t.formatCommercial || m.formatCommercial,
      codecId:          t.codecId || m.codecId,
      bitRate:          t.bitRate ?? m.bitRate,
      sampleRate:       t.sampleRate ?? m.sampleRate,
      samplingRate:     t.samplingRate ?? m.samplingRate,
    };
  });
}
/**
 * Same idea as enrichAudioTracks, for subtitles.
 *
 * The player reports a text track's language and little else; forced and default flags
 * and the real format (PGS vs SRT vs ASS) live in the file's MediaInfo. Enriching rather
 * than seeding matters here: the Subtitles list is a SELECTOR as well as a description,
 * so it must never offer a track the player cannot actually switch to.
 */
function enrichTextTracks(nativeTracks, meta) {
  if (!Array.isArray(nativeTracks) || !nativeTracks.length) return nativeTracks || [];
  if (!Array.isArray(meta) || !meta.length) return nativeTracks;
  const sameLen = nativeTracks.length === meta.length;
  const used = new Set();
  const byLang = (lang) => {
    const i = meta.findIndex((m, idx) => !used.has(idx)
      && String(m.language || '').toLowerCase() === String(lang || '').toLowerCase());
    if (i < 0) return null;
    used.add(i); return meta[i];
  };
  return nativeTracks.map((t, i) => {
    const m = sameLen ? meta[i] : byLang(t.language);
    if (!m) return t;
    return {
      ...t,
      language:    t.language || m.language,
      title:       t.title || m.title,
      format:      t.format || m.format,
      codecId:     t.codecId || m.codecID,
      forced:      t.forced ?? m.forced,
      defaultFlag: t.defaultFlag ?? m.defaultFlag,
    };
  });
}

/** The audio menu's rows, built from a file's own MediaInfo (the web seed). */
export const webAudioTracks = (meta) => (meta || []).map((a, i) => ({
  id: i, language: a.language, title: a.title,
  channels: a.channels, channelLayout: a.channelLayout,
  format: a.format, formatCommercial: a.formatCommercial, codecId: a.codecId,
  bitRate: a.bitRate, sampleRate: a.sampleRate, samplingRate: a.samplingRate,
  unavailableOnWeb: true,
}));
export const webTextTracks = (meta) => (meta || []).map((t, i) => ({
  id: i, language: t.language, title: t.title, format: t.format || t.codecId,
  codecId: t.codecId || t.codecID, forced: t.forced, defaultFlag: t.defaultFlag,
  unavailableOnWeb: true,
}));

const subFormat = (t) => {
  const raw = String(t.format || t.codecId || '').toUpperCase();
  if (raw.includes('PGS') || raw.includes('HDMV'))    return 'PGS';
  if (raw.includes('SUBRIP') || raw.includes('SRT') || raw.includes('S_TEXT/UTF8')) return 'SRT';
  if (raw.includes('ASS'))                            return 'ASS';
  if (raw.includes('SSA'))                            return 'SSA';
  if (raw.includes('VOBSUB') || raw.includes('VOB'))  return 'VobSub';
  if (raw.includes('WEBVTT') || raw.includes('VTT'))  return 'VTT';
  if (raw.includes('DVB'))                            return 'DVB';
  if (raw.includes('TELETEXT'))                       return 'Teletext';
  return '';
};
const isForced = (t) => t.forced === true || t.forced === 1
  || String(t.forced).toLowerCase() === 'yes' || String(t.forced).toLowerCase() === 'true';
const subtitleLabel = (t) => {
  const name = t.language || t.title || `Subtitle ${(Number(t.id) || 0) + 1}`;
  return [name, subFormat(t), isForced(t) ? 'Forced' : ''].filter(Boolean).join(' · ');
};

// ── media-info helpers (the read-only Info panel) ────────────────────────────
// Fuller, human codec name (the compact track menu uses the short audioCodec()).
const AUDIO_CODEC_FULL = {
  DDP: 'Dolby Digital Plus', DD: 'Dolby Digital', TrueHD: 'Dolby TrueHD',
  'DTS-HD': 'DTS-HD', DTS: 'DTS', AAC: 'AAC', Opus: 'Opus', FLAC: 'FLAC',
  MP3: 'MP3', Vorbis: 'Vorbis', PCM: 'PCM (Linear)',
};
const audioCodecFull = (t) => {
  const short = audioCodec(t);
  const base = AUDIO_CODEC_FULL[short] || t.formatCommercial || t.format || short || 'Audio';
  return isAtmos(t) ? `${base} with Dolby Atmos` : base;
};
const chLayoutFull = (t) => {
  const l = chLayout(t);   // "5.1" | "7.1" | "Stereo" | "Mono" | ""
  if (l === '5.1') return '5.1 Surround';
  if (l === '7.1') return '7.1 Surround';
  return l;
};
const sampleRateLabel = (t) => {
  const hz = Number(t.sampleRate ?? t.samplingRate);   // native emits sampleRate; backend uses samplingRate
  if (!(hz > 0)) return '';
  return `${(hz / 1000).toFixed(hz % 1000 === 0 ? 0 : 1)} kHz`;
};

// "S1:E2 · Episode Name" (drops the name when TMDB has none, drops the whole
// thing for movies). withName=false → just "S1:E2".
const epTitle = (ep, withName = true) => {
  if (!ep || ep.season == null || ep.episode == null) return '';
  const short = `S${ep.season}:E${ep.episode}`;
  return withName && ep.name ? `${short} · ${ep.name}` : short;
};

// Player styles injected once: seek-feedback keyframes + the custom progress bar
// (native <input range> keeps touch/keyboard/a11y; we restyle the track + thumb
// and fake the played fill with an inline gradient).
const PLAYER_CSS = `
@keyframes dbw-seekfx { 0% { opacity: 0; transform: scale(0.6); } 18% { opacity: 1; transform: scale(1); } 100% { opacity: 0; transform: scale(1.12); } }
@keyframes dbw-live-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.25; } }
.dbw-live-dot { animation: dbw-live-pulse 1.8s ease-in-out infinite; }
@media (prefers-reduced-motion: reduce) { .dbw-live-dot { animation: none; } }
.dbw-range { -webkit-appearance: none; appearance: none; width: 100%; height: 5px; border-radius: 999px; outline: none; cursor: pointer; transition: height 0.15s ease; }
.dbw-range:hover { height: 7px; }
/* Scrubber knob always visible; a soft dark shadow gives it definition without the big
   teal glow that used to read as a height bump at the playhead. */
.dbw-range::-webkit-slider-thumb { -webkit-appearance: none; appearance: none; width: 13px; height: 13px; border-radius: 50%; background: #14b8a6; box-shadow: 0 1px 4px rgba(0,0,0,0.55); transition: transform 0.15s ease; }
.dbw-range:hover::-webkit-slider-thumb, .dbw-range:active::-webkit-slider-thumb { transform: scale(1.25); }
.dbw-range::-moz-range-thumb { width: 13px; height: 13px; border: none; border-radius: 50%; background: #14b8a6; box-shadow: 0 1px 4px rgba(0,0,0,0.55); }
@media (prefers-reduced-motion: reduce) { .dbw-range, .dbw-range::-webkit-slider-thumb { transition: none; } }
.dbw-scroll { scrollbar-width: thin; scrollbar-color: rgba(255,255,255,0.28) transparent; }
.dbw-scroll::-webkit-scrollbar { width: 8px; }
.dbw-scroll::-webkit-scrollbar-track { background: transparent; }
.dbw-scroll::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.28); border-radius: 4px; }
.dbw-scroll::-webkit-scrollbar-thumb:hover { background: rgba(255,255,255,0.45); }
.dbw-epfocus:focus-visible { outline: 2px solid #14b8a6; outline-offset: -2px; }
.dbw-ep { background: transparent; transition: background 0.16s ease, box-shadow 0.16s ease; }
.dbw-ep:hover { background: rgba(255,255,255,0.09); box-shadow: inset 0 0 0 1px rgba(255,255,255,0.08); }
.dbw-ep img { transition: transform 0.22s ease, filter 0.22s ease; }
.dbw-ep:hover img { transform: scale(1.035); filter: brightness(1.08); }
.dbw-ep.cur { background: rgba(13,148,136,0.14); }
.dbw-ep.cur:hover { background: rgba(13,148,136,0.22); }
/* Menu rows (audio / subtitles / quality / decoder) — pointer hover highlight + press feedback.
   Background lives here (NOT inline) so the :hover rule isn't overridden by an inline style. */
.dbw-row { background: transparent; transition: background 0.12s ease; }
@media (hover: hover) and (pointer: fine) { .dbw-row:hover { background: rgba(255,255,255,0.09); } }
.dbw-row:active { background: rgba(255,255,255,0.14); }
/* Speed slider ticks — brighten the label on hover (the knob itself scales inline). */
@media (hover: hover) and (pointer: fine) { .dbw-speedtick:hover span:last-child { color: #fff; } }
/* Netflix-style: still scrolls, but no visible scrollbar (used on the mobile bottom sheets). */
.dbw-noscroll { scrollbar-width: none; -ms-overflow-style: none; }
.dbw-noscroll::-webkit-scrollbar { width: 0; height: 0; display: none; }
/* Mobile bottom-sheet entrance. */
@keyframes dbw-sheet-up { from { transform: translateY(14%); opacity: 0.3; } to { transform: translateY(0); opacity: 1; } }
@keyframes dbw-fade-in  { from { opacity: 0; } to { opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .dbw-sheet, .dbw-sheet-bg { animation: none !important; } }
/* TV / keyboard focus ring on every player control (D-pad + Tab friendly). */
.dbw-player :focus-visible { outline: 3px solid #14b8a6; outline-offset: 2px; border-radius: 8px; }
.dbw-tip::after { content: attr(data-tip); position: absolute; bottom: calc(100% + 8px); left: 50%; transform: translateX(-50%); background: rgba(0,0,0,0.92); color: #fff; font-size: 12px; white-space: nowrap; padding: 4px 8px; border-radius: 6px; opacity: 0; pointer-events: none; transition: opacity 0.12s ease; z-index: 50; }
.dbw-tip:hover::after, .dbw-tip:focus-visible::after { opacity: 1; }`;

const fmt = (ms) => {
  if (!ms || ms < 0) return '0:00';
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
    : `${m}:${String(sec).padStart(2, '0')}`;
};

export default function DbWorldVideoPlayer({
  src, startMs = 0, title = '', fileId, variants = [],
  episodes = [], currentEpisodeId, onSelectEpisode,
  onProgress, onClose,
  audio = [], // file audio-track metadata (seeds the audio menu on web)
  info = null, // full MediaInfo of the playing file (Info panel + pause-card tech badges)
  storyboard = null, // scrub-preview sprite { url, intervalMs, cols, rows, tileW, tileH, count } | null
  overview = '', // show/movie synopsis — shown on the pause info card (episodes use their own)
  requestId = null, mediaFileId = null, recordId = null, // stream telemetry session (null → reporting is skipped)
  // ── Live TV ──────────────────────────────────────────────────────────────────
  // A live channel has no duration, no end and nothing to seek, so the transport half
  // of this UI is meaningless for it. Rather than fork the player — and then maintain
  // two of everything — `live` swaps the seek bar for a LIVE badge, drops the controls
  // that only make sense for a file, and turns the episode list into a channel zapper.
  // Everything else (scrims, gestures, volume, PiP, rotation, lock, sheets) is shared.
  live = false,
  channels = [],          // [{ id, name, group, logoUrl }] for the in-player channel list
  currentChannelId = null,
  onSelectChannel,
  /** Fired the first time the channel panel opens, so the page can fetch the list then. */
  onChannelsOpen,
  /** True while that fetch is in flight. */
  channelsLoading = false,
  /**
   * What the Info panel shows for a live channel:
   * `{ categories, countryName, languages, quality, sourceIndex, sourceCount, host }`.
   *
   * <p>The normal Info panel reads the file's MediaInfo, which does not exist for an HLS
   * stream — it would open empty. This is the equivalent that IS knowable, and "playing
   * source 2 of 3" is the part worth having when a channel keeps dropping.
   */
  liveInfo = null,
  /**
   * Playback failed and the adapter could not recover. Return TRUE to claim it — the
   * player then stays silent because the caller is doing something about it (live TV
   * retries the channel's next source URL). Anything else, and the player shows its own
   * error overlay as before.
   */
  onError,
}) {
  const isNative = Capacitor.getPlatform() === 'android';
  // When the native (SurfaceView+Compose) player is active it draws its OWN controls natively,
  // so this React overlay must render NOTHING (otherwise both UIs stack and look broken). All
  // hooks/effects below still run — they drive the native player + resume/telemetry — only the
  // visible JSX is suppressed (a hidden root keeps rootRef-using effects safe).
  const nativeHeadless = isNativePlayerEnabled();
  const reduce   = useReducedMotion();          // honour prefers-reduced-motion
  const videoRef    = useRef(null);
  const rootRef     = useRef(null);
  const triedQualityRef = useRef(new Set()); // quality urls that failed to decode (avoid loops)
  // Set the moment the viewer picks a quality by hand. Automatic downgrade is a
  // guess about the network; an explicit choice is not, so once this is true no
  // automatic switch may ever run again for this playback. Without it the player
  // would quietly undo the viewer's decision the next time the buffer dipped.
  const qualityLockedRef = useRef(false);
  const stallRef = useRef({ since: 0, downgrades: 0 });
  const adapterRef  = useRef(null);
  const onErrorRef  = useRef(onError);
  onErrorRef.current = onError;
  const hideTimer   = useRef(null);
  const tapRef      = useRef({ last: 0, x: 0 });
  const gestureRef  = useRef(null);
  // Watch-progress save (resume) + fire-and-forget STREAM_* telemetry both read a single
  // progress ref that the adapter 'time' handler below keeps current. Extracted into a hook
  // to keep this component focused on UI/transport.
  const { progressRef, report, emitStreamEvent, emitPlaybackError, streamStartedRef, streamStoppedRef } =
    usePlayerReporting({ isNative, requestId, mediaFileId, recordId, onProgress });
  // Heartbeat bookkeeping. `force` is raised by anything that means "the position just
  // changed for a reason, don't wait for the cadence" — a seek, mainly.
  const beatRef = useRef({ lastPos: -1, lastNetworkAt: 0, startedAt: 0, force: false });

  const [position, setPosition]   = useState(0);
  const [duration, setDuration]   = useState(0);
  const [buffered, setBuffered]   = useState(0);      // preloaded position (ms) — native single-fill fallback
  const [bufferedRanges, setBufferedRanges] = useState([]); // web: all loaded [startMs,endMs] segments
  const [scrub, setScrub]         = useState(null);   // non-null while dragging the bar
  const [preview, setPreview]     = useState(null);   // hover/scrub preview: { leftPx, time } | null
  const barRef      = useRef(null);                   // progress-bar wrapper (for pointer→time math)
  const [playing, setPlaying]     = useState(true);
  const [buffering, setBuffering] = useState(true);
  const [controls, setControls]   = useState(true);
  const [rateIdx, setRateIdx]     = useState(SPEED_NORMAL_IDX);   // index into SPEEDS (→ 1× default)
  const [qualityOpen, setQualityOpen] = useState(false);
  const [qualityPos, setQualityPos] = useState(null);
  const [infoOpen, setInfoOpen] = useState(false);
  const [infoPos, setInfoPos] = useState(null);
  const [audioSubsOpen, setAudioSubsOpen] = useState(false);
  const [audioSubsPos, setAudioSubsPos] = useState(null);
  const [audioTracks, setAudioTracks]   = useState([]);
  const [textTracks, setTextTracks]     = useState([]);
  const [curAudio, setCurAudio]   = useState(-1);
  const [curText, setCurText]     = useState(-1);
  // Active quality, by mediaFileId (urls can collide). Seeded from the file actually
  // on screen — `fileId` keys watch progress and can name a different quality of the
  // same episode (auto-pick), which left the running quality unmarked in the menu.
  const [curQualityId, setCurQualityId] = useState(mediaFileId ?? fileId);
  const [episodesOpen, setEpisodesOpen] = useState(false);
  const [channelsOpen, setChannelsOpen] = useState(false);   // live: the channel zapper
  const [chPos, setChPos] = useState(null);
  const [epPos, setEpPos] = useState(null);   // { left, width, bottom } — popover anchored above its button
  const [speedOpen, setSpeedOpen] = useState(false);
  const [speedPos, setSpeedPos] = useState(null);
  const [nextOpen, setNextOpen] = useState(false);   // desktop "Up next" hover preview — a menu in the switch system
  const [nextShift, setNextShift] = useState(0);     // px nudge to keep the centered preview on-screen
  const [ended, setEnded]         = useState(false);
  const [countdown, setCountdown] = useState(null);    // seconds to next-episode autoplay
  const appliedRef = useRef(false);                    // preferred tracks applied for this load

  // The row whose file is on screen. A quality switch changes the file without
  // changing the episode, so a row also matches on any of its own variants —
  // otherwise the current episode reads as "not in the list" and Next disappears.
  const curIdx = episodes.findIndex(e =>
    e.id === currentEpisodeId || e.fileId === currentEpisodeId
    || (e.variants || []).some(v => String(v.mediaFileId) === String(curQualityId)));
  const curEp = curIdx >= 0 ? episodes[curIdx] : null;
  const nextEpisode = curIdx >= 0 && curIdx < episodes.length - 1 ? episodes[curIdx + 1] : null;
  const seasonsMap = episodes.reduce((m, ep) => { (m[ep.season] ||= []).push(ep); return m; }, {});
  // Quality picker only makes sense when there's more than one variant; the button shows
  // the active resolution (e.g. "1080p") as its label — like the speed button shows "1×".
  const hasQuality = variants.length > 1;

  /**
   * MediaInfo for the file actually on screen — the ACTIVE variant's, not the one the
   * player was launched with.
   *
   * Switching quality reloads the video in place; it does not reload the route. So
   * anything reading a single `info` went on describing the file opened with, which is
   * how the pause card kept showing the old quality's badges after you had changed it.
   */
  const activeInfo = useMemo(
    () => variants.find(v => v.mediaFileId === curQualityId)?.info ?? info,
    [variants, curQualityId, info],
  );

  // Same badges the record page shows, for the file actually playing.
  const specBadges = useMemo(() => techBadges(activeInfo), [activeInfo]);

  // The active file's own track metadata. Held in a ref because the adapter's handlers
  // are built once per SOURCE, and a quality switch reloads the video without changing
  // the source — so a closure over the prop would keep describing the file the player
  // opened with, which is how the audio rows kept quoting the old master's bitrate.
  const trackMetaRef = useRef({ audio: [], subtitle: [] });
  trackMetaRef.current = {
    audio: activeInfo?.audio?.length ? activeInfo.audio : audio,
    subtitle: activeInfo?.subtitle ?? [],
  };
  const curQualityLabel = variants.find(v => v.mediaFileId === curQualityId)?.label || '';
  const [locked, setLocked]       = useState(false);
  const [landscape, setLandscape] = useState(isNative); // default landscape on the app
  const [volume, setVolume]       = useState(1);
  const [brightness, setBrightness] = useState(() => Number(lsGet(PREF_BRIGHTNESS, isNative ? 0.5 : 1)));
  const [zoom, setZoom]           = useState(1);
  const [errorMsg, setErrorMsg]   = useState(null);
  const [infoMsg, setInfoMsg]     = useState(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [pipActive, setPipActive] = useState(false);   // Android Picture-in-Picture active
  const [pauseInfo, setPauseInfo] = useState(false);   // Netflix-style info card while paused + idle
  const [hud, setHud]             = useState(null);    // { kind:'volume'|'brightness'|'zoom', value }
  const [seekFx, setSeekFx]       = useState(null);    // { dir:'fwd'|'back', id } — double-tap/seek feedback
  const [volFx, setVolFx]         = useState(null);    // { dir:'up'|'down', value, id } — arrow-key volume pop
  const [playFx, setPlayFx]       = useState(null);    // { playing, id } — centered play/pause pop
  const [upNextDismissed, setUpNextDismissed] = useState(false);
  const [uiScale, setUiScale] = useState(() => (typeof window !== 'undefined' ? scaleFor(window.innerWidth) : 1));
  // Mouse/desktop vs touch (mobile/tablet/native) — drives the control-bar layout.
  const [hasHover, setHasHover] = useState(() =>
    typeof window !== 'undefined' && !!window.matchMedia?.('(hover: hover) and (pointer: fine)')?.matches);
  const seekFxTimer = useRef(null);
  const playFxTimer = useRef(null);
  const menuHoverTimer = useRef(null);   // desktop: delay before a hovered menu opens
  const menuCloseTimer = useRef(null);   // desktop: grace delay before an open menu closes
  const switchTimer = useRef(null);      // stagger: close the OLD menu a beat after the new one opens
  const epBtnRef = useRef(null);   // the active Episodes button, so the popover can anchor above it
  const chBtnRef = useRef(null);   // the Channels button (live), same anchoring contract
  const speedBtnRef = useRef(null);   // the active Speed button, for the speed popover
  const audioBtnRef = useRef(null);   // the active Audio & Subtitles button
  const qualityBtnRef = useRef(null);   // the active Quality button
  const infoBtnRef = useRef(null);   // the active Media-info button
  const nextBtnRef = useRef(null);   // the Next-episode button, for the "Up next" preview anchor
  const muteRef     = useRef(1);                       // remembers pre-mute volume
  const touchedRef  = useRef(0);                       // ts of last touch — suppresses the trailing click
  const pipActiveRef  = useRef(false);                 // in PiP → don't background-pause
  const pipPendingRef = useRef(false);                 // PiP requested, awaiting confirmation
  const hudTimer    = useRef(null);                    // auto-hides the arrow-key volume HUD
  const pauseTimer  = useRef(null);                    // delay before the pause info card appears
  const playBtnRef  = useRef(null);                    // focus target when controls reveal (TV/keyboard)
  const kbdRevealRef = useRef(false);                  // true when controls were last revealed by a key

  // Grow the UI on large monitors / TVs.
  useEffect(() => {
    const onResize = () => setUiScale(scaleFor(window.innerWidth));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Track hover capability so the layout can switch if the input device changes
  // (e.g. a tablet docked to a mouse). Desktop = clustered icon-only bar; touch =
  // centered transport + labelled row.
  useEffect(() => {
    const mq = window.matchMedia?.('(hover: hover) and (pointer: fine)');
    if (!mq) return undefined;
    const on = () => setHasHover(mq.matches);
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);

  // When the controls are revealed by a key/D-pad press, move focus to Play so the
  // remote can navigate from there; don't steal focus on mouse/touch reveals.
  useEffect(() => {
    if (controls && kbdRevealRef.current) {
      kbdRevealRef.current = false;
      playBtnRef.current?.focus?.();
    }
  }, [controls]);

  // Apply remembered/default audio (Hindi) + subtitle (off) once per load.
  const applyPreferredTracks = useCallback((audio, text) => {
    const a = adapterRef.current; if (!a) return;
    const prefAudio = lsGet(PREF_AUDIO, DEFAULT_AUDIO);
    const at = audio.find(t => t.language === prefAudio);
    if (at) { a.selectAudioTrack(at.id); setCurAudio(at.id); }
    const prefSub = lsGet(PREF_SUB, DEFAULT_SUB);
    if (prefSub === 'off') { a.selectTextTrack(-1); setCurText(-1); }
    else {
      const st = text.find(t => t.language === prefSub);
      if (st) { a.selectTextTrack(st.id); setCurText(st.id); }
      else    { a.selectTextTrack(-1); setCurText(-1); }
    }
  }, []);

  // ── adapter lifecycle ──────────────────────────────────────────────────────
  useEffect(() => {
    const adapter = createPlayerAdapter(() => videoRef.current);
    adapterRef.current = adapter;
    appliedRef.current = false;
    triedQualityRef.current = new Set();
    // Stall budget is per-source: a new episode deserves a fresh chance at the
    // quality it was picked for. The user's manual lock deliberately does NOT
    // reset here — having asked for a quality once, they shouldn't have to keep
    // re-asking every time the next episode starts.
    stallRef.current = { since: 0, downgrades: 0 };
    setCurQualityId(mediaFileId ?? fileId);
    setEnded(false); setCountdown(null); setErrorMsg(null); setUpNextDismissed(false);

    let prevHtmlBg, prevBodyBg;
    if (isNative) {
      prevHtmlBg = document.documentElement.style.background;
      prevBodyBg = document.body.style.background;
      document.documentElement.style.background = 'transparent';
      document.body.style.background = 'transparent';
    }

    const offs = [
      adapter.on('time', d => {
        setPosition(d.positionMs || 0);
        if (d.durationMs) setDuration(d.durationMs);
        if (typeof d.bufferedMs === 'number') setBuffered(d.bufferedMs);
        if (Array.isArray(d.bufferedRanges)) setBufferedRanges(d.bufferedRanges);
        progressRef.current = { positionMs: d.positionMs || 0, durationMs: d.durationMs || progressRef.current.durationMs };
      }),
      adapter.on('state', d => {
        if (typeof d.state === 'number') setBuffering(d.state === 2);
        // Play/pause is driven ONLY by the real play state — never by "ready"/buffering
        // transitions — so seeking or re-buffering while paused can't auto-resume the icon.
        if (typeof d.playing === 'boolean') {
          setPlaying(d.playing);
          // First time we're actually playing this session → STREAM_START (once per requestId).
          if (d.playing && !streamStartedRef.current) {
            streamStartedRef.current = true;
            emitStreamEvent('STREAM_START');
          }
        }
      }),
      adapter.on('ended', () => {
        setPlaying(false); setBuffering(false); report(true); setEnded(true);
        if (!streamStoppedRef.current) {
          streamStoppedRef.current = true;
          emitStreamEvent('STREAM_STOP');
        }
      }),
      adapter.on('error', (d) => {
        setBuffering(false);
        emitPlaybackError(d, {
          codec: activeInfo?.video?.[0]?.format
            || activeInfo?.video?.codecId
            || activeInfo?.video?.format
            || '',
          device: `${navigator.platform || ''} ${navigator.userAgent || ''}`.trim().slice(0, 240),
        });
        if (onErrorRef.current?.(d) === true) return;   // caller is retrying — no overlay
        setErrorMsg(d?.message || 'This video could not be played.');
      }),
      adapter.on('info', (d) => { setBuffering(false); if (d?.message) { setInfoMsg(d.message); setTimeout(() => setInfoMsg(null), 3000); } }),
      adapter.on('tracks', d => {
        // `audio` (the file-metadata prop) enriches native tracks so the menu shows clean
        // labels instead of ExoPlayer's raw channel-position dump.
        const runtimeAudio = Array.isArray(d.audio) ? d.audio : [];
        const runtimeText = Array.isArray(d.text) ? d.text : [];
        // Most desktop browsers do not expose audioTracks. A loadedmetadata event
        // arrives with an empty browser track list, which used to overwrite the
        // MediaInfo rows already seeded below. Preserve file metadata as a read-only
        // browser fallback; native ExoPlayer tracks remain switchable as before.
        const audioTr = runtimeAudio.length
          ? enrichAudioTracks(runtimeAudio, trackMetaRef.current.audio)
          : (!isNative ? webAudioTracks(trackMetaRef.current.audio) : []);
        const text = runtimeText.length
          ? enrichTextTracks(runtimeText, trackMetaRef.current.subtitle)
          : (!isNative ? webTextTracks(trackMetaRef.current.subtitle) : []);
        setAudioTracks(audioTr); setTextTracks(text);
        setCurAudio((current) => d.selectedAudio >= 0
          ? d.selectedAudio
          : (current >= 0 ? current : (audioTr.length ? 0 : -1)));
        setCurText((current) => d.selectedText >= 0
          ? d.selectedText
          : (current >= -1 ? current : -1));
        if (!appliedRef.current && (audioTr.length || text.length)) {
          appliedRef.current = true;
          applyPreferredTracks(audioTr, text);
        }
      }),
      // Device volume changed via the hardware keys — keep the in-app bar in
      // sync silently (Android already shows its own system volume overlay, so
      // no extra HUD here).
      adapter.on('volume', (d) => {
        if (typeof d?.value === 'number') setVolume(d.value);
      }),
      // Android PiP enter/exit → hide/show the React overlay so only the video shows.
      adapter.on('pip', (d) => {
        const on = !!d?.pip;
        pipActiveRef.current = on;
        pipPendingRef.current = false;
        setPipActive(on);
      }),
    ];
    // Initialise the bar from the current device media volume.
    adapter.getVolume?.().then((r) => {
      const preferred = Number(lsGet(PREF_VOLUME, -1));
      const next = preferred >= 0 && preferred <= 1 ? preferred : r?.value;
      if (typeof next === 'number') {
        setVolume(next);
        adapter.setVolume?.(next);
      }
    }).catch(() => {});
    adapter.setDecoderMode?.('auto'); // always auto — the player already falls back HW→SW on a decode error

    // Web initially seeds the menu from file metadata. Browsers that later emit an
    // empty loadedmetadata track list must not erase these diagnostic rows.
    if (!isNative && trackMetaRef.current.audio.length) {
      const meta = trackMetaRef.current.audio;
      setAudioTracks(webAudioTracks(meta));
      let idx = meta.findIndex(a => a.language === lsGet(PREF_AUDIO, DEFAULT_AUDIO));
      if (idx < 0) idx = 0;
      setCurAudio(idx);
      appliedRef.current = true;
      // Best-effort: activate the preferred track once the element exists
      // (browsers that expose HTMLMediaElement.audioTracks honour this).
      setTimeout(() => adapter.selectAudioTrack?.(idx), 0);
    }
    if (!isNative) setTextTracks(webTextTracks(trackMetaRef.current.subtitle));
    adapter.load(src, startMs);

    if (isNative) adapter.setOrientation('landscape'); // default to full-screen landscape
    scheduleHide();

    // Heartbeat.
    //
    // Every beat writes the position to the LOCAL cache, which is free and instant and is
    // what actually protects a crash. The network save runs on a much slower cadence —
    // tight for the first two minutes, where most abandonment happens, then relaxed. The
    // old loop pushed a request every 20s regardless: ~270 per episode, and it kept
    // rewriting the same row forever if you paused and walked away.
    beatRef.current = { lastPos: -1, lastNetworkAt: Date.now(), startedAt: Date.now(), force: false };
    const saveTimer = setInterval(() => {
      const beat = beatRef.current;
      const { positionMs } = progressRef.current;
      if (positionMs <= 0) return;
      // Position hasn't moved: paused, buffering or ended. Nothing to record — the
      // transitions into those states save on their own.
      if (!beat.force && Math.abs(positionMs - beat.lastPos) < 1000) return;
      beat.lastPos = positionMs;

      const settledIn = Date.now() - beat.startedAt > 120000;
      const due = Date.now() - beat.lastNetworkAt >= (settledIn ? 90000 : 30000);
      const network = due || beat.force;
      beat.force = false;
      if (network) {
        beat.lastNetworkAt = Date.now();
        emitStreamEvent('STREAM_TICK');
      }
      report(false, { network });
    }, 10000);

    return () => {
      offs.forEach(f => f());
      clearInterval(saveTimer);
      report(false, { network: true, onExit: true }); // save on close/unmount
      if (!streamStoppedRef.current) {
        streamStoppedRef.current = true;
        emitStreamEvent('STREAM_STOP');
      }
      adapter.release();
      clearTimeout(hideTimer.current);
      clearTimeout(seekFxTimer.current);
      clearTimeout(hudTimer.current);
      if (isNative) {
        document.documentElement.style.background = prevHtmlBg;
        document.body.style.background = prevBodyBg;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src]);

  // ── Pause when the app/tab goes to the background ───────────────────────────
  // Video (and its audio) must not keep playing once the user leaves: Home
  // button / app switch on Android, tab hidden or window blur on web.
  useEffect(() => {
    const pauseForBackground = () => {
      if (pipActiveRef.current || pipPendingRef.current) return;  // keep playing in Picture-in-Picture
      const a = adapterRef.current;
      if (!a) return;
      a.pause();
      setPlaying(false);
      report(false, { network: true, onExit: true }); // persist progress on the way out
    };

    let stateListener;
    if (isNative) {
      CapacitorApp.addListener('appStateChange', ({ isActive }) => {
        if (!isActive) pauseForBackground();
      }).then((l) => { stateListener = l; }).catch(() => {});
    }

    const onVisibility = () => { if (document.hidden) pauseForBackground(); };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', pauseForBackground);

    return () => {
      stateListener?.remove?.();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', pauseForBackground);
    };
  }, [report, isNative]);

  // ── controls auto-hide ──────────────────────────────────────────────────────
  const scheduleHide = useCallback(() => {
    clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setControls(false), HIDE_MS);
  }, []);
  const showControls = useCallback(() => { setControls(true); setPauseInfo(false); scheduleHide(); }, [scheduleHide]);

  // ── transport ───────────────────────────────────────────────────────────────
  const togglePlay = useCallback(() => {
    const a = adapterRef.current;
    if (!a) return;
    const willPlay = !playing;
    if (playing) {
      a.pause(); setPlaying(false); report(false, { network: true });
      emitStreamEvent('STREAM_PAUSE');
    } else {
      a.play(); setPlaying(true);
      // Play-after-pause: report a TICK (not a new START) so the session
      // returns to ACTIVE on the backend.
      emitStreamEvent('STREAM_TICK');
    }
    // Brief centered play/pause pop (mirrors the arrow-key volume feedback) — gives
    // desktop click-to-toggle a visual cue now that there's no centered play button.
    setPlayFx({ playing: willPlay, id: Date.now() });
    clearTimeout(playFxTimer.current);
    playFxTimer.current = setTimeout(() => setPlayFx(null), 500);
    showControls();
  }, [playing, showControls, report, emitStreamEvent]);

  // Brief on-screen ±10s feedback (double-tap, seek buttons, arrow keys).
  const flashSeek = useCallback((dir) => {
    clearTimeout(seekFxTimer.current);
    setSeekFx({ dir, id: Date.now() });
    seekFxTimer.current = setTimeout(() => setSeekFx(null), 650);
  }, []);

  const seekBy = useCallback((deltaMs, showUi = true) => {
    const a = adapterRef.current; if (!a) return;
    // Nothing to seek in a live stream, and the buttons for it are already hidden — but
    // the arrow keys and the double-tap gesture also land here, so the guard belongs on
    // the action rather than on each of its triggers.
    if (live) return;
    const target = Math.max(0, Math.min(duration || Infinity, position + deltaMs));
    a.seekTo(target); setPosition(target);
    if (showUi) showControls();     // arrow keys pass false → just the ±10s ripple, no control bar
    flashSeek(deltaMs >= 0 ? 'fwd' : 'back');
    emitStreamEvent('SEEK', { positionMs: Math.round(target) || null });
    beatRef.current.force = true;   // next beat saves; debounces a tap flurry to one
  }, [live, position, duration, showControls, flashSeek, emitStreamEvent]);

  const toggleMute = useCallback(() => {
    const a = adapterRef.current; if (!a) return;
    if (volume > 0) {
      muteRef.current = volume; a.setVolume(0); setVolume(0); lsSet(PREF_VOLUME, 0);
    } else {
      const v = muteRef.current || 1; a.setVolume(v); setVolume(v); lsSet(PREF_VOLUME, v);
    }
    showControls();
  }, [volume, showControls]);

  // Web/desktop volume (scroll-wheel + inline slider). No floating HUD — the always-visible
  // slider in the control row is the feedback (showControls reveals it), so a second bar is
  // redundant. Native keeps the swipe-gesture HUD (it has no slider).
  const setVol = useCallback((val) => {
    const v = Math.max(0, Math.min(1, val));
    adapterRef.current?.setVolume(v);
    setVolume(v);
    lsSet(PREF_VOLUME, v);
    if (v > 0) muteRef.current = v;
  }, []);
  const onWheelVolume = useCallback((e) => {
    if (qualityOpen || episodesOpen || infoOpen) return;   // let an open panel scroll instead
    setVol(volume + (e.deltaY < 0 ? 0.05 : -0.05));
    showControls();
  }, [volume, qualityOpen, episodesOpen, infoOpen, setVol, showControls]);
  // Arrow-key volume (desktop/TV): adjust + flash a brief volume HUD, without revealing the
  // control bar (mirrors the ±10s ripple on left/right seek).
  const bumpVolume = useCallback((delta) => {
    const v = Math.max(0, Math.min(1, volume + delta));
    setVol(v);
    // Centered volume-up/down icon, re-keyed each press so it re-pops like a button click.
    setVolFx({ dir: delta > 0 ? 'up' : 'down', value: v, id: Date.now() });
    clearTimeout(hudTimer.current);
    hudTimer.current = setTimeout(() => setVolFx(null), 700);
  }, [volume, setVol]);

  // Anchor a popover above a control-row button (opens upward), clamped to the viewport.
  const anchorAbove = (el, desiredW) => {
    const r = el.getBoundingClientRect();
    const w = Math.min(Math.round(desiredW * uiScale), Math.round(window.innerWidth * 0.92));
    const left = Math.round(Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2)));
    return { left, width: w, bottom: Math.round(window.innerHeight - r.top + 8) };
  };
  const setMenuOpen = { speed: setSpeedOpen, audioSubs: setAudioSubsOpen, quality: setQualityOpen, info: setInfoOpen, episodes: setEpisodesOpen, next: setNextOpen, channels: setChannelsOpen };
  const closeMenus = () => { clearTimeout(switchTimer.current); setSpeedOpen(false); setEpisodesOpen(false); setAudioSubsOpen(false); setQualityOpen(false); setInfoOpen(false); setNextOpen(false); setChannelsOpen(false); };
  // Switch by CLOSING the current menu first, then opening the new one a beat later — so
  // only one panel is ever on screen (the old leaves, then the new arrives): a clean,
  // one-at-a-time handoff. `setPos` anchors the incoming panel up front. The Next-episode
  // hover preview participates too, so moving to/from it behaves like every other menu.
  const openMenu = (which, setPos) => {
    clearTimeout(menuCloseTimer.current);
    setPos?.();
    const isOpen = { speed: speedOpen, audioSubs: audioSubsOpen, quality: qualityOpen, info: infoOpen, episodes: episodesOpen, next: nextOpen, channels: channelsOpen };
    if (isOpen[which]) { showControls(); return; }        // already open → nothing to switch
    const elseOpen = Object.keys(isOpen).some(k => k !== which && isOpen[k]);
    closeMenus();                                          // current menu animates out
    clearTimeout(switchTimer.current);
    if (elseOpen) switchTimer.current = setTimeout(() => setMenuOpen[which](true), 130);  // then the new one in
    else setMenuOpen[which](true);                         // nothing was open → open immediately
    showControls();
  };
  const openQuality   = (btnRef) => openMenu('quality',   () => { if (btnRef?.current) setQualityPos(anchorAbove(btnRef.current, 340)); });
  const openAudioSubs = (btnRef) => openMenu('audioSubs', () => { if (btnRef?.current) setAudioSubsPos(anchorAbove(btnRef.current, 520)); });
  const openInfo      = (btnRef) => openMenu('info',      () => { if (btnRef?.current) setInfoPos(anchorAbove(btnRef.current, 440)); });
  const openEpisodes  = ()       => openMenu('episodes',  () => { if (epBtnRef.current) setEpPos(anchorAbove(epBtnRef.current, 400)); });
  const openChannels  = ()       => {
    onChannelsOpen?.();   // the list is fetched lazily; this is what triggers it
    openMenu('channels', () => { if (chBtnRef.current) setChPos(anchorAbove(chBtnRef.current, 440)); });
  };
  // Speed: a horizontal slider popover above the Speed button.
  const openSpeed     = ()       => openMenu('speed',     () => { if (speedBtnRef.current) setSpeedPos(anchorAbove(speedBtnRef.current, 460)); });
  // Next-episode "Up next" preview — computes the on-screen nudge for its centered card.
  const openNext      = ()       => openMenu('next',      () => {
    const el = nextBtnRef.current; if (!el) { setNextShift(0); return; }
    const r = el.getBoundingClientRect();
    const cardW = Math.min(Math.round(320 * uiScale), Math.round(window.innerWidth * 0.8));
    const cx = r.left + r.width / 2;
    const rightOver = (cx + cardW / 2) - (window.innerWidth - 8);
    const leftOver = 8 - (cx - cardW / 2);
    setNextShift(Math.round(rightOver > 0 ? -rightOver : (leftOver > 0 ? leftOver : 0)));
  });
  // Desktop hover-to-open for EVERY control-bar menu (mirrors the episodes behaviour):
  // hovering a button opens its menu after a short delay; leaving both the button and the
  // panel closes it after a grace period (which bridges the gap between them). On touch
  // there's no hover, so menus open on tap and stay until an outside tap / the ✕ / a pick.
  const cancelMenuClose = () => clearTimeout(menuCloseTimer.current);
  const scheduleMenuClose = () => {
    if (!hasHover) return;
    // Short grace — just enough to bridge the small gap between a button and its panel;
    // feels like an instant close when the pointer leaves the hover area.
    clearTimeout(menuCloseTimer.current);
    menuCloseTimer.current = setTimeout(closeMenus, 180);
  };
  const hoverOpen = (openFn) => {
    if (!hasHover) return;
    cancelMenuClose();
    clearTimeout(menuHoverTimer.current);
    menuHoverTimer.current = setTimeout(openFn, 300);
  };
  const hoverLeaveBtn = () => {
    if (!hasHover) return;
    clearTimeout(menuHoverTimer.current);
    scheduleMenuClose();
  };
  // Android PiP. Mark pending BEFORE the app backgrounds so the background-pause is skipped;
  // pipActive is confirmed by the 'pip' event (or pending clears on failure/timeout).
  const enterPip = () => {
    pipPendingRef.current = true;
    adapterRef.current?.enterPip?.();
    setTimeout(() => { pipPendingRef.current = false; }, 1500);
  };

  const rotate = () => {
    const next = !landscape; setLandscape(next); setLocked(false);
    adapterRef.current?.setOrientation(next ? 'landscape' : 'portrait'); showControls();
  };
  const toggleLock = () => {
    const next = !locked; setLocked(next);
    adapterRef.current?.setOrientation(next ? 'locked' : 'sensor'); showControls();
  };
  const close = () => { adapterRef.current?.release(); onClose?.(); };

  // Mobile web: force landscape by entering fullscreen + locking the screen orientation.
  // Works on Android Chrome (orientation lock requires fullscreen); iOS Safari has no
  // lock API and desktop is excluded, so both are graceful no-ops. The native app drives
  // orientation through the plugin instead.
  const lockLandscape = useCallback(async () => {
    if (isNative || hasHover) return;
    try {
      const root = rootRef.current;
      if (root?.requestFullscreen && !document.fullscreenElement) await root.requestFullscreen();
      await window.screen?.orientation?.lock?.('landscape');
    } catch { /* best-effort — user-gesture / iOS / desktop limits */ }
  }, [isNative, hasHover]);

  useEffect(() => {
    if (isNative || hasHover) return undefined;
    lockLandscape();                          // attempt now (some browsers need a gesture)…
    const root = rootRef.current;
    const onFirst = () => lockLandscape();    // …and on the first touch, which guarantees one
    root?.addEventListener('pointerdown', onFirst, { once: true });
    return () => {
      root?.removeEventListener('pointerdown', onFirst);
      try { window.screen?.orientation?.unlock?.(); } catch { /* ignore */ }
      // exitFullscreen returns a Promise, so a rejection escapes this try/catch entirely
      // and surfaces as an unhandled rejection — catch it on the promise instead.
      try { if (document.fullscreenElement) document.exitFullscreen?.()?.catch(() => {}); } catch { /* ignore */ }
    };
  }, [isNative, hasHover, lockLandscape]);

  // ── track / speed / quality selection ───────────────────────────────────────
  const chooseAudio = (t) => {
    if (!t || t.unavailableOnWeb) return;
    adapterRef.current?.selectAudioTrack(t.id);
    setCurAudio(t.id);
    lsSet(PREF_AUDIO, t.language);
  };
  const chooseSub   = (t) => {
    if (!t) { adapterRef.current?.selectTextTrack(-1); setCurText(-1); lsSet(PREF_SUB, DEFAULT_SUB); }
    else if (!t.unavailableOnWeb) {
      adapterRef.current?.selectTextTrack(t.id); setCurText(t.id); lsSet(PREF_SUB, t.language);
    }
  };
  const chooseSpeed = (i) => { setRateIdx(i); adapterRef.current?.setRate(SPEEDS[i]); };

  /**
   * Re-seed the audio menu when the quality changes.
   *
   * On web, MediaInfo is the authoritative readable fallback because HTMLMediaElement
   * audioTracks is unsupported in most browsers. A quality switch reloads the video
   * WITHOUT changing the source, so the rows otherwise describe the master opened with,
   * down to its bitrate and sample rate. Guarded so the source's own seed isn't
   * immediately redone.
   */
  const seededFor = useRef(null);
  useEffect(() => {
    if (isNative || !curQualityId) return;
    if (seededFor.current === curQualityId) return;
    const first = seededFor.current === null;
    seededFor.current = curQualityId;
    if (first) return;                        // the [src] effect already seeded this one

    const meta = trackMetaRef.current.audio;
    if (!meta.length) return;
    setAudioTracks(webAudioTracks(meta));
    let idx = meta.findIndex(a => a.language === lsGet(PREF_AUDIO, DEFAULT_AUDIO));
    if (idx < 0) idx = 0;
    setCurAudio(idx);
    adapterRef.current?.selectAudioTrack?.(idx);
  }, [curQualityId, isNative]);
  /**
   * Switch the playing file.
   *
   * `byUser` distinguishes an explicit pick from an automatic one. A manual
   * choice latches `qualityLockedRef`, which permanently disables both the
   * stall downgrade and the decode-error downgrade for this playback — the
   * viewer has told us what they want and the player shouldn't argue.
   */
  const chooseQuality = (v, byUser = false) => {
    if (byUser) qualityLockedRef.current = true;
    appliedRef.current = false;                 // re-apply track prefs after the reload
    stallRef.current = { since: 0, downgrades: stallRef.current.downgrades };
    adapterRef.current?.load(v.url, progressRef.current.positionMs);
    setCurQualityId(v.mediaFileId);
  };

  // ── next-episode autoplay (default ON, 10s) ─────────────────────────────────
  // Switch to another episode with instant feedback: show the buffering spinner
  // right away (the parent resolves the next episode's URL + resume point async,
  // so without this the old frame sits frozen for a moment).
  const switchEpisode = useCallback((ep) => {
    if (!ep) return;
    setBuffering(true);
    setEnded(false);
    setCountdown(null);
    setUpNextDismissed(false);
    onSelectEpisode?.(ep);
  }, [onSelectEpisode]);

  const goNext = useCallback(() => {
    if (!nextEpisode) return;
    switchEpisode(nextEpisode);
  }, [nextEpisode, switchEpisode]);

  useEffect(() => {
    if (!ended || !nextEpisode) return undefined;
    setCountdown(10);
    const iv = setInterval(() => {
      setCountdown(c => {
        if (c == null) return null;
        if (c <= 1) { clearInterval(iv); goNext(); return null; }
        return c - 1;
      });
    }, 1000);
    return () => clearInterval(iv);
  }, [ended, nextEpisode, goNext]);

  const cancelAutoplay = () => { setCountdown(null); setEnded(false); };

  // ── web fullscreen ──────────────────────────────────────────────────────────
  const toggleFullscreen = useCallback(() => {
    try {
      if (!document.fullscreenElement) rootRef.current?.requestFullscreen?.();
      else document.exitFullscreen?.();
    } catch { /* not supported */ }
    showControls();
  }, [showControls]);
  useEffect(() => {
    const onFs = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  // Pause info card (Netflix-style): once the controls idle-hide while the video is paused,
  // reveal show/episode info for a clean screen. Keyed off `controls` going false (the idle
  // signal, reset on every interaction via scheduleHide) so the card RE-ARMS after any
  // interaction that leaves the video paused — previously it fired once and never returned —
  // and never pops mid-interaction. Never shown while playing / buffering / ended / errored / PiP.
  useEffect(() => {
    clearTimeout(pauseTimer.current);
    const menuOpen = speedOpen || audioSubsOpen || qualityOpen || infoOpen || episodesOpen || nextOpen;
    const idlePaused = !controls && !menuOpen && !playing && !buffering && !ended && !errorMsg && !pipActive;
    if (idlePaused) pauseTimer.current = setTimeout(() => setPauseInfo(true), 250);
    else setPauseInfo(false);
    return () => clearTimeout(pauseTimer.current);
  }, [controls, speedOpen, audioSubsOpen, qualityOpen, infoOpen, episodesOpen, nextOpen, playing, buffering, ended, errorMsg, pipActive]);

  /** Next variant below the current one that we haven't already tried. */
  const nextLowerVariant = useCallback(() => {
    const curH = variants.find(v => v.mediaFileId === curQualityId)?.height ?? 0;
    return variants
      .filter(v => v.height > 0 && (curH === 0 || v.height < curH) && !triedQualityRef.current.has(v.mediaFileId))
      .sort((a, b) => b.height - a.height)[0] ?? null;
  }, [variants, curQualityId]);

  // ── auto-downgrade quality on a fatal decode error ──────────────────────────
  // Fires after native HW→SW fallback also failed. Picks the next lower variant.
  useEffect(() => {
    if (!errorMsg) return;
    // An explicit choice wins even here: if the viewer asked for this file and it
    // won't decode, show them the error rather than silently playing another.
    if (qualityLockedRef.current) return;
    const lower = nextLowerVariant();
    if (lower) {
      triedQualityRef.current.add(curQualityId);
      setErrorMsg(null);
      setInfoMsg(`Couldn't play this quality — switching to ${lower.label}`);
      setTimeout(() => setInfoMsg(null), 3500);
      chooseQuality(lower);
    }
    // no lower variant → leave errorMsg set so the error overlay shows
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [errorMsg]);

  // ── auto-downgrade on a sustained stall ─────────────────────────────────────
  //
  // Playback is discrete files over progressive HTTP, so there is no manifest to
  // adapt within: the only lever is to reload a smaller file at the same
  // position. That costs a visible re-buffer, which is why it waits for a
  // SUSTAINED stall rather than reacting to the normal dips a progressive
  // download produces at seeks and keyframes.
  //
  // Deliberately conservative:
  //   • only while nominally playing (a paused/ended video isn't stalling)
  //   • only after STALL_GRACE_MS of continuous buffering
  //   • at most MAX_AUTO_DOWNGRADES per playback, so a genuinely bad connection
  //     walks down the ladder once instead of oscillating
  //   • never once the viewer has chosen a quality by hand
  useEffect(() => {
    const STALL_GRACE_MS = 12000;
    const MAX_AUTO_DOWNGRADES = 2;

    if (qualityLockedRef.current) return undefined;
    if (!buffering || !playing || ended || errorMsg) { stallRef.current.since = 0; return undefined; }
    if (stallRef.current.downgrades >= MAX_AUTO_DOWNGRADES) return undefined;
    if (variants.length < 2) return undefined;

    stallRef.current.since = Date.now();
    const timer = setTimeout(() => {
      // Re-check under the lock: the viewer may have picked a quality, or
      // playback may have recovered, during the grace window.
      if (qualityLockedRef.current || !stallRef.current.since) return;
      const lower = nextLowerVariant();
      if (!lower) return;
      stallRef.current.downgrades += 1;
      setInfoMsg(`Slow connection — switching to ${lower.label}`);
      setTimeout(() => setInfoMsg(null), 3500);
      chooseQuality(lower);
    }, STALL_GRACE_MS);

    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buffering, playing, ended, errorMsg, variants.length, nextLowerVariant]);

  // Keyboard shortcuts (web): space/k play, ←/→ seek, m mute, Esc close; any key reveals controls.
  useEffect(() => {
    const onKey = (e) => {
      // Arrow keys → volume (↑/↓) + seek (←/→) with just a HUD / ±10s ripple and NO control
      // bar — unless a panel is open, where arrows navigate it (focus) instead.
      if (!qualityOpen && !episodesOpen && !speedOpen && !audioSubsOpen && !infoOpen) {
        switch (e.key) {
          case 'ArrowUp':    e.preventDefault(); bumpVolume(0.05);  return;
          case 'ArrowDown':  e.preventDefault(); bumpVolume(-0.05); return;
          case 'ArrowRight': e.preventDefault(); seekBy(10000, false);  return;
          case 'ArrowLeft':  e.preventDefault(); seekBy(-10000, false); return;
          default: break;
        }
      }
      // Controls hidden → the first (non-arrow) key reveals them + focuses Play (TV/remote).
      // Exception: space / k are play-pause — they must toggle immediately, not just reveal.
      if (!controls && e.key !== 'Escape' && e.key !== ' ' && e.key !== 'k') {
        kbdRevealRef.current = true;
        showControls();
        if (e.key === 'Enter') e.preventDefault();
        return;
      }
      switch (e.key) {
        case ' ': case 'k': e.preventDefault(); togglePlay(); break;
        case 'm': case 'M': e.preventDefault(); toggleMute(); break;
        case 'f': case 'F': if (!isNative) toggleFullscreen(); break;
        case 'Escape':
          // Back closes any open panel first, else closes the player.
          if (qualityOpen || episodesOpen || speedOpen || audioSubsOpen || infoOpen) closeMenus();
          else if (!document.fullscreenElement) close();
          break;
        default: showControls();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [controls, qualityOpen, episodesOpen, speedOpen, audioSubsOpen, infoOpen, togglePlay, toggleMute, seekBy, showControls, toggleFullscreen, isNative, bumpVolume]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── seek bar drag + hover preview ───────────────────────────────────────────
  // Builds the { leftPx, time } preview from a 0..1 fraction along the bar,
  // clamping leftPx so the tooltip/thumbnail stays inside the player edges.
  const PREVIEW_HALF = 80; // half the preview bubble width (px)
  const previewAt = useCallback((frac) => {
    const el = barRef.current;
    if (!el || !duration) return;
    const w = el.clientWidth;
    const f = Math.max(0, Math.min(1, frac));
    setPreview({ leftPx: Math.max(PREVIEW_HALF, Math.min(w - PREVIEW_HALF, f * w)), time: f * duration });
  }, [duration]);

  const onBarHover = (e) => {
    if (scrub != null || !barRef.current || (e.pointerType && e.pointerType !== 'mouse')) return;
    previewAt((e.clientX - barRef.current.getBoundingClientRect().left) / barRef.current.clientWidth);
  };
  const onBarLeave = () => { if (scrub == null) setPreview(null); };

  const onScrubChange = (e) => {
    const ms = Number(e.target.value);
    setScrub(ms); showControls();
    if (duration) previewAt(ms / duration);
  };
  const onScrubCommit = () => {
    if (scrub != null) {
      adapterRef.current?.seekTo(scrub); setPosition(scrub);
      emitStreamEvent('SEEK', { positionMs: Math.round(scrub) || null });
      beatRef.current.force = true;
    }
    setScrub(null); setPreview(null);
  };

  // ── gestures (native + web touch): double-tap seek, vertical swipe = bright/vol ─
  const dist = (a, b) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);

  const onTouchStart = (e) => {
    touchedRef.current = Date.now();         // mark touch so the trailing click is ignored
    if (e.touches.length === 2) {            // pinch-to-zoom
      gestureRef.current = { pinch: true, startDist: dist(e.touches[0], e.touches[1]), startZoom: zoom };
      return;
    }
    // Ignore touches that land on an interactive control — let the button/seek-bar
    // handle them, don't treat them as a player gesture.
    if (e.target.closest?.('button, input')) { gestureRef.current = { skip: true }; return; }
    const t = e.touches[0];
    gestureRef.current = {
      x: t.clientX, y: t.clientY, t: Date.now(),
      side: t.clientX < window.innerWidth / 2 ? 'left' : 'right',
      startVol: volume, startBright: brightness, moved: false,
    };
  };
  const onTouchMove = (e) => {
    const g = gestureRef.current; if (!g || g.skip) return;
    if (g.pinch) {
      if (e.touches.length < 2) return;
      const z = Math.max(1, Math.min(3, g.startZoom * (dist(e.touches[0], e.touches[1]) / g.startDist)));
      setZoom(z); adapterRef.current?.setZoom(z); setHud({ kind: 'zoom', value: z });
      return;
    }
    const t = e.touches[0];
    const dy = g.y - t.clientY;            // up = positive
    if (Math.abs(dy) < 12 && !g.moved) return;
    g.moved = true;
    const frac = dy / (window.innerHeight * 0.6);   // full swipe ≈ 60% of height
    if (g.side === 'right') {
      const val = Math.max(0, Math.min(1, g.startVol + frac));
      setVolume(val); adapterRef.current?.setVolume(val); lsSet(PREF_VOLUME, val);
      setHud({ kind: 'volume', value: val });
    } else {
      const val = Math.max(0.05, Math.min(1, g.startBright + frac));
      setBrightness(val); adapterRef.current?.setBrightness(val); lsSet(PREF_BRIGHTNESS, val);
      setHud({ kind: 'brightness', value: val });
    }
  };
  const onTouchEnd = () => {
    const g = gestureRef.current; gestureRef.current = null;
    if (g?.skip) return;
    if (g?.pinch || g?.moved) { setTimeout(() => setHud(null), 600); return; }
    setPauseInfo(false);   // any tap dismisses the pause info card
    // It was a tap → detect double-tap on a side third for seek, else toggle controls.
    const now = Date.now();
    const isDouble = now - tapRef.current.last < 300;
    const x = g ? g.x : tapRef.current.x;
    if (isDouble) {
      tapRef.current.last = 0;
      const third = window.innerWidth / 3;
      if (x < third)            seekBy(-10000);
      else if (x > 2 * third)   seekBy(10000);
      else                      togglePlay();
    } else {
      tapRef.current = { last: now, x };
      setControls(c => { const nv = !c; if (nv) scheduleHide(); return nv; });
    }
  };

  // Any control-bar menu OR the "Up next" preview → hides the progress bar + pins the
  // controls, so every overlay behaves identically.
  const anyMenuOpen = speedOpen || audioSubsOpen || qualityOpen || infoOpen || episodesOpen || nextOpen || channelsOpen;
  // While one is open: keep the controls pinned (never idle-hide) so it isn't orphaned;
  // resume the normal auto-hide once everything closes.
  useEffect(() => {
    if (anyMenuOpen) { clearTimeout(hideTimer.current); setControls(true); }
    else scheduleHide();
  }, [anyMenuOpen, scheduleHide]);
  const displayPos = scrub != null ? scrub : position;
  const pct = duration > 0 ? Math.min(100, (displayPos / duration) * 100) : 0;
  // Loaded indicator = the ONE contiguous buffered region around the current playhead
  // (like YouTube), so a stray earlier/later range doesn't read as "loaded after a gap".
  // Web sends real ranges (v.buffered); native sends a single contiguous bufferedMs.
  const bufferedSegs = (() => {
    if (!(duration > 0)) return [];
    if (bufferedRanges.length) {
      const cover = bufferedRanges.find(([s, e]) => position >= s - 300 && position <= e + 300);
      return cover ? [[Math.max(0, (cover[0] / duration) * 100), Math.min(100, (cover[1] / duration) * 100)]] : [];
    }
    return buffered > 0 ? [[0, Math.min(100, (buffered / duration) * 100)]] : [];
  })();
  // "Up next" card appears in the last 60s — series these days end on 1–3 min of
  // credits, so prompt the next episode before the file actually finishes.
  const nearEnd = duration > 0 && position > 0 && (duration - position) <= 60000;
  const showUpNext = nextEpisode && !ended && nearEnd && !upNextDismissed && countdown == null;

  return nativeHeadless ? (
    <div ref={rootRef} style={{ display: 'none' }} />
  ) : (
    <ScaleCtx.Provider value={uiScale}>
    <div
      ref={rootRef}
      className="dbw-player"
      onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd}
      onMouseMove={!isNative ? showControls : undefined}   // desktop: reveal controls on mouse move
      onWheel={!isNative ? onWheelVolume : undefined}       // desktop: scroll to change volume
      onClick={!isNative ? (e) => {
        if (e.target.closest('button, input')) return;        // controls handle their own clicks
        if (Date.now() - touchedRef.current < 700) return;    // a touch tap already handled it
        togglePlay();                                         // desktop click = play/pause (also reveals controls)
      } : undefined}
      style={{ position: 'fixed', inset: 0, zIndex: 2000, background: isNative ? 'transparent' : '#000',
               overflow: 'hidden', color: '#fff', fontFamily: 'system-ui, sans-serif', touchAction: 'none',
               // Desktop: hide the cursor while the controls are hidden; mouse move re-shows both.
               cursor: (!isNative && !controls) ? 'none' : 'default' }}
    >
      <style>{PLAYER_CSS}</style>

      {/* Web video surface (native renders behind the WebView) */}
      {!isNative && (
        <video ref={videoRef} playsInline preload="auto"
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain', background: '#000' }} />
      )}

      {/* In Android PiP the whole window is the tiny video — hide every overlay so only the
          native video (behind the transparent WebView) shows. */}
      {!pipActive && (<>

      {/* Double-tap / seek feedback (±10s ripple on the relevant side) */}
      {seekFx && (
        <div key={seekFx.id} style={{ position: 'absolute', top: 0, bottom: 0, width: '34%', zIndex: 24,
          ...(seekFx.dir === 'fwd' ? { right: 0 } : { left: 0 }),
          display: 'grid', placeItems: 'center', pointerEvents: 'none' }}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2,
            width: 116, height: 116, borderRadius: '50%', background: 'rgba(0,0,0,0.45)',
            animation: 'dbw-seekfx 0.65s ease-out forwards' }}>
            {seekFx.dir === 'fwd' ? <Forward10Icon sx={{ fontSize: 36 }} /> : <Replay10Icon sx={{ fontSize: 36 }} />}
            <span style={{ fontSize: 13, fontWeight: 700 }}>{seekFx.dir === 'fwd' ? '+10s' : '-10s'}</span>
          </div>
        </div>
      )}

      {/* Arrow-key volume feedback — a centered icon that pops on each key press */}
      {volFx && (
        <div key={volFx.id} style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', pointerEvents: 'none', zIndex: 24 }}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 4,
            width: 120, height: 120, borderRadius: '50%', background: 'rgba(0,0,0,0.5)',
            animation: 'dbw-seekfx 0.65s ease-out forwards' }}>
            {volFx.value === 0
              ? <VolumeOffIcon sx={{ fontSize: 42 }} />
              : volFx.dir === 'up' ? <VolumeUpIcon sx={{ fontSize: 42 }} /> : <VolumeDownIcon sx={{ fontSize: 42 }} />}
            <span style={{ fontSize: 14, fontWeight: 700 }}>{Math.round(volFx.value * 100)}%</span>
          </div>
        </div>
      )}

      {/* Play/pause pop — brief centered icon on every toggle (mirrors the volume
          feedback). Desktop only: touch/mobile already has the center transport buttons
          (play/pause + seek), so a centered pop would just overlap them. */}
      {playFx && hasHover && (
        <div key={playFx.id} style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', pointerEvents: 'none', zIndex: 24 }}>
          <div style={{ display: 'grid', placeItems: 'center',
            width: Math.round(96 * uiScale), height: Math.round(96 * uiScale), borderRadius: '50%',
            background: 'rgba(0,0,0,0.5)', animation: 'dbw-seekfx 0.5s ease-out forwards' }}>
            {playFx.playing
              ? <PlayArrowIcon sx={{ fontSize: Math.round(46 * uiScale) }} />
              : <PauseIcon sx={{ fontSize: Math.round(46 * uiScale) }} />}
          </div>
        </div>
      )}

      {/* Buffering spinner */}
      {buffering && !errorMsg && (
        <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', pointerEvents: 'none' }}>
          <CircularProgress size={56} sx={{ color: '#fff' }} />
        </div>
      )}

      {/* Pause info card (appears ~1.5s after pausing; any interaction dismisses it) */}
      {pauseInfo && (
        <motion.div
          initial={reduce ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.4 }}
          style={{ position: 'absolute', inset: 0, zIndex: 22, pointerEvents: 'none', display: 'flex', alignItems: 'center',
            padding: `0 ${Math.round(64 * uiScale)}px`,
            background: 'linear-gradient(90deg, rgba(0,0,0,0.85), rgba(0,0,0,0.45) 45%, transparent 72%)' }}>
          <div style={{ maxWidth: Math.round(560 * uiScale), minWidth: 0 }}>
            <div style={{ fontSize: Math.round(13 * uiScale), color: '#bbb', letterSpacing: 1, textTransform: 'uppercase' }}>
              {curEp ? 'You’re watching' : 'Paused'}
            </div>
            <div style={{ fontSize: Math.round(34 * uiScale), fontWeight: 800, lineHeight: 1.1, marginTop: 6,
              overflow: 'hidden', textOverflow: 'ellipsis', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>
              {title}
            </div>
            {curEp && (
              <div style={{ fontSize: Math.round(16 * uiScale), color: TEAL, fontWeight: 600, marginTop: 8 }}>
                {epTitle(curEp)}{curEp.runtime ? ` · ${curEp.runtime}m` : ''}
              </div>
            )}
            {(curEp?.overview || overview) && (
              <div style={{ fontSize: Math.round(14 * uiScale), color: '#dcdcdc', lineHeight: 1.5, marginTop: 12,
                display: '-webkit-box', WebkitLineClamp: 4, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                {curEp?.overview || overview}
              </div>
            )}
            <SpecBadges badges={specBadges} scale={uiScale} />
          </div>
        </motion.div>
      )}

      {/* Transient info toast (e.g. decoder fallback) */}
      {infoMsg && (
        <div style={{ position: 'absolute', top: 16, left: '50%', transform: 'translateX(-50%)', zIndex: 26,
          background: 'rgba(0,0,0,0.8)', borderRadius: 8, padding: '8px 16px', fontSize: 13, pointerEvents: 'none' }}>
          {infoMsg}
        </div>
      )}

      {/* Fatal playback error */}
      {errorMsg && (
        <div style={{ position: 'absolute', inset: 0, zIndex: 40, display: 'flex', flexDirection: 'column',
          alignItems: 'center', justifyContent: 'center', gap: 16, background: 'rgba(0,0,0,0.85)', padding: 24, textAlign: 'center' }}>
          <ErrorOutlineIcon sx={{ fontSize: 44, color: '#f44336' }} />
          <div style={{ fontSize: 15, maxWidth: 360 }}>{errorMsg}</div>
          <div style={{ fontSize: 12, color: '#999', maxWidth: 360 }}>
            This file’s video or audio format isn’t supported on this device.
          </div>
          <button onClick={close}
            style={{ marginTop: 4, padding: '10px 22px', background: TEAL, color: '#fff', border: 'none', borderRadius: 8, fontWeight: 700, cursor: 'pointer' }}>
            Close
          </button>
        </div>
      )}

      {/* Brightness (left) / Volume (right) — vertical HUD on the relevant edge */}
      {hud && hud.kind !== 'zoom' && (
        <div style={{ position: 'absolute', top: '50%', transform: 'translateY(-50%)',
          ...(hud.kind === 'brightness' ? { left: 24 } : { right: 24 }),
          display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10,
          background: 'rgba(0,0,0,0.6)', borderRadius: 22, padding: '16px 12px', pointerEvents: 'none' }}>
          {hud.kind === 'volume' ? <VolumeUpIcon /> : <BrightnessHighIcon />}
          <span style={{ fontSize: 12, fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>
            {Math.round(hud.value * 100)}%
          </span>
          <div style={{ width: 6, height: 130, background: 'rgba(255,255,255,0.3)', borderRadius: 3,
            display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', overflow: 'hidden' }}>
            <div style={{ width: '100%', height: `${Math.round(hud.value * 100)}%`, background: '#fff', borderRadius: 3 }} />
          </div>
        </div>
      )}

      {/* Zoom indicator (centered) */}
      {hud && hud.kind === 'zoom' && (
        <div style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%,-50%)',
          background: 'rgba(0,0,0,0.7)', borderRadius: 12, padding: '10px 18px', fontWeight: 700, pointerEvents: 'none' }}>
          {hud.value.toFixed(1)}×
        </div>
      )}

      {/* Controls overlay */}
      {controls && !locked && (
        <>
          {/* gradient scrims (stronger at the bottom for the taller control bar) */}
          <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none',
            background: 'linear-gradient(rgba(0,0,0,0.6), transparent 20%, transparent 58%, rgba(0,0,0,0.88))' }} />

          {/* Top bar: close + show name (left); orientation controls (right, native) */}
          <div style={row('absolute', { top: 0, left: 0, right: 0, padding: 14, justifyContent: 'space-between' })}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
              <IconBtn onClick={close} ariaLabel="Close player"><CloseIcon /></IconBtn>
              <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                <span style={{ fontWeight: 700, fontSize: Math.round(16 * uiScale), overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title}</span>
                {curEp && (
                  <span style={{ fontSize: Math.round(13 * uiScale), color: '#bbb', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {epTitle(curEp)}
                  </span>
                )}
              </div>
            </div>
            {(isNative || !hasHover) && (
              <div style={{ display: 'flex', gap: 4 }}>
                {isNative && <IconBtn onClick={enterPip} ariaLabel="Picture in picture"><PictureInPictureAltIcon /></IconBtn>}
                {isNative && <IconBtn onClick={rotate} ariaLabel="Rotate screen"><ScreenRotationIcon /></IconBtn>}
                {isNative && <IconBtn onClick={toggleLock} ariaLabel={locked ? 'Unlock controls' : 'Lock controls'}>{locked ? <LockIcon /> : <LockOpenIcon />}</IconBtn>}
              </div>
            )}
          </div>

          {/* Center transport — touch only (desktop moves play/seek to the bottom-left bar) */}
          {!hasHover && (
          <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center',
            justifyContent: 'center', gap: 48, pointerEvents: 'none' }}>
            {!live && <IconBtn big onClick={() => seekBy(-10000)} ariaLabel="Rewind 10 seconds"><Replay10Icon sx={{ fontSize: 38 }} /></IconBtn>}
            <IconBtn big focusRef={playBtnRef} onClick={togglePlay} ariaLabel={playing ? 'Pause' : 'Play'}>
              <AnimatePresence mode="wait" initial={false}>
                <motion.span key={playing ? 'pause' : 'play'} style={{ display: 'flex' }}
                  initial={{ scale: 0.5, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.5, opacity: 0 }}
                  transition={{ duration: 0.15, ease: 'easeOut' }}>
                  {playing ? <PauseIcon sx={{ fontSize: 52 * uiScale }} /> : <PlayArrowIcon sx={{ fontSize: 52 * uiScale }} />}
                </motion.span>
              </AnimatePresence>
            </IconBtn>
            {!live && <IconBtn big onClick={() => seekBy(10000)} ariaLabel="Forward 10 seconds"><Forward10Icon sx={{ fontSize: 38 }} /></IconBtn>}
          </div>
          )}

          {/* Bottom bar: full-width progress → time → control row (icon + label) */}
          <motion.div
            initial={reduce ? false : { opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: '0 28px 16px' }}>

            {/* Progress bar + time. Hidden while a menu is open (Netflix-style — the menu
                gets a clean, uncluttered backdrop). */}
            {!live && !anyMenuOpen && (<>
            {/* full-width progress bar — wrapper carries hover→time math + the preview bubble.
                Fill is a 3-stop gradient: teal (played) → light (buffered) → dark (unloaded). */}
            <div ref={barRef}
              style={{ position: 'relative', height: 24, cursor: 'ew-resize', touchAction: 'none' }}
              onPointerMove={onBarHover} onPointerLeave={onBarLeave}>
              {preview && (
                <ScrubPreview leftPx={preview.leftPx} time={preview.time} duration={duration} fmt={fmt}
                  thumb={storyboardTile(storyboard, preview.time)} />
              )}
              {preview && (
                <div style={{
                  position: 'absolute', left: preview.leftPx, top: 3, bottom: 3,
                  width: 2, transform: 'translateX(-1px)', background: 'rgba(255,255,255,0.8)',
                  pointerEvents: 'none', zIndex: 5,
                }} />
              )}
              {/* One 5px strip (track → loaded segments → played fill), centered in the row,
                  so every layer shares the same 0–100% coordinate system and stays aligned.
                  The seek input overlays it with a transparent track — only its thumb shows. */}
              <div style={{ position: 'absolute', left: 0, right: 0, top: '50%', transform: 'translateY(-50%)',
                height: 5, borderRadius: 999, background: 'rgba(255,255,255,0.22)', overflow: 'hidden', pointerEvents: 'none' }}>
                {bufferedSegs.map(([s, e], i) => (
                  <div key={i} style={{ position: 'absolute', top: 0, bottom: 0, left: `${s}%`,
                    width: `${Math.max(0, e - s)}%`, background: 'rgba(255,255,255,0.5)' }} />
                ))}
                <div style={{ position: 'absolute', top: 0, bottom: 0, left: 0, width: `${pct}%`, background: TEAL }} />
              </div>
              <input className="dbw-range dbw-seek" type="range" min={0} max={duration || 0} aria-label="Seek"
                value={Math.min(displayPos, duration || displayPos)}
                onChange={onScrubChange} onPointerUp={onScrubCommit} onTouchEnd={onScrubCommit} onMouseUp={onScrubCommit}
                style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', margin: 0, background: 'transparent' }} />
            </div>

            {/* time below the bar, on the edges */}
            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 6,
              fontSize: Math.round(12 * uiScale), color: '#ccc', fontVariantNumeric: 'tabular-nums' }}>
              <span>{fmt(displayPos)}</span>
              <span>{fmt(duration)}</span>
            </div>
            </>)}

            {/* Control row. Desktop: transport + volume clustered left, everything else
                right, icon-only with hover tooltips. Touch: centered, equal-spaced,
                labelled buttons (label left of icon); Settings lives top-right instead. */}
            {hasHover ? (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 6, gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                  <CtrlBtn icon={playing ? <PauseIcon /> : <PlayArrowIcon />} tip={playing ? 'Pause' : 'Play'}
                    ariaLabel={playing ? 'Pause' : 'Play'} focusRef={playBtnRef} onClick={togglePlay} />
                  {live && <LiveBadge buffering={buffering} scale={uiScale} />}
                  {!live && <CtrlBtn icon={<Replay10Icon />} tip="Back 10s" ariaLabel="Rewind 10 seconds" onClick={() => seekBy(-10000)} />}
                  {!live && <CtrlBtn icon={<Forward10Icon />} tip="Forward 10s" ariaLabel="Forward 10 seconds" onClick={() => seekBy(10000)} />}
                  <VolumeControl volume={volume} hasHover={hasHover} onToggleMute={toggleMute} onSetVol={setVol} />
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                  {live && (
                    <span ref={chBtnRef} style={{ display: 'inline-flex' }}
                      onMouseEnter={() => hoverOpen(openChannels)} onMouseLeave={hoverLeaveBtn}>
                      <CtrlBtn icon={<LiveTvIcon />} tip="Channels" active={channelsOpen}
                        ariaLabel="Channel list" onClick={openChannels} />
                    </span>
                  )}
                  {!live && (
                  <span ref={speedBtnRef} style={{ display: 'inline-flex' }}
                    onMouseEnter={() => hoverOpen(openSpeed)} onMouseLeave={hoverLeaveBtn}>
                    <CtrlBtn icon={<SpeedIcon />} label={`${SPEEDS[rateIdx]}×`} tip="Playback speed"
                      active={rateIdx !== SPEED_NORMAL_IDX} ariaLabel="Playback speed" onClick={openSpeed} />
                  </span>
                  )}
                  <span ref={audioBtnRef} style={{ display: 'inline-flex' }}
                    onMouseEnter={() => hoverOpen(() => openAudioSubs(audioBtnRef))} onMouseLeave={hoverLeaveBtn}>
                    <CtrlBtn icon={<AudiotrackIcon />}
                      label={`Tracks ${audioTracks.length + textTracks.length}`}
                      tip={textTracks.length ? `${textTracks.length} embedded subtitle track(s)` : 'Audio & subtitles'} active={audioSubsOpen}
                      ariaLabel="Audio and subtitles" onClick={() => openAudioSubs(audioBtnRef)} />
                  </span>
                  {!live && episodes.length > 1 && (
                    <span ref={epBtnRef} style={{ display: 'inline-flex' }}
                      onMouseEnter={() => hoverOpen(openEpisodes)} onMouseLeave={hoverLeaveBtn}>
                      <CtrlBtn icon={<PlaylistPlayIcon />} tip="Episodes" active={episodesOpen} ariaLabel="Episode list" onClick={openEpisodes} />
                    </span>
                  )}
                  {!live && nextEpisode && (
                    <NextEpisodeButton nextEpisode={nextEpisode} onClick={goNext}
                      open={nextOpen} shift={nextShift} btnRef={nextBtnRef}
                      onEnter={() => hoverOpen(openNext)} onLeave={hoverLeaveBtn}
                      cardEnter={cancelMenuClose} cardLeave={scheduleMenuClose} />
                  )}
                  {!live && hasQuality && (
                    <span ref={qualityBtnRef} style={{ display: 'inline-flex' }}
                      onMouseEnter={() => hoverOpen(() => openQuality(qualityBtnRef))} onMouseLeave={hoverLeaveBtn}>
                      <CtrlBtn icon={<HighQualityIcon />} label={curQualityLabel} tip="Quality" active={qualityOpen}
                        ariaLabel="Video quality" onClick={() => openQuality(qualityBtnRef)} />
                    </span>
                  )}
                  <span ref={infoBtnRef} style={{ display: 'inline-flex' }}
                    onMouseEnter={() => hoverOpen(() => openInfo(infoBtnRef))} onMouseLeave={hoverLeaveBtn}>
                    <CtrlBtn icon={<InfoOutlinedIcon />} tip="Media info" active={infoOpen}
                      ariaLabel="Media info" onClick={() => openInfo(infoBtnRef)} />
                  </span>
                  <CtrlBtn icon={isFullscreen ? <FullscreenExitIcon /> : <FullscreenIcon />}
                    tip={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'} ariaLabel="Toggle fullscreen" onClick={toggleFullscreen} />
                </div>
              </div>
            ) : (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap',
                marginTop: 6, rowGap: 10, columnGap: 'clamp(14px, 6vw, 40px)' }}>
                {!isNative && (
                  <VolumeControl volume={volume} hasHover={hasHover} label="Volume"
                    onToggleMute={toggleMute} onSetVol={setVol} />
                )}
                {live && <LiveBadge buffering={buffering} scale={uiScale} />}
                {live && (
                  <span ref={chBtnRef} style={{ display: 'inline-flex' }}>
                    <CtrlBtn icon={<LiveTvIcon />} label="Channels" active={channelsOpen}
                      ariaLabel="Channel list" onClick={openChannels} />
                  </span>
                )}
                {!live && (
                <span ref={speedBtnRef} style={{ display: 'inline-flex' }}>
                  <CtrlBtn icon={<SpeedIcon />} label={`${SPEEDS[rateIdx]}×`} active={rateIdx !== SPEED_NORMAL_IDX}
                    ariaLabel="Playback speed" onClick={openSpeed} />
                </span>
                )}
                <span ref={audioBtnRef} style={{ display: 'inline-flex' }}>
                  <CtrlBtn icon={<AudiotrackIcon />} label={`Audio / CC ${audioTracks.length + textTracks.length}`} active={audioSubsOpen}
                    ariaLabel="Audio and subtitles" onClick={() => openAudioSubs(audioBtnRef)} />
                </span>
                {!live && episodes.length > 1 && (
                  <span ref={epBtnRef} style={{ display: 'inline-flex' }}>
                    <CtrlBtn icon={<PlaylistPlayIcon />} label="Episodes" active={episodesOpen} ariaLabel="Episode list" onClick={openEpisodes} />
                  </span>
                )}
                {!live && nextEpisode && (
                  <CtrlBtn icon={<SkipNextIcon />} label="Next" ariaLabel="Next episode" onClick={goNext} />
                )}
                {!live && hasQuality && (
                  <span ref={qualityBtnRef} style={{ display: 'inline-flex' }}>
                    <CtrlBtn icon={<HighQualityIcon />} label={curQualityLabel} active={qualityOpen}
                      ariaLabel="Video quality" onClick={() => openQuality(qualityBtnRef)} />
                  </span>
                )}
                <span ref={infoBtnRef} style={{ display: 'inline-flex' }}>
                  <CtrlBtn icon={<InfoOutlinedIcon />} label="Info" active={infoOpen}
                    ariaLabel="Media info" onClick={() => openInfo(infoBtnRef)} />
                </span>
                {!isNative && (
                  <CtrlBtn icon={isFullscreen ? <FullscreenExitIcon /> : <FullscreenIcon />}
                    label={isFullscreen ? 'Exit' : 'Fullscreen'} ariaLabel="Toggle fullscreen" onClick={toggleFullscreen} />
                )}
              </div>
            )}
          </motion.div>
        </>
      )}

      {/* Locked: just an unlock affordance */}
      {locked && controls && (
        <div style={{ position: 'absolute', top: 14, left: 14 }}>
          <IconBtn onClick={toggleLock} ariaLabel="Unlock controls"><LockIcon /></IconBtn>
        </div>
      )}

      {/* Next-episode card — autoplay countdown at the very end, or a manual
          "Up next" prompt during the last 60s (credits) of the episode. */}
      {((countdown != null && nextEpisode) || showUpNext) && (
        <div style={{
          position: 'absolute', bottom: 110, right: 20, zIndex: 25, width: 360, maxWidth: '82%',
          background: 'linear-gradient(145deg, rgba(18,20,23,0.97), rgba(6,8,10,0.96))',
          borderRadius: 18, padding: 18, border: '1px solid rgba(255,255,255,0.11)',
          boxShadow: '0 18px 60px rgba(0,0,0,0.52)', backdropFilter: 'blur(18px)',
          WebkitBackdropFilter: 'blur(18px)',
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
            <div>
              <div style={{ fontSize: 10, color: TEAL, fontWeight: 800, letterSpacing: '.12em' }}>UP NEXT</div>
              <div style={{ fontSize: 12, color: '#aab0b7', marginTop: 3 }}>
                {countdown != null ? `Starting in ${countdown}s` : 'Your next episode is ready'}
              </div>
            </div>
            <button onClick={countdown != null ? cancelAutoplay : () => setUpNextDismissed(true)}
              aria-label="Dismiss next episode"
              style={{ width: 34, height: 34, borderRadius: '50%', border: '1px solid rgba(255,255,255,0.08)',
                background: 'rgba(255,255,255,0.06)', color: '#cfd3d7', cursor: 'pointer', display: 'grid', placeItems: 'center' }}>
              <CloseIcon sx={{ fontSize: 17 }} />
            </button>
          </div>
          <div style={{ fontWeight: 700, fontSize: 16, margin: '14px 0 12px', lineHeight: 1.35,
            overflow: 'hidden', textOverflow: 'ellipsis', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>
            {epTitle(nextEpisode)}
          </div>
          {countdown != null && (
            <div style={{ height: 3, borderRadius: 99, background: 'rgba(255,255,255,0.13)', overflow: 'hidden', marginBottom: 14 }}>
              <div style={{ height: '100%', width: `${Math.max(0, Math.min(100, countdown * 10))}%`,
                background: TEAL, borderRadius: 99, transition: 'width 0.35s linear' }} />
            </div>
          )}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button onClick={goNext}
              style={{ padding: '10px 16px', background: TEAL, color: '#06211c', border: 'none', borderRadius: 11,
                fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
              <SkipNextIcon sx={{ fontSize: 18 }} /> {countdown != null ? 'Play now' : 'Play next'}
            </button>
          </div>
        </div>
      )}

      {/* All rendered ALWAYS (open toggles) so AnimatePresence can animate the close.
          Desktop: hover-anchored popover, no backdrop. Touch: bottom-sheet modal. */}

      {/* Episodes — Netflix-style rows (still + title + runtime + 2-line synopsis). */}
      <Sheet open={episodesOpen} hasHover={hasHover} pos={epPos} title="Episodes" onClose={() => setEpisodesOpen(false)}
        mobileFull desktopHeader desktopPad="12px 0" desktopMaxH="62vh"
        panelHandlers={{ onMouseEnter: cancelMenuClose, onMouseLeave: scheduleMenuClose }}>
        <EpisodeList seasonsMap={seasonsMap} currentEpisodeId={curEp?.id ?? currentEpisodeId}
          onPick={(ep) => { switchEpisode(ep); setEpisodesOpen(false); }} />
      </Sheet>

      {/* Speed — Netflix-style slider. */}
      <Sheet open={speedOpen} hasHover={hasHover} pos={speedPos} title="Playback speed" onClose={() => setSpeedOpen(false)}
        desktopHeader desktopPad={0} panelHandlers={{ onMouseEnter: cancelMenuClose, onMouseLeave: scheduleMenuClose }}>
        <SpeedSlider rateIdx={rateIdx} showLabel={!hasHover} onPick={chooseSpeed} />
      </Sheet>

      {/* Audio & Subtitles — two columns. */}
      <Sheet open={audioSubsOpen} hasHover={hasHover} pos={audioSubsPos} title="Audio & Subtitles" onClose={() => setAudioSubsOpen(false)}
        desktopPad="8px 0 12px"
        desktopHeader
        panelHandlers={{ onMouseEnter: cancelMenuClose, onMouseLeave: scheduleMenuClose }}>
        <AudioSubsColumns audioTracks={audioTracks} textTracks={textTracks}
          curAudio={curAudio} curText={curText}
          onAudio={chooseAudio} onSub={chooseSub} />
      </Sheet>

      {/* Quality — resolution picker (decoder removed — HW→SW fallback is automatic). */}
      <Sheet open={qualityOpen} hasHover={hasHover} pos={qualityPos} title="Quality" onClose={() => setQualityOpen(false)}
        desktopHeader
        panelHandlers={{ onMouseEnter: cancelMenuClose, onMouseLeave: scheduleMenuClose }}>
        {/* byUser=true latches the lock, so no automatic downgrade can later
            override what the viewer picked here. */}
        <QualityList variants={variants} curQualityId={curQualityId}
          onQuality={(v) => { chooseQuality(v, true); setQualityOpen(false); }} />
      </Sheet>

      {/* Channels — live only. Reuses the Episodes Sheet, so the zapper inherits the
          desktop popover / mobile bottom-sheet behaviour and styling for free. */}
      <Sheet open={channelsOpen} hasHover={hasHover} pos={chPos} title="Channels" onClose={() => setChannelsOpen(false)}
        mobileFull desktopHeader desktopPad="12px 0" desktopMaxH="62vh"
        panelHandlers={{ onMouseEnter: cancelMenuClose, onMouseLeave: scheduleMenuClose }}>
        <ChannelList channels={channels} currentId={currentChannelId} loading={channelsLoading}
          onPick={(ch) => { setChannelsOpen(false); onSelectChannel?.(ch); }} />
      </Sheet>

      {/* Media info — read-only details of the current video/audio/subtitle tracks. */}
      <Sheet open={infoOpen} hasHover={hasHover} pos={infoPos}
        title={live ? 'Channel info' : 'Media info'} desktopHeader onClose={() => setInfoOpen(false)}
        panelHandlers={{ onMouseEnter: cancelMenuClose, onMouseLeave: scheduleMenuClose }}>
        {live ? (
          <LiveInfoContent title={title} info={liveInfo} />
        ) : (
          <MediaInfoContent
            variants={variants} curQualityId={curQualityId} info={activeInfo}
            audioTracks={audioTracks} textTracks={textTracks} curAudio={curAudio} curText={curText} />
        )}
      </Sheet>
      </>)}
    </div>
    </ScaleCtx.Provider>
  );
}

// ── settings-sheet helpers ──────────────────────────────────────────────────
function SheetRow({ label, detail, selected, disabled = false, onClick }) {
  const scale = useContext(ScaleCtx);
  return (
    <button onClick={disabled ? undefined : onClick} disabled={disabled} className="dbw-row"
      style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', gap: 10,
        minHeight: Math.round(44 * scale), opacity: disabled ? 0.52 : 1,
        padding: `${Math.round(10 * scale)}px 16px`, border: 'none',
        cursor: disabled ? 'default' : 'pointer',
        color: selected ? TEAL : '#fff', fontWeight: selected ? 700 : 500, fontSize: Math.round(14 * scale), textAlign: 'left',
        boxShadow: selected ? `inset 3px 0 0 ${TEAL}` : 'none',
        background: selected ? 'rgba(20,184,166,0.06)' : undefined }}>
      <span style={{ minWidth: 0, flex: 1, paddingLeft: selected ? 4 : 0 }}>
        <span style={{
          display: 'block', overflowWrap: 'anywhere', wordBreak: 'break-word',
          whiteSpace: 'normal', lineHeight: 1.35,
        }}>{label}</span>
        {detail && (
          <span style={{ display: 'block', color: '#9aa0a6', fontWeight: 500, fontSize: Math.round(11.5 * scale),
            marginTop: Math.round(4 * scale), whiteSpace: 'normal', lineHeight: 1.5,
            overflowWrap: 'anywhere', wordBreak: 'break-word' }}>{detail}</span>
        )}
      </span>
      {selected && <CheckIcon sx={{ fontSize: Math.round(16 * scale), flexShrink: 0 }} />}
    </button>
  );
}
function SheetEmpty({ children }) {
  return <div style={{ padding: '8px 16px', color: '#777', fontSize: 13 }}>{children}</div>;
}

// Crops the storyboard sprite to the tile matching `timeMs` and returns it as a
// framed thumbnail, or null when there's no sprite for this file. Uses CSS
// background cropping so the whole sprite loads once and every tile is instant.
function storyboardTile(sb, timeMs) {
  if (!sb || !sb.count || !sb.intervalMs || !sb.tileW || !sb.tileH) return null;
  const idx = Math.max(0, Math.min(sb.count - 1, Math.floor(timeMs / sb.intervalMs)));
  const col = idx % sb.cols;
  const row = Math.floor(idx / sb.cols);
  return (
    <div style={{
      width: sb.tileW, height: sb.tileH, borderRadius: 6, overflow: 'hidden',
      border: '1px solid rgba(255,255,255,0.25)', boxShadow: '0 2px 10px rgba(0,0,0,0.6)',
      backgroundImage: `url(${sb.url})`,
      backgroundRepeat: 'no-repeat',
      backgroundSize: `${sb.cols * sb.tileW}px ${sb.rows * sb.tileH}px`,
      backgroundPosition: `-${col * sb.tileW}px -${row * sb.tileH}px`,
    }} />
  );
}

// Hover/scrub preview bubble above the progress bar: an optional thumbnail frame
// (Part B — storyboard) stacked over the timestamp. Centered on leftPx; the
// caller has already clamped leftPx so it never overflows the player edges.
function ScrubPreview({ leftPx, time, duration, fmt, thumb }) {
  return (
    <div style={{ position: 'absolute', bottom: '100%', left: leftPx, transform: 'translateX(-50%)',
      marginBottom: 12, pointerEvents: 'none', zIndex: 20,
      display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
      {thumb || (
        <span style={{
          width: 136, height: 58, borderRadius: 7, border: '1px solid rgba(255,255,255,0.16)',
          background: 'linear-gradient(145deg, rgba(31,41,55,0.96), rgba(3,7,18,0.98))',
          display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
          gap: 3, color: '#f8fafc', boxShadow: '0 8px 24px rgba(0,0,0,0.48)',
        }}>
          <span style={{ fontSize: 10, color: '#9ca3af', fontWeight: 700, letterSpacing: '.08em' }}>SEEK TO</span>
          <span style={{ fontSize: 16, fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{fmt(time)}</span>
        </span>
      )}
      <span style={{ background: 'rgba(0,0,0,0.88)', padding: '4px 9px', borderRadius: 6, fontSize: 12,
        fontWeight: 700, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap',
        boxShadow: '0 2px 8px rgba(0,0,0,0.5)' }}>
        {fmt(time)} / {fmt(duration)}
        {duration > time && <span style={{ color: '#94a3b8', marginLeft: 6 }}>-{fmt(duration - time)}</span>}
      </span>
    </div>
  );
}
function SheetSection({ children }) {
  return (
    <div style={{ padding: '12px 16px 4px', color: '#bbb', fontSize: 11, fontWeight: 700,
      textTransform: 'uppercase', letterSpacing: 0.5 }}>{children}</div>
  );
}

// ── tiny style helpers ────────────────────────────────────────────────────────
const row = (position, extra) => ({ position, display: 'flex', alignItems: 'center', ...extra });

/**
 * The live indicator, sized to sit in the control row next to the buttons.
 *
 * <p>Inline rather than on its own line: a live stream has no seek bar, and giving the
 * badge that whole strip left a tall empty band above the controls. Where a recording
 * shows elapsed time, a live channel shows this.
 */
function LiveBadge({ buffering, scale }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, margin: '0 10px 0 6px' }}>
      <span style={{
        display: 'inline-flex', alignItems: 'center', gap: 6,
        padding: `${Math.round(3 * scale)}px ${Math.round(9 * scale)}px`, borderRadius: 999,
        background: 'rgba(239,68,68,0.16)', border: '1px solid rgba(239,68,68,0.55)',
        fontSize: Math.round(10.5 * scale), fontWeight: 800, letterSpacing: 0.9, lineHeight: 1.6,
      }}>
        <span className="dbw-live-dot"
          style={{ width: Math.round(6 * scale), height: Math.round(6 * scale), borderRadius: '50%', background: '#ef4444' }} />
        LIVE
      </span>
      {buffering && (
        <span style={{ fontSize: Math.round(11.5 * scale), color: '#bbb', whiteSpace: 'nowrap' }}>Connecting…</span>
      )}
    </span>
  );
}

// Round icon button (top bar + big center transport), with hover/tap motion.
function IconBtn({ children, onClick, big, ariaLabel, focusRef }) {
  const reduce = useReducedMotion();
  const scale = useContext(ScaleCtx);
  const dim = Math.round((big ? 64 : 44) * scale);
  // Scale MUI icon children by uiScale (adding an ignored sx to a non-icon child is harmless).
  const scaled = React.Children.map(children, (ch) =>
    React.isValidElement(ch)
      ? React.cloneElement(ch, { sx: { ...(ch.props.sx || {}), fontSize: Math.round((ch.props.sx?.fontSize || 24) * scale) } })
      : ch);
  return (
    <motion.button type="button" aria-label={ariaLabel} ref={focusRef}
      onClick={(e) => { e.stopPropagation(); onClick?.(); }}
      whileHover={reduce ? undefined : { scale: 1.1 }}
      whileTap={reduce ? undefined : { scale: 0.88 }}
      transition={{ duration: 0.15, ease: 'easeOut' }}
      style={{
        pointerEvents: 'auto', display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        background: big ? 'rgba(0,0,0,0.4)' : 'transparent',
        border: 'none', color: '#fff', cursor: 'pointer', borderRadius: '50%',
        width: dim, height: dim, padding: 0,
      }}>
      {scaled}
    </motion.button>
  );
}

// Volume: a mute-toggle icon with a horizontal slider that expands from width 0.
// Desktop — hover expands, click the icon mutes. Touch — tap the icon expands (drag
// the slider to 0 to mute). Lives in the control row, below the scrubber, so the
// slider can never overlap the progress bar.
function VolumeControl({ volume, hasHover, label, labelLeft, onToggleMute, onSetVol }) {
  const reduce = useReducedMotion();
  const scale = useContext(ScaleCtx);
  const [open, setOpen] = useState(false);
  const muted = volume === 0;
  const w = Math.round(88 * scale);
  const onBtn = (e) => {
    e.stopPropagation();
    if (hasHover) onToggleMute();
    else setOpen((o) => !o);
  };
  const text = label ? <span>{label}</span> : null;
  const icon = <span style={{ display: 'inline-flex', fontSize: Math.round(22 * scale) }}>
    {muted ? <VolumeOffIcon sx={{ fontSize: Math.round(22 * scale) }} /> : <VolumeUpIcon sx={{ fontSize: Math.round(22 * scale) }} />}
  </span>;
  return (
    <div
      style={{ display: 'inline-flex', alignItems: 'center', minWidth: Math.round(44 * scale) }}
      onMouseEnter={hasHover ? () => setOpen(true) : undefined}
      onMouseLeave={hasHover ? () => setOpen(false) : undefined}
    >
      <motion.button type="button" aria-label={muted ? 'Unmute' : 'Mute'}
        onClick={onBtn}
        whileHover={reduce ? undefined : { scale: 1.06 }} whileTap={reduce ? undefined : { scale: 0.92 }}
        transition={{ duration: 0.15, ease: 'easeOut' }}
        style={{
          pointerEvents: 'auto', display: 'inline-flex', alignItems: 'center', gap: label ? Math.round(7 * scale) : 0,
          minHeight: Math.round(44 * scale), padding: `${Math.round(8 * scale)}px ${Math.round((label ? 12 : 10) * scale)}px`,
          borderRadius: 12, border: 'none', cursor: 'pointer', background: 'transparent',
          color: muted ? TEAL : '#fff', fontSize: Math.round(13 * scale), fontWeight: 600, whiteSpace: 'nowrap',
        }}>
        {labelLeft ? <>{text}{icon}</> : <>{icon}{text}</>}
      </motion.button>
      <div style={{
        width: open ? w : 0,
        opacity: open ? 1 : 0,
        overflow: 'hidden',
        transition: 'width 0.18s ease, opacity 0.12s ease',
        display: 'flex', alignItems: 'center', gap: Math.round(6 * scale),
      }}>
        <input className="dbw-range" type="range" min={0} max={1} step={0.02} value={volume} aria-label="Volume"
          onChange={(e) => onSetVol(Number(e.target.value))}
          onClick={(e) => e.stopPropagation()}
          style={{
            width: Math.round(62 * scale),
            background: `linear-gradient(to right, #fff ${volume * 100}%, rgba(255,255,255,0.3) ${volume * 100}%)`,
          }} />
        <span style={{
          width: Math.round(26 * scale), color: muted ? '#94a3b8' : '#e5e7eb',
          fontSize: Math.round(10.5 * scale), fontWeight: 700, fontVariantNumeric: 'tabular-nums',
        }}>
          {Math.round(volume * 100)}
        </span>
      </div>
    </div>
  );
}

// Labelled control-row button (icon + text beside it), with hover/tap motion +
// an active (teal) state. Min 44px tall for touch.
function CtrlBtn({ icon, label, labelLeft, tip, onClick, active, ariaLabel, focusRef }) {
  const reduce = useReducedMotion();
  const scale = useContext(ScaleCtx);
  const scaledIcon = React.isValidElement(icon)
    ? React.cloneElement(icon, { sx: { ...(icon.props.sx || {}), fontSize: Math.round((icon.props.sx?.fontSize || 22) * scale) } })
    : icon;
  const text = label ? <span>{label}</span> : null;
  return (
    <motion.button type="button" aria-label={ariaLabel || label || tip} ref={focusRef}
      className={tip ? 'dbw-tip' : undefined} data-tip={tip || undefined}
      onClick={(e) => { e.stopPropagation(); onClick?.(); }}
      whileHover={reduce ? undefined : { scale: 1.06, backgroundColor: active ? 'rgba(20,184,166,0.26)' : 'rgba(255,255,255,0.14)' }}
      whileTap={reduce ? undefined : { scale: 0.92 }}
      transition={{ duration: 0.15, ease: 'easeOut' }}
      style={{
        position: 'relative',
        pointerEvents: 'auto', display: 'inline-flex', alignItems: 'center', gap: label ? Math.round(7 * scale) : 0,
        minHeight: Math.round(44 * scale), padding: `${Math.round(8 * scale)}px ${Math.round((label ? 12 : 10) * scale)}px`,
        borderRadius: 12, border: 'none', cursor: 'pointer',
        background: active ? 'rgba(20,184,166,0.18)' : 'transparent',
        color: active ? TEAL : '#fff', fontSize: Math.round(13 * scale), fontWeight: 600, whiteSpace: 'nowrap',
      }}>
      {labelLeft ? <>{text}{scaledIcon}</> : <>{scaledIcon}{text}</>}
    </motion.button>
  );
}

// The "Next" control-row button plus a hover preview of the upcoming episode (still
// thumbnail + "S#:E# · title" + short synopsis). Controlled by the parent's menu-switch
// system (open/shift/handlers) so it opens/closes like every other menu — close-old-then-
// open-new. Pointer-only; touch users get the on-screen "Up next" card + the episode drawer.
function NextEpisodeButton({ nextEpisode: ep, onClick, open, shift, btnRef, onEnter, onLeave, cardEnter, cardLeave }) {
  const scale = useContext(ScaleCtx);
  const reduce = useReducedMotion();
  const cardW = Math.min(Math.round(320 * scale),
    typeof window !== 'undefined' ? Math.round(window.innerWidth * 0.8) : 320);
  const { mounted, shown } = useMountTransition(open, 180);
  const anim = reduce ? { opacity: shown ? 1 : 0 }
    : { opacity: shown ? 1 : 0, transform: shown ? 'translateY(0) scale(1)' : 'translateY(8px) scale(0.97)' };
  return (
    <div ref={btnRef} style={{ position: 'relative', display: 'inline-flex' }}
      onMouseEnter={onEnter} onMouseLeave={onLeave}>
      <CtrlBtn icon={<SkipNextIcon />} ariaLabel="Next episode" active={open} onClick={onClick} />
      {mounted && ep && (
        <div role="button" tabIndex={0} aria-label="Play next episode"
          onMouseEnter={cardEnter} onMouseLeave={cardLeave}
          onClick={(e) => { e.stopPropagation(); onClick?.(); }}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick?.(); } }}
          style={{
            position: 'absolute', bottom: `calc(100% + ${Math.round(8 * scale)}px)`, left: '50%',
            marginLeft: Math.round(-cardW / 2 + (shift || 0)), transformOrigin: 'bottom center', zIndex: 40,
            width: cardW, maxWidth: '80vw', overflow: 'hidden', cursor: 'pointer',
            transition: reduce ? 'opacity 0.12s ease' : 'opacity 0.16s ease, transform 0.16s ease', ...anim, ...PANEL_LOOK,
          }}>
          {ep.stillPath && (
            <img src={tmdbImg(ep.stillPath, 'w300')} alt="" loading="lazy"
              style={{ width: '100%', aspectRatio: '16 / 9', objectFit: 'cover', display: 'block' }} />
          )}
          <div style={{ padding: Math.round(12 * scale) }}>
            <div style={{ fontSize: Math.round(11 * scale), color: TEAL, fontWeight: 800, letterSpacing: 0.6, marginBottom: Math.round(5 * scale) }}>UP NEXT</div>
            <div style={{
              fontWeight: 700, fontSize: Math.round(15 * scale), lineHeight: 1.3, marginBottom: ep.overview ? Math.round(6 * scale) : 0,
              overflow: 'hidden', textOverflow: 'ellipsis', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical',
            }}>
              {epTitle(ep)}{ep.runtime ? ` · ${ep.runtime}m` : ''}
            </div>
            {ep.overview && (
              <div style={{
                fontSize: Math.round(12.5 * scale), color: '#9aa0a6', lineHeight: 1.4,
                display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden',
              }}>
                {ep.overview}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// Self-managed enter/exit: keeps the element mounted for `duration` after `open` flips
// false so a CSS transition can play, then unmounts. Reliable (plain setTimeout) — unlike
// AnimatePresence, which was leaving exited popovers stuck in the DOM here. Returns
// { mounted } (render the node) and { shown } (drive the CSS transition target).
function useMountTransition(open, duration) {
  const [mounted, setMounted] = useState(open);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    let raf1, raf2, t;
    if (open) {
      setMounted(true);
      // two rAFs so the browser paints the initial (hidden) state before we flip to shown
      raf1 = requestAnimationFrame(() => { raf2 = requestAnimationFrame(() => setShown(true)); });
    } else {
      setShown(false);
      t = setTimeout(() => setMounted(false), duration);
    }
    return () => { cancelAnimationFrame(raf1); cancelAnimationFrame(raf2); clearTimeout(t); };
  }, [open, duration]);
  return { mounted, shown };
}

// ── responsive menu container ────────────────────────────────────────────────
// One wrapper for all control-bar menus (Speed / Audio & Subtitles / Quality / Info /
// Episodes). Desktop (hover + fine pointer): an anchored popover with a fade/slide
// open+close animation and NO full-screen backdrop, so the control bar stays live under
// it (cursor + button hover keep working) and hover-out drives the close. Touch (mobile /
// native): a Netflix-style bottom sheet that slides up — grab handle, title + close,
// hidden scrollbar, content-height ("half") or near-full-height (`mobileFull`), with a
// dim backdrop. Enter/exit are CSS transitions gated by useMountTransition (guaranteed unmount).
function Sheet({
  open, hasHover, pos, title, onClose,
  mobileFull = false, desktopHeader = false,
  desktopPad = '8px 0', desktopMaxH = '60vh',
  panelHandlers = {}, children,
}) {
  const scale = useContext(ScaleCtx);
  const reduce = useReducedMotion();
  const { mounted, shown } = useMountTransition(open, hasHover ? 180 : 300);

  if (hasHover) {
    if (!mounted || !pos) return null;
    const anim = reduce ? { opacity: shown ? 1 : 0 }
      : {
          opacity: shown ? 1 : 0,
          transform: shown
            ? 'translateY(0) scale(1)'
            : 'translateY(8px) scale(0.97)',
        };
    return (
      <div className="dbw-scroll" {...panelHandlers} onClick={(e) => e.stopPropagation()}
        style={{ position: 'absolute',
          left: pos.left, width: pos.width,
          ...(pos.top != null ? { top: pos.top } : { bottom: pos.bottom }),
          transformOrigin: pos.top != null ? 'top center' : 'bottom center',
          transition: reduce ? 'opacity 0.12s ease' : 'opacity 0.16s ease, transform 0.16s ease', ...anim,
          maxWidth: 'min(92vw, 760px)', maxHeight: desktopMaxH, overflowX: 'hidden',
          overflowY: 'auto', padding: desktopPad, zIndex: 31, ...PANEL_LOOK }}>
        {desktopHeader && title && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            padding: `0 ${Math.round(18 * scale)}px 12px` }}>
            <span style={{ fontWeight: 700, fontSize: Math.round(17 * scale) }}>{title}</span>
            <IconBtn onClick={onClose} ariaLabel="Close"><CloseIcon /></IconBtn>
          </div>
        )}
        {children}
      </div>
    );
  }

  // Touch: bottom sheet. Swallow player gestures so tapping inside/behind never toggles
  // play/controls; the dim backdrop closes it.
  if (!mounted) return null;
  const swallow = (e) => e.stopPropagation();
  return (
    <div className="dbw-sheet-bg" onClick={onClose}
      onTouchStart={swallow} onTouchMove={swallow} onTouchEnd={swallow}
      style={{ position: 'absolute', inset: 0, zIndex: 31, display: 'flex', alignItems: 'flex-end',
        background: 'rgba(0,0,0,0.55)', opacity: shown ? 1 : 0, transition: 'opacity 0.2s ease' }}>
      <div className="dbw-sheet" onClick={(e) => e.stopPropagation()}
        style={{ width: '100%', display: 'flex', flexDirection: 'column',
          ...(mobileFull ? { height: '92vh' } : { maxHeight: '78vh' }),
          // Frosted glass: slightly translucent over a blurred view of the dimmed video behind.
          background: 'rgba(20,20,22,0.82)', backdropFilter: 'blur(22px)', WebkitBackdropFilter: 'blur(22px)',
          borderTopLeftRadius: 20, borderTopRightRadius: 20, borderTop: '1px solid rgba(255,255,255,0.14)',
          boxShadow: '0 -16px 50px rgba(0,0,0,0.7)', paddingBottom: 'env(safe-area-inset-bottom, 0px)',
          transform: shown ? 'translateY(0)' : 'translateY(100%)',
          transition: reduce ? 'none' : 'transform 0.28s cubic-bezier(0.2,0.8,0.2,1)' }}>
        {/* grab handle */}
        <div style={{ display: 'grid', placeItems: 'center', paddingTop: 10, flexShrink: 0 }}>
          <div style={{ width: 40, height: 4, borderRadius: 999, background: 'rgba(255,255,255,0.28)' }} />
        </div>
        {/* header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: '8px 6px 8px 20px', flexShrink: 0 }}>
          <span style={{ fontWeight: 800, fontSize: 18 }}>{title}</span>
          <IconBtn onClick={onClose} ariaLabel="Close"><CloseIcon /></IconBtn>
        </div>
        <div style={{ height: 1, background: 'rgba(255,255,255,0.08)', flexShrink: 0 }} />
        {/* body — full-width sheet, but readable content is capped + centered */}
        <div className="dbw-noscroll" style={{ overflowY: 'auto', overflowX: 'hidden', flex: 1,
          padding: '6px 0 14px', WebkitOverflowScrolling: 'touch' }}>
          <div style={{ maxWidth: 720, margin: '0 auto', width: '100%' }}>{children}</div>
        </div>
      </div>
    </div>
  );
}

// ── shared menu bodies (rendered by both the desktop popover and the mobile sheet) ──
// Netflix-style playback-speed slider: a plain track with a tick per speed, the active one
// a filled/haloed knob, labels below. Clicking anywhere in a tick column (dot OR label)
// selects that speed. No progress fill — the highlighted knob marks the current speed.
function SpeedSlider({ rateIdx, onPick, showLabel }) {
  const scale = useContext(ScaleCtx);
  return (
    <div style={{ padding: `${Math.round(showLabel ? 12 : 8 * scale)}px ${Math.round(16 * scale)}px ${Math.round(8 * scale)}px` }}>
      {showLabel && (
        <div style={{ fontSize: Math.round(15 * scale), fontWeight: 700, marginBottom: Math.round(14 * scale) }}>Playback Speed</div>
      )}
      <div style={{
        display: 'flex', gap: 2, padding: 4, borderRadius: 14,
        background: 'rgba(255,255,255,0.055)', border: '1px solid rgba(255,255,255,0.07)',
      }}>
        {SPEEDS.map((s, i) => {
          const cur = i === rateIdx;
          return (
            <button key={s} onClick={() => onPick(i)} aria-label={`${s}x`}
              className="dbw-speedtick"
              style={{
                flex: 1, minWidth: 0, border: 'none', borderRadius: 10, cursor: 'pointer',
                padding: `${Math.round(9 * scale)}px ${Math.round(4 * scale)}px`,
                background: cur ? 'rgba(20,184,166,0.16)' : 'transparent',
                color: cur ? TEAL : '#c4c7cc', fontSize: Math.round(13 * scale),
                fontWeight: cur ? 800 : 600, transition: 'background 0.15s ease, color 0.15s ease',
                boxShadow: cur ? `inset 0 -2px 0 ${TEAL}` : 'none',
              }}>
              {s === 1 ? '1×' : `${s}×`}
            </button>
          );
        })}
      </div>
      <div style={{ marginTop: 8, color: '#777e87', fontSize: Math.round(11.5 * scale) }}>1× is normal playback speed</div>
    </div>
  );
}

function AudioSubsColumns({ audioTracks, textTracks, curAudio, curText, onAudio, onSub }) {
  const isNarrow = typeof window !== 'undefined' && window.innerWidth < 680;
  return (
    <div style={{
      display: 'grid',
      gridTemplateColumns: isNarrow ? '1fr' : 'minmax(0, 1fr) 1px minmax(0, 1fr)',
      alignItems: 'stretch',
      minWidth: 0,
      overflow: 'hidden',
    }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <SheetSection>Audio</SheetSection>
        {audioTracks.length
          ? audioTracks.map(t => (
              <SheetRow
                key={t.id}
                selected={t.id === curAudio}
                disabled={t.unavailableOnWeb}
                label={audioLabel(t)}
                detail={t.unavailableOnWeb ? 'Embedded track · browser selects default automatically' : undefined}
                onClick={() => onAudio(t)}
              />
            ))
          : <SheetEmpty>No alternate audio</SheetEmpty>}
      </div>
      <div style={{ width: 1, background: 'rgba(255,255,255,0.12)', display: isNarrow ? 'none' : 'block' }} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <SheetSection>Subtitles</SheetSection>
        <SheetRow selected={curText < 0} label="Off" onClick={() => onSub(null)} />
        {textTracks.length === 0 && <SheetEmpty>No embedded subtitles found</SheetEmpty>}
        {textTracks.map(t => (
          <SheetRow
            key={t.id}
            selected={t.id === curText}
            disabled={t.unavailableOnWeb}
            label={subtitleLabel(t)}
            detail={t.unavailableOnWeb ? 'Embedded track · unavailable in this browser' : undefined}
            onClick={() => onSub(t)}
          />
        ))}
      </div>
    </div>
  );
}

// Resolution picker rows. Only opened when there's more than one variant, so the sheet
// header ("Quality") is enough context — no extra section label needed.
function QualityList({ variants, curQualityId, onQuality }) {
  return (
    <>
      {variants.map(v => (
        <SheetRow key={v.mediaFileId ?? v.url} selected={v.mediaFileId === curQualityId}
          label={qualityLabel(v)} detail={variantDetail(v)} onClick={() => onQuality(v)} />
      ))}
    </>
  );
}

// The record page's tech badges (4K / HDR10 / ATMOS / H.265) in the player's own flat
// style — the resolution chip solid, the rest tinted outlines. Colours come from the
// same QUALITY/HDR/CODEC metadata the record page uses, so the two agree on sight.
function SpecBadges({ badges, scale }) {
  if (!badges?.length) return null;
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: Math.round(6 * scale), marginTop: Math.round(12 * scale) }}>
      {badges.map(b => (
        <span key={b.label} style={{
          padding: `${Math.round(2 * scale)}px ${Math.round(8 * scale)}px`, borderRadius: 4,
          fontSize: Math.round(11 * scale), fontWeight: 800, letterSpacing: 0.3, whiteSpace: 'nowrap',
          background: b.filled ? b.color : `${b.color}2e`,
          color:      b.filled ? '#fff' : b.color,
          border:     `1px solid ${b.filled ? b.color : `${b.color}66`}`,
        }}>{b.label}</span>
      ))}
    </div>
  );
}

// One key/value line in the Media-info panel.
function InfoKV({ k, v }) {
  const scale = useContext(ScaleCtx);
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 14, alignItems: 'baseline',
      padding: `${Math.round(3 * scale)}px ${Math.round(14 * scale)}px`, fontSize: Math.round(13 * scale) }}>
      <span style={{ color: '#9aa0a6', flexShrink: 0 }}>{k}</span>
      <span style={{ color: '#e6e8ea', textAlign: 'right', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{v}</span>
    </div>
  );
}
// Section heading (teal, uppercase) + optional count.
function InfoSectionTitle({ label, count }) {
  const scale = useContext(ScaleCtx);
  return (
    <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, padding: `${Math.round(4 * scale)}px ${Math.round(16 * scale)}px ${Math.round(2 * scale)}px`,
      fontSize: Math.round(11.5 * scale), fontWeight: 800, letterSpacing: 1, textTransform: 'uppercase', color: '#7fd4ca' }}>
      <span>{label}</span>
      {count != null && <span style={{ color: '#6b7075', fontWeight: 600, letterSpacing: 0 }}>{count}</span>}
    </div>
  );
}
// Thin rule between sections.
function InfoDivider() {
  const scale = useContext(ScaleCtx);
  return <div style={{ height: 1, background: 'rgba(255,255,255,0.08)', margin: `${Math.round(8 * scale)}px ${Math.round(16 * scale)}px` }} />;
}
// A rounded card grouping one track's details; teal-tinted + "PLAYING" badge when active.
function InfoCard({ name, playing, rows, badge }) {
  const scale = useContext(ScaleCtx);
  return (
    <div style={{ margin: `${Math.round(6 * scale)}px ${Math.round(14 * scale)}px`, borderRadius: 10, overflow: 'hidden',
      background: playing ? 'rgba(13,148,136,0.12)' : 'rgba(255,255,255,0.04)',
      border: `1px solid ${playing ? 'rgba(13,148,136,0.42)' : 'rgba(255,255,255,0.08)'}` }}>
      {name != null && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8,
          padding: `${Math.round(8 * scale)}px ${Math.round(14 * scale)}px`,
          borderBottom: '1px solid rgba(255,255,255,0.07)' }}>
          <span style={{ fontWeight: 700, fontSize: Math.round(14 * scale), color: playing ? TEAL : '#fff',
            minWidth: 0, overflowWrap: 'anywhere', lineHeight: 1.35 }}>{name}</span>
          {playing && (
            <span style={{ flexShrink: 0, fontSize: Math.round(9.5 * scale), fontWeight: 800, letterSpacing: 0.6, color: TEAL,
              border: `1px solid ${TEAL}`, borderRadius: 999, padding: `${Math.round(2 * scale)}px ${Math.round(7 * scale)}px` }}>PLAYING</span>
          )}
          {!playing && badge && (
            <span style={{ flexShrink: 0, fontSize: Math.round(9.5 * scale), fontWeight: 700, color: PLAYER_MUTED,
              border: '1px solid rgba(255,255,255,0.14)', borderRadius: 999,
              padding: `${Math.round(3 * scale)}px ${Math.round(7 * scale)}px` }}>{badge}</span>
          )}
        </div>
      )}
      <div style={{ padding: `${Math.round(5 * scale)}px 0` }}>
        {rows.map(([k, v]) => <InfoKV key={k} k={k} v={v} />)}
      </div>
    </div>
  );
}

function SourceOverviewCards({ info }) {
  const scale = useContext(ScaleCtx);
  const overview = sourceOverview(info);
  const hasSources = overview.videoSource
    || overview.audioSources.some(source => source.source)
    || overview.presentationTags.length
    || overview.detectedSources.length;
  if (!hasSources) return null;

  const badge = (label, key, accent = false) => (
    <span key={key} style={{
      borderRadius: 999,
      border: `1px solid ${accent ? 'rgba(13,148,136,0.55)' : 'rgba(255,255,255,0.14)'}`,
      background: accent ? 'rgba(13,148,136,0.14)' : 'rgba(255,255,255,0.055)',
      color: accent ? TEAL : PLAYER_TEXT,
      fontSize: Math.round(10 * scale),
      fontWeight: 700,
      padding: `${Math.round(3 * scale)}px ${Math.round(8 * scale)}px`,
    }}>{label}</span>
  );

  return (
    <>
      <InfoSectionTitle label="Sources" />
      <div style={{ margin: `${Math.round(6 * scale)}px ${Math.round(14 * scale)}px`,
        display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(12ch, 1fr))', gap: Math.round(8 * scale) }}>
        <div style={{ border: '1px solid rgba(255,255,255,0.1)', background: 'rgba(255,255,255,0.04)',
          borderRadius: 12, padding: Math.round(12 * scale), minWidth: 0 }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', color: PLAYER_MUTED,
            fontSize: Math.round(11 * scale), textTransform: 'uppercase', letterSpacing: 0.6 }}>
            <HighQualityIcon style={{ fontSize: Math.round(16 * scale) }} />
            Video
          </div>
          <div style={{ marginTop: Math.round(7 * scale), color: overview.videoSource ? PLAYER_TEXT : PLAYER_WARNING,
            fontWeight: 750, fontSize: Math.round(15 * scale), overflowWrap: 'anywhere' }}>
            {overview.videoSource || (overview.ambiguous ? 'Needs review' : 'Not identified')}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: Math.round(8 * scale) }}>
            {overview.presentationTags.map(tag => badge(tag, tag, true))}
          </div>
        </div>
        {overview.audioSources.map((source) => (
          <div key={source.track} style={{ border: '1px solid rgba(255,255,255,0.1)',
            background: 'rgba(255,255,255,0.04)', borderRadius: 12, padding: Math.round(12 * scale), minWidth: 0 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', color: PLAYER_MUTED,
              fontSize: Math.round(11 * scale), textTransform: 'uppercase', letterSpacing: 0.6 }}>
              <AudiotrackIcon style={{ fontSize: Math.round(16 * scale) }} />
              Audio {source.track}
            </div>
            <div style={{ marginTop: Math.round(7 * scale), color: PLAYER_TEXT, fontWeight: 750,
              fontSize: Math.round(14 * scale), overflowWrap: 'anywhere' }}>
              {source.language}
            </div>
            <div style={{ marginTop: 4, color: source.source ? TEAL : PLAYER_WARNING,
              fontSize: Math.round(12 * scale), fontWeight: 650 }}>
              {source.source || 'Source needs review'}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: Math.round(8 * scale) }}>
              {source.platforms.map(platform => badge(platform, `${source.track}-${platform}`))}
            </div>
          </div>
        ))}
      </div>
      {overview.ambiguous && (
        <div style={{ margin: `${Math.round(6 * scale)}px ${Math.round(16 * scale)}px 0`,
          color: PLAYER_WARNING, fontSize: Math.round(11.5 * scale), lineHeight: 1.45 }}>
          Multiple sources were detected, but the filename does not identify every video/audio role.
        </div>
      )}
      <InfoDivider />
    </>
  );
}

// Read-only details of the current video + all audio/subtitle tracks (the currently
// playing one flagged). Doubles as a diagnostic: shows whether a subtitle is actually
// selected and its format.
function MediaInfoContent({ variants, curQualityId, audioTracks, textTracks, curAudio, curText, info }) {
  const scale = useContext(ScaleCtx);
  const cur = variants.find(v => v.mediaFileId === curQualityId) || variants[0] || null;
  // Full MediaInfo when the resolve carried it; otherwise the variant descriptor is
  // all we know, which is the tier/codec/HDR the quality menu already shows.
  const video = videoSpecs(info);
  const file  = fileSpecs(info);
  const videoRows = video.length ? video : (cur ? [
    ['Resolution', cur.resolution ? `${cur.resolution.replace('x', ' × ')} (${cur.label})` : (cur.label || '—')],
    ...(cur.codec ? [['Codec', cur.codec]] : []),
    ...(cur.depth ? [['Bit depth', `${cur.depth}-bit`]] : []),
    ['Dynamic range', (cur.hdr && cur.hdr.length) ? cur.hdr.join(', ') : 'SDR'],
    ...(mbps(cur.bitRate) ? [['Bitrate', mbps(cur.bitRate)]] : []),
  ] : []);
  return (
    <div style={{ paddingBottom: Math.round(10 * scale) }}>
      <SourceOverviewCards info={info} />
      {videoRows.length > 0 && (
        <>
          <InfoSectionTitle label="Video" />
          <InfoCard rows={videoRows} />
          <InfoDivider />
        </>
      )}

      {file.length > 0 && (
        <>
          <InfoSectionTitle label="File" />
          <InfoCard rows={file} />
          <InfoDivider />
        </>
      )}

      <InfoSectionTitle label="Audio" count={audioTracks.length} />
      {audioTracks.length ? audioTracks.map((t, index) => (
        <InfoCard key={t.id} playing={t.id === curAudio}
          badge={sourceOverview(info).audioSources[index]?.source || 'Review source'}
          name={t.language || t.title || `Audio ${(Number(t.id) || 0) + 1}`}
          rows={[
            ['Format', audioCodecFull(t)],
            ...(chLayoutFull(t) ? [['Channels', chLayoutFull(t)]] : []),
            ['Bitrate', bitrateText(t) || 'Unknown'],
            ['Sample rate', sampleRateLabel(t) || 'Unknown'],
          ]} />
      )) : <SheetEmpty>No audio tracks</SheetEmpty>}

      <InfoDivider />

      <InfoSectionTitle label="Subtitles" count={textTracks.length} />
      {curText < 0 && (
        <div style={{ padding: `${Math.round(2 * scale)}px ${Math.round(16 * scale)}px ${Math.round(4 * scale)}px`,
          color: '#9aa0a6', fontSize: Math.round(12.5 * scale) }}>Currently off</div>
      )}
      {textTracks.length ? textTracks.map(t => (
        <InfoCard key={t.id} playing={t.id === curText}
          name={t.language || t.title || `Subtitle ${(Number(t.id) || 0) + 1}`}
          rows={[
            ['Format', subFormat(t) || t.format || 'Unknown'],
            ['Forced', isForced(t) ? 'Yes' : 'No'],
            ...(t.defaultFlag != null ? [['Default', t.defaultFlag ? 'Yes' : 'No']] : []),
          ]} />
      )) : <SheetEmpty>No subtitles</SheetEmpty>}
    </div>
  );
}

// Netflix-style episode rows: still thumbnail + title + runtime + 2-line synopsis,
// current episode highlighted. Shared by the desktop popover and the mobile sheet.
/**
 * Channel info for a live stream.
 *
 * <p>Answers the question the normal Info panel cannot: which of the channel's mirrors
 * is actually playing. When a channel is unreliable that is the only useful diagnostic,
 * and it is invisible everywhere else in the UI.
 */
function LiveInfoContent({ title, info }) {
  const scale = useContext(ScaleCtx);
  const rows = [
    ['Channel',   title],
    ['Categories', (info?.categories || []).join(', ')],
    ['Country',   info?.countryName],
    ['Languages', (info?.languages || []).join(', ')],
    ['Quality',   info?.quality],
    ['Source',    info?.sourceCount > 1
      ? `${info.sourceIndex + 1} of ${info.sourceCount}`
      : (info?.sourceCount === 1 ? 'Only source' : null)],
    ['Stream',    info?.host],
  ].filter(([, value]) => value);

  if (!rows.length) return <SheetEmpty>No channel details</SheetEmpty>;

  return (
    <div style={{ padding: `${Math.round(4 * scale)}px 0` }}>
      {rows.map(([label, value]) => (
        <div key={label} style={{
          display: 'flex', gap: Math.round(12 * scale),
          padding: `${Math.round(6 * scale)}px ${Math.round(16 * scale)}px`,
        }}>
          <span style={{ width: Math.round(86 * scale), flexShrink: 0, color: '#9aa0a6', fontSize: Math.round(12.5 * scale) }}>
            {label}
          </span>
          <span style={{ minWidth: 0, color: '#fff', fontSize: Math.round(12.5 * scale), wordBreak: 'break-word' }}>
            {value}
          </span>
        </div>
      ))}
    </div>
  );
}

/**
 * The in-player channel zapper (live only).
 *
 * <p>Shows the current channel's own category first, not the whole catalogue. That is
 * both what a viewer actually flicks through — "the other sports channels" — and the
 * only version that stays cheap: a real playlist is thousands of channels, and mounting
 * a row with a logo for each of them over a playing video is what made merely hovering
 * this button stutter. Anything outside the category is one search away.
 *
 * <p>Rows are virtualised, so a 1,000-channel category costs about fifteen of them.
 */
function ChannelList({ channels, currentId, loading, onPick }) {
  const scale = useContext(ScaleCtx);
  const [query, setQuery] = useState('');

  const current = channels.find((c) => c.id === currentId) ?? null;
  const category = current?.group ?? null;

  const q = query.trim().toLowerCase();
  // With a search term, look across everything; without one, stay in the category.
  const rows = q
    ? channels.filter((c) => c.name.toLowerCase().includes(q)
        || (c.group || '').toLowerCase().includes(q))
    : (category ? channels.filter((c) => c.group === category) : channels);

  const rowH = Math.round(58 * scale);
  const listH = Math.min(Math.round(340 * scale), Math.max(rowH, rows.length * rowH));

  // Open on the channel being watched rather than at the top of its category.
  const initialIndex = Math.max(0, rows.findIndex((c) => c.id === currentId));

  if (loading) {
    return (
      <div style={{ display: 'grid', placeItems: 'center', padding: Math.round(28 * scale) }}>
        <CircularProgress size={Math.round(22 * scale)} sx={{ color: TEAL }} />
      </div>
    );
  }

  if (!channels.length) return <SheetEmpty>No other channels</SheetEmpty>;

  return (
    <div>
      <div style={{ padding: `${Math.round(6 * scale)}px ${Math.round(14 * scale)}px` }}>
        <input
          className="dbw-chsearch"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={category && !q ? `Search all channels` : 'Search channels'}
          aria-label="Search channels"
          style={{
            width: '100%', boxSizing: 'border-box',
            padding: `${Math.round(7 * scale)}px ${Math.round(10 * scale)}px`,
            fontSize: Math.round(13 * scale), color: '#fff',
            background: 'rgba(255,255,255,0.06)',
            border: '1px solid rgba(255,255,255,0.14)', borderRadius: 8, outline: 'none',
          }}
        />
      </div>

      <div style={{
        padding: `${Math.round(2 * scale)}px ${Math.round(16 * scale)}px ${Math.round(6 * scale)}px`,
        color: '#9aa', fontSize: Math.round(11.5 * scale), fontWeight: 700,
        textTransform: 'uppercase', letterSpacing: 0.5,
      }}>
        {q ? `${rows.length} result${rows.length === 1 ? '' : 's'}`
           : `${category ?? 'All channels'} · ${rows.length}`}
      </div>

      {rows.length === 0 ? (
        <SheetEmpty>Nothing matches that</SheetEmpty>
      ) : (
        <FixedSizeList
          height={listH}
          itemCount={rows.length}
          itemSize={rowH}
          width="100%"
          initialScrollOffset={initialIndex * rowH}
          className="dbw-scroll"
        >
          {({ index, style }) => {
            const ch = rows[index];
            const isCur = ch.id === currentId;
            return (
              <button
                style={{
                  ...style,
                  display: 'flex', alignItems: 'center', gap: Math.round(11 * scale),
                  width: '100%', padding: `0 ${Math.round(16 * scale)}px`, textAlign: 'left',
                  cursor: 'pointer', border: 'none', background: 'transparent',
                  borderLeft: `3px solid ${isCur ? TEAL : 'transparent'}`,
                }}
                className={`dbw-epfocus dbw-ep${isCur ? ' cur' : ''}`}
                onClick={() => onPick(ch)}
              >
                <div style={{
                  position: 'relative', width: Math.round(42 * scale), height: Math.round(42 * scale),
                  flexShrink: 0, borderRadius: 8, overflow: 'hidden', background: '#1c1c1c',
                  display: 'grid', placeItems: 'center',
                }}>
                  {ch.logoUrl
                    ? <img src={ch.logoUrl} alt="" loading="lazy"
                        style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }} />
                    : <LiveTvIcon sx={{ fontSize: Math.round(18 * scale), color: '#555' }} />}
                  {isCur && (
                    <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', background: 'rgba(0,0,0,0.45)' }}>
                      <PlayArrowIcon sx={{ fontSize: Math.round(20 * scale), color: TEAL }} />
                    </div>
                  )}
                </div>
                <span style={{ minWidth: 0, flex: 1, overflow: 'hidden' }}>
                  <span style={{
                    display: 'block', fontWeight: isCur ? 700 : 500,
                    fontSize: Math.round(13.5 * scale), color: isCur ? TEAL : '#fff',
                    overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                  }}>
                    {ch.name}
                  </span>
                  {/* Only while searching: inside a category it would repeat on every row. */}
                  {q && ch.group && (
                    <span style={{
                      display: 'block', fontSize: Math.round(11 * scale), color: '#8f9296',
                      overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                    }}>
                      {ch.group}
                    </span>
                  )}
                </span>
                {isCur && <CheckIcon sx={{ fontSize: Math.round(15 * scale), flexShrink: 0, color: TEAL }} />}
              </button>
            );
          }}
        </FixedSizeList>
      )}
    </div>
  );
}

function EpisodeList({ seasonsMap, currentEpisodeId, onPick }) {
  const scale = useContext(ScaleCtx);
  const curRef = useRef(null);
  // Open ON the episode you're watching, not at season 1 episode 1. `center` leaves the
  // neighbours either side visible, which is the whole point of opening the list mid-season.
  // The sheet mounts its children when it opens, so this runs at exactly the right moment.
  useEffect(() => {
    curRef.current?.scrollIntoView({ block: 'center', behavior: 'auto' });
  }, []);
  return (
    <>
      {Object.keys(seasonsMap).sort((a, b) => a - b).map(s => (
        <div key={s}>
          <div style={{ padding: `10px ${Math.round(18 * scale)}px 6px`, color: '#9aa', fontSize: Math.round(12 * scale), fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.5 }}>Season {s}</div>
          {seasonsMap[s].map(ep => {
            const isCur = ep.id === currentEpisodeId || ep.fileId === currentEpisodeId;
            return (
              <button key={ep.id} className={`dbw-epfocus dbw-ep${isCur ? ' cur' : ''}`}
                ref={isCur ? curRef : null}
                onClick={() => onPick(ep)}
                style={{ display: 'flex', gap: Math.round(12 * scale), width: '100%',
                  padding: `${Math.round(10 * scale)}px ${Math.round(16 * scale)}px`, textAlign: 'left',
                  cursor: 'pointer', border: 'none', borderLeft: `3px solid ${isCur ? TEAL : 'transparent'}` }}>
                {/* still thumbnail (16:9) */}
                <div style={{ position: 'relative', width: Math.round(132 * scale), flexShrink: 0, aspectRatio: '16 / 9',
                  borderRadius: 8, overflow: 'hidden', background: '#1c1c1c' }}>
                  {ep.stillPath
                    ? <img src={tmdbImg(ep.stillPath, 'w300')} alt="" loading="lazy"
                        style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                    : <div style={{ width: '100%', height: '100%', display: 'grid', placeItems: 'center', color: '#555' }}>
                        <PlaylistPlayIcon /></div>}
                  {isCur && (
                    <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', background: 'rgba(0,0,0,0.4)' }}>
                      <PlayArrowIcon sx={{ fontSize: Math.round(30 * scale), color: TEAL }} /></div>)}
                  {ep.progress > 0 && (
                    <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: Math.round(3 * scale),
                      background: 'rgba(255,255,255,0.28)' }}>
                      <div style={{ width: `${Math.round(ep.progress * 100)}%`, height: '100%', background: TEAL }} />
                    </div>
                  )}
                </div>
                {/* text */}
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
                    <span style={{ fontWeight: 700, fontSize: Math.round(13 * scale), color: isCur ? TEAL : '#fff', flexShrink: 0 }}>{ep.label}</span>
                    {ep.runtime ? <span style={{ fontSize: Math.round(11 * scale), color: '#888', flexShrink: 0 }}>{ep.runtime}m</span> : null}
                  </div>
                  {ep.name && (
                    <div style={{ fontSize: Math.round(13 * scale), color: isCur ? TEAL : '#e0e0e0', marginTop: 1,
                      overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{ep.name}</div>)}
                  {ep.overview && (
                    <div style={{ fontSize: Math.round(11.5 * scale), color: '#8f9296', marginTop: 3, lineHeight: 1.35,
                      display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                      {ep.overview}</div>)}
                </div>
              </button>
            );
          })}
        </div>
      ))}
    </>
  );
}
