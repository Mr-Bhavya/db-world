// ─── Media helper functions shared across all media components ─────────────────
import { QUALITY_ORDER } from './constants';

export function getQuality({ resolution, resolutionLabel, displayWidth, displayHeight, width, height } = {}, fileName) {
  let w, h;

  if (resolutionLabel) return resolutionLabel === '2160p' ? '4K' : resolutionLabel;
  if (displayWidth && displayHeight) {
    w = Number(displayWidth);
    h = Number(displayHeight);
  } else if (resolution) {
    [w, h] = resolution.split(/[x×]/i).map(Number);
  } else if (width && height) {
    w = width;
    h = height;
  }

  if (w && h) {
    if (h >= 4320 || w >= 7680) return '8K';
    if (h >= 2160 || w >= 3840) return '4K';
    if (h >= 1440 || w >= 2560) return '1440p';
    if (h >= 1000 || w >= 1900) return '1080p';
    if (h >= 680  || w >= 1260) return '720p';
    if (h >= 460  || w >= 840)  return '480p';
    if (h > 0) return 'SD';
  }

  // Fallback to filename
  if (fileName) {
    const m = fileName.match(/(\d{3,4}p|4K|8K)/i);
    if (m) {
      const v = m[1].toUpperCase();
      return v === '2160P' ? '4K' : v === '4K' || v === '8K' ? v : m[1].toLowerCase();
    }
  }

  return 'Unknown';
}

export function getCodec(videoFormat) {
  if (!videoFormat) return null;
  const f = videoFormat.toUpperCase();
  if (f.includes('AV1'))  return 'AV1';
  if (f.includes('HEVC') || f.includes('H.265') || f.includes('H265')) return 'H.265';
  if (f.includes('AVC')  || f.includes('H.264') || f.includes('H264')) return 'H.264';
  if (f.includes('VP9'))  return 'VP9';
  return videoFormat.split('(')[0].trim().split(' ')[0];
}

export function getHdrTags(hdrDetails, fileName) {
  const src = `${hdrDetails || ''} ${fileName || ''}`.toUpperCase();
  const tags = [];
  if (src.includes('DOLBY VISION') || src.includes(' DV ') || src.includes('.DV.')) tags.push('DV');
  if (src.includes('HDR10+') || src.includes('HDR10 PLUS') || src.includes('HDR10PLUS')) tags.push('HDR10+');
  else if (src.includes('HDR10')) tags.push('HDR10');
  else if (src.includes('HDR')) tags.push('HDR');
  return tags;
}

const SOURCE_TAG_PATTERNS = [
  ['REMUX', /\b(?:BDREMUX|REMUX)\b/i],
  ['BluRay', /\b(?:BLURAY|BLUERAY|BLU-RAY)\b/i],
  ['BDRip', /\b(?:BDRIP|BLURIP|BLUERIP|BLU-RIP)\b/i],
  ['WEB-DL', /\b(?:WEB[-. ]?DL|WEBDL)\b/i],
  ['WEBRip', /\bWEB[-. ]?RIP\b/i],
  ['DCPRip', /\bDCP[-. ]?RIP\b/i],
  ['NETFLIX', /\b(?:NETFLIX|NF)\b/i],
  ['AMAZON', /\b(?:AMAZON|AMZN|PRIME)\b/i],
  ['DISNEY', /\b(?:DISNEY|DSNP)\b/i],
  ['APPLETV', /\b(?:APPLETV|ATVP)\b/i],
  ['HBO', /\bHBO\b/i],
  ['HULU', /\bHULU\b/i],
  ['PEACOCK', /\bPEACOCK\b/i],
  ['PARAMOUNT', /\bPARAMOUNT\b/i],
  ['YOUTUBE', /\b(?:YOUTUBE|YT)\b/i],
  ['CRUNCHYROLL', /\b(?:CRUNCHYROLL|CR)\b/i],
  ['HOTSTAR', /\b(?:HOTSTAR|HS|JHS)\b/i],
  ['SONYLIV', /\b(?:SONYLIV|SNLV|SL)\b/i],
  ['ZEE5', /\bZEE5\b/i],
  ['VOOT', /\bVOOT\b/i],
  ['MXPLAYER', /\b(?:MXPLAYER|MX)\b/i],
  ['DS4K', /\bDS[-. ]?4K\b/i],
  ['IMAX', /\bIMAX\b/i],
];

export function getSourceTags(fileName) {
  if (!fileName) return [];
  return SOURCE_TAG_PATTERNS
    .filter(([, pattern]) => pattern.test(fileName))
    .map(([label]) => label);
}

const SOURCE_TYPE_TAGS = new Set([
  'REMUX', 'BluRay', 'BDRip', 'WEB-DL', 'WEBRip', 'HDTV', 'DVD', 'CAM', 'TC', 'TS', 'WORKPRINT', 'DCPRip',
]);
const PHYSICAL_SOURCE_TAGS = new Set([
  'REMUX', 'BluRay', 'BDRip', 'HDTV', 'DVD', 'CAM', 'TC', 'TS', 'WORKPRINT',
]);
const WEB_SOURCE_TAGS = new Set(['WEB-DL', 'WEBRip']);
const SOURCE_TOKEN_PATTERN = '(REMUX|BDREMUX|BLURAY|BLUERAY|BLU-RAY|BDRIP|BLURIP|BLUERIP|BLU-RIP|WEB-DL|WEBDL|WEBRIP|WEB-RIP)';
const VIDEO_SOURCE_PATTERN = new RegExp(`(?:^|[ ._[(])(?:VIDEO|V)[ ._:\\-]+${SOURCE_TOKEN_PATTERN}(?:$|[ ._\\])])`, 'i');
const AUDIO_SOURCE_PATTERN = new RegExp(`(?:^|[ ._[(])(?:AUDIO|A)[ ._:\\-]+${SOURCE_TOKEN_PATTERN}(?:$|[ ._\\])])`, 'i');
const normalizeSourceType = (value) => {
  if (!value) return null;
  const upper = value.toUpperCase();
  if (['BDRIP', 'BLURIP', 'BLUERIP', 'BLU-RIP'].includes(upper)) return 'BDRip';
  if (['BLURAY', 'BLUERAY', 'BLU-RAY'].includes(upper)) return 'BluRay';
  if (['WEBRIP', 'WEB-RIP'].includes(upper)) return 'WEBRip';
  if (['WEBDL', 'WEB-DL'].includes(upper)) return 'WEB-DL';
  if (['BDREMUX', 'REMUX'].includes(upper)) return 'REMUX';
  return upper;
};

export function getMediaSourceAssignment(fileName) {
  const tags = getSourceTags(fileName);
  const types = tags.filter((tag) => SOURCE_TYPE_TAGS.has(tag));
  if (!types.length) return { video: null, audio: null, platforms: [] };
  const providers = tags.filter((tag) => !SOURCE_TYPE_TAGS.has(tag)
    && !PHYSICAL_SOURCE_TAGS.has(tag)
    && !['DS4K', 'IMAX'].includes(tag));
  const withProvider = (source) => WEB_SOURCE_TAGS.has(source) && providers.length
    ? `${providers.join(' + ')} ${source}` : source;

  let video = normalizeSourceType(String(fileName || '').match(VIDEO_SOURCE_PATTERN)?.[1]);
  let audio = normalizeSourceType(String(fileName || '').match(AUDIO_SOURCE_PATTERN)?.[1]);
  if (!video && types.length === 1) video = types[0];
  return { video: withProvider(video), audio: audio ? withProvider(audio) : null, platforms: providers };
}

const RELEASE_GROUP_PATTERN = /.*-\s*([\p{L}\p{N}][\p{L}\p{N}._+~@-]{1,63})$/u;
const NON_RELEASE_GROUPS = new Set([
  'REMUX', 'BDREMUX', 'BLURAY', 'BLUERAY', 'BLU-RAY', 'BLURIP', 'BLUERIP', 'BDRIP',
  'WEB-DL', 'WEBDL', 'WEBRIP', 'WEB-RIP', 'HDTV', 'DVD', 'X264', 'H264', 'X265',
  'H265', 'HEVC', 'AV1', 'AAC', 'EAC3', 'AC3', 'DL', 'RIP',
]);

export function getReleaseGroup(fileName) {
  if (!fileName) return null;
  const base = String(fileName).replace(/\.[^./]+$/, '');
  const group = base.match(RELEASE_GROUP_PATTERN)?.[1] ?? null;
  return group && !NON_RELEASE_GROUPS.has(group.toUpperCase()) ? group : null;
}

const ATMOS_HINTS = ['ATMOS', 'JOC'];
const DTSX_HINTS = ['DTS:X', 'DTS-X'];

/** 'ATMOS' | 'DTS:X' | null — object audio anywhere in a file's audio tracks. */
export function objectAudioTag(audioTracks) {
  const haystack = (audioTracks ?? [])
    .flatMap((a) => [a?.format, a?.commercialName, a?.formatCommercial, a?.title])
    .filter(Boolean)
    .join(' ')
    .toUpperCase();

  if (ATMOS_HINTS.some((h) => haystack.includes(h))) return 'ATMOS';
  if (DTSX_HINTS.some((h) => haystack.includes(h))) return 'DTS:X';
  return null;
}

export function getAudioChannelLabel(track) {
  const channels = Number(track?.channels);
  const count = Number.isInteger(channels) && channels > 0 ? `${channels} ch` : null;
  const layout = String(track?.channelLayout || '').trim();
  if (/^\d+\.\d+(?:\.\d+)?$/.test(layout)) return count ? `${layout} (${count})` : layout;
  if (channels === 2) return 'Stereo (2 ch)';
  if (channels === 1) return 'Mono (1 ch)';
  return count || (/^(stereo|mono)$/i.test(layout) ? layout : null);
}

export function getSeason(fileName) {
  if (!fileName) return null;
  const m = fileName.match(/[Ss](\d{1,2})[Ee]\d{1,2}/);
  return m ? String(parseInt(m[1], 10)).padStart(2, '0') : null;
}

export function getEpisodeNumber(fileName) {
  if (!fileName) return null;
  const m = fileName.match(/[Ss]\d{1,2}[Ee](\d{1,3})/);
  if (m) return parseInt(m[1], 10);
  const ep = fileName.match(/(?:^|[\s._-])E(\d{1,3})(?:[\s._-]|$)/i);
  return ep ? parseInt(ep[1], 10) : null;
}

export function qualityRank(q) {
  const idx = QUALITY_ORDER.indexOf(q);
  return idx === -1 ? 999 : idx;
}

const HEIGHT_BY_TIER = {
  '8K': 4320, '4K': 2160, '2160p': 2160, '1440p': 1440,
  '1080p': 1080, '720p': 720, '480p': 480, '360p': 360,
};

/**
 * Vertical resolution of a media file, falling back to the tier parsed from its
 * name. 0 when neither source knows.
 *
 * This is the single measure of "how good is this file" — comparing quality
 * LABELS instead put a 1440p and a 1080p rip in the same bucket, which is how
 * the same episode ended up listed twice.
 */
export function heightOf(file) {
  const res = file?.video?.resolution;
  if (typeof res === 'string' && res.includes('x')) {
    const h = Number(res.split('x')[1]);
    if (Number.isFinite(h) && h > 0) return h;
  }
  return HEIGHT_BY_TIER[getQuality(file?.video ?? {}, file?.general?.fileName)] ?? 0;
}

/**
 * The quality descriptor the player's Quality menu renders for one file. `url` is
 * added by whoever resolves the file — signed CDN urls go stale, so the offline
 * part is kept separate and carried around on its own.
 */
export function variantOf(file) {
  const technical = file?.technicalInfo;
  return {
    mediaFileId: file?.mediaFileId ?? file?.id ?? '',
    label:  getQuality(file?.video, file?.general?.fileName),
    height: heightOf(file),
    resolution: file?.video?.resolution ?? null,     // exact '1920x1080'
    // Two 1080p masters of the same episode differ by bit depth far more often than
    // by anything else, and without it both rows of the quality menu read "1080p".
    depth:  Number(file?.video?.bitDepth) || 0,
    bitRate: Number(file?.video?.bitRate) || 0,
    codec:  getCodec(file?.video?.format),                                   // H.265 / H.264 / AV1…
    // hdrDetails is the key convertMediaInfoToCustomFormat actually writes;
    // hdrFormat/hdrFormatCompatibility are the backend TrackDto names and never
    // survive the conversion, so reading those made every variant's HDR tag fall
    // back to guessing from the filename.
    hdr:    getHdrTags(file?.video?.hdrDetails, file?.general?.fileName),    // ['DV','HDR10']
    sourceTags: technical
      ? [...(technical.platforms || []), technical.videoSource, ...(technical.presentationTags || [])].filter(Boolean)
      : getSourceTags(file?.general?.fileName),
  };
}
