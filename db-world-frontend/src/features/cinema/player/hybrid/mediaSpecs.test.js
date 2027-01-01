import { describe, it, expect } from 'vitest';
import { mediaInfoOf, videoSpecs, fileSpecs, sourceOverview, sourceSpecs, audioSourceLabel, audioMetadataIndices, bridgeAudioInfo, techBadges, qualityLabel, variantDetail } from './mediaSpecs';

/** A converted MediaInfo (what the record page reads for a file). */
const info = {
  general: {
    fileName: 'Show.S01E01.2160p.mkv', format: 'Matroska', formatVersion: 'Version 4',
    fileSize: '8.42 GB', overallBitrate: '12.1 MB/s', duration: 3120,
    encodedLibrary: 'x265 3.5', isStreamable: true,
  },
  video: {
    resolution: '3840x2160', aspectRatio: '16:9', format: 'HEVC (V_MPEGH/ISO/HEVC)',
    formatProfile: 'Main 10', formatLevel: '5.1', bitDepth: 10,
    colourPrimaries: 'BT.2020', colorSpace: 'YUV', chromaSubsampling: '4:2:0',
    transferCharacteristics: 'PQ', hdrDetails: 'SMPTE ST 2086 | HDR10 compatible',
    frameRate: 23.976, frameRateMode: 'CFR', bitRate: 11200000, size: '7.90 GB',
  },
  audio: [{ format: 'E-AC-3 (A_EAC3)', formatCommercial: 'Dolby Digital Plus with Dolby Atmos' }],
};

const row = (rows, name) => rows.find(([k]) => k === name)?.[1];

describe('videoSpecs', () => {
  it('reports the exact geometry with the tier alongside', () => {
    expect(row(videoSpecs(info), 'Resolution')).toBe('3840 × 2160 (4K)');
  });

  it('formats the technical fields MediaInfo stores raw', () => {
    const rows = videoSpecs(info);
    expect(row(rows, 'Codec')).toBe('HEVC');
    expect(row(rows, 'Profile')).toBe('Main 10 · Level 5.1');
    expect(row(rows, 'Bit depth')).toBe('10-bit');
    expect(row(rows, 'Colour')).toBe('BT.2020 · YUV · 4:2:0');
    expect(row(rows, 'Frame rate')).toBe('23.976 fps · CFR');
    expect(row(rows, 'Bitrate')).toBe('11.2 Mb/s');
    expect(row(rows, 'HDR format')).toBe('SMPTE ST 2086 | HDR10 compatible');
  });

  it('drops rows MediaInfo could not fill instead of printing dashes', () => {
    const sparse = { video: { resolution: '1920x1080' } };
    expect(videoSpecs(sparse).map(([k]) => k)).toEqual(['Resolution']);
  });

  it('is empty without a video track', () => {
    expect(videoSpecs(null)).toEqual([]);
    expect(videoSpecs({ general: {} })).toEqual([]);
  });
});

describe('fileSpecs', () => {
  it('describes the container', () => {
    const rows = fileSpecs(info, { diagnostics: true });
    expect(row(rows, 'Container')).toBe('Matroska · Version 4');
    expect(row(rows, 'Size')).toBe('8.42 GB');
    expect(row(rows, 'Duration')).toBe('52m 0s');
    expect(row(rows, 'Encoder')).toBe('x265 3.5');
    expect(row(rows, 'Fast start')).toBeUndefined();
  });

  it('omits fast start when the file is not flagged', () => {
    const rows = fileSpecs({ general: { ...info.general, isStreamable: false } });
    expect(row(rows, 'Fast start')).toBeUndefined();
  });

  it('shows a trailing release group as file metadata', () => {
    const rows = fileSpecs({ general: { ...info.general, fileName: 'Show.2160p.DS4K.IMAX-BunnyJMB.mkv' } }, { diagnostics: true });
    expect(row(rows, 'Release group')).toBe('BunnyJMB');
  });

  it('keeps provenance out of viewer rows and limits fast start to an explicit container capability', () => {
    expect(fileSpecs(info).map(([label]) => label)).not.toContain('Encoder');
    expect(row(fileSpecs({ general: { format: 'MPEG-4', fastStart: true } }), 'Fast start')).toBe('Yes');
  });

  it('converts bitrates as bits rather than bytes and does not call Matroska fast-start', () => {
    const converted = mediaInfoOf({
      id: 'units', fileName: 'Movie.mkv',
      tracks: [
        { type: 'General', format: 'Matroska', overallBitRate: 7440000, rawMediaInfo: { IsStreamable: 'Yes' } },
        { type: 'Audio', format: 'E-AC-3', bitRate: 192000 },
      ],
    });
    expect(converted.general.overallBitrate).toBe('7.44 Mb/s');
    expect(converted.audio[0].bitRate).toBe('192 kb/s');
    expect(row(fileSpecs(converted), 'Fast start')).toBeUndefined();
  });

  it('structures video and audio sources separately', () => {
    const technical = {
      ...info,
      technicalInfo: {
        originalFileName: 'Movie.2160p.Video.BluRay.A1.ZEE5.WEB-DL.A2.BluRay-BunnyJMB.mkv',
        videoSource: 'BluRay',
        audioSources: [
          { track: 1, source: 'WEB-DL', platforms: ['ZEE5'] },
          { track: 2, source: 'BluRay', platforms: [] },
        ],
        platforms: ['ZEE5'],
        presentationTags: ['DS4K', 'IMAX'],
        detectedSources: ['BluRay', 'WEB-DL', 'ZEE5'],
        releaseGroup: 'BunnyJMB',
        ambiguous: false,
      },
      audio: [...info.audio, { ...info.audio[0], language: 'Tamil' }],
    };
    expect(sourceOverview(technical)).toMatchObject({
      videoSource: 'BluRay',
      ambiguous: false,
      audioSources: [
        { track: 1, source: 'WEB-DL', platforms: ['ZEE5'] },
        { track: 2, source: 'BluRay', platforms: [] },
      ],
    });

  });

  it('keeps filename-derived provider-only audio separate from video source', () => {
    const overview = sourceOverview({
      general: { fileName: 'Movie.WEB-DL.mkv' },
      technicalInfo: {
        videoSource: 'WEB-DL', videoPlatforms: ['IT'],
        audioSources: [{ track: 1, source: null, platforms: ['JHS'] }],
      },
      audio: [{ language: 'Hindi' }],
    });
    expect(overview.videoPlatforms).toEqual(['IT']);
    expect(overview.audioSources[0]).toMatchObject({ source: null, platforms: ['JHS'] });
    expect(sourceOverview({
      general: { fileName: 'Movie.BluRay.WEB-DL.mkv' },
      technicalInfo: { videoSource: null, ambiguous: true },
      audio: [],
    }).videoSource).toBeNull();
  });
});

describe('player source details', () => {
  const file = {
    technicalInfo: {
      videoSource: 'WEB-DL', videoPlatforms: ['IT'],
      audioSources: [{ track: 1, platforms: ['JHS'] }],
    },
    audio: [
      { language: 'Hindi', format: 'E-AC-3', channels: 6, bitRate: '192 kb/s', samplingRate: 48000 },
      { language: 'English', format: 'AAC' },
    ],
  };

  it('shares separate video and audio source information with the native bridge', () => {
    expect(sourceSpecs(file)).toEqual([['Video source', 'IT · WEB-DL']]);
    expect(audioSourceLabel(file, 0)).toBe('JHS');
    expect(bridgeAudioInfo(file)).toEqual([
      { name: 'Hindi', detail: 'E-AC3 · 5.1 · 192 kb/s · 48 kHz · JHS' },
      { name: 'English', detail: 'AAC' },
    ]);
    expect(sourceSpecs(null)).toEqual([]);
    expect(bridgeAudioInfo(null)).toEqual([]);
  });

  it('matches reordered runtime tracks only when their languages are unique', () => {
    expect(audioMetadataIndices([{ language: 'en' }, { language: 'hi' }], file.audio)).toEqual([1, 0]);
    expect(audioMetadataIndices([{ language: 'hi' }, { language: 'hi' }], file.audio)).toEqual([null, null]);
    expect(audioMetadataIndices([{ language: 'hi' }], [file.audio[0], file.audio[0]])).toEqual([null]);
    expect(audioMetadataIndices([{ language: 'unknown' }], [{ language: 'unknown' }])).toEqual([null]);
  });

  it('does not assign an ambiguous legacy audio source to the first of several tracks', () => {
    const legacy = { general: { fileName: 'Movie.Video.BluRay.Audio.WEB-DL.ZEE5.mkv' }, audio: file.audio };
    expect(audioSourceLabel(legacy, 0)).toBeNull();
    expect(audioSourceLabel({ ...legacy, audio: [file.audio[0]] }, 0)).toBe('ZEE5 WEB-DL');
  });
});

describe('techBadges', () => {
  it('matches the record page: resolution, HDR, object audio, codec', () => {
    expect(techBadges(info).map(b => b.label)).toEqual(['4K', 'HDR10', 'ATMOS', 'H.265']);
  });

  it('fills only the resolution chip', () => {
    expect(techBadges(info).map(b => b.filled)).toEqual([true, false, false, false]);
  });

  it('skips what the file does not have', () => {
    const plain = { general: { fileName: 'Movie.720p.mkv' }, video: { resolution: '1280x720' }, audio: [] };
    expect(techBadges(plain).map(b => b.label)).toEqual(['720p']);
  });

  it('is empty without MediaInfo', () => {
    expect(techBadges(null)).toEqual([]);
  });

  it('shows explicit source and presentation tags from the filename', () => {
    const tagged = {
      ...info,
      general: { ...info.general, fileName: 'Movie.2160p.DS4K.IMAX.WEBRip-BunnyJMB.mkv' },
    };
    expect(techBadges(tagged).map(b => b.label)).toEqual([
      '4K', 'HDR10', 'ATMOS', 'WEBRip', 'DS4K', 'IMAX', 'H.265',
    ]);
  });

  it('keeps mixed physical, web, and platform sources', () => {
    const tagged = {
      ...info,
      general: { ...info.general, fileName: 'Movie.2160p.ZEE5.BluRay.WEB-DL.x265.mkv' },
    };
    expect(techBadges(tagged).map(b => b.label)).toEqual([
      '4K', 'HDR10', 'ATMOS', 'BluRay', 'WEB-DL', 'ZEE5', 'H.265',
    ]);
  });
});

describe('mediaInfoOf', () => {
  it('converts the raw MediaFileDto the resolve endpoint returns', () => {
    const dto = {
      id: 'abc', fileName: 'Ep.mkv',
      technicalInfo: {
        originalFileName: 'Ep.1080p.BluRay.A1.ZEE5.WEB-DL.mkv',
        videoSource: 'BluRay',
        audioSources: [{ track: 1, source: 'WEB-DL', platforms: ['ZEE5'] }],
        platforms: ['ZEE5'],
        presentationTags: [],
        detectedSources: ['BluRay', 'WEB-DL', 'ZEE5'],
        ambiguous: false,
      },
      tracks: [
        { type: 'General', format: 'Matroska', fileSize: 1073741824, duration: 60000 },
        { type: 'Video', width: 1920, height: 1080, format: 'AVC', duration: 60000, bitDepth: 8 },
        { type: 'Audio', format: 'AAC', channels: 2 },
      ],
    };
    const converted = mediaInfoOf(dto);

    expect(converted.video.resolution).toBe('1920x1080');
    expect(converted.audio).toHaveLength(1);
    expect(converted.technicalInfo.videoSource).toBe('BluRay');
    expect(converted.general.originalFileName).toBe('Ep.1080p.BluRay.A1.ZEE5.WEB-DL.mkv');
    expect(row(videoSpecs(converted), 'Resolution')).toBe('1920 × 1080 (1080p)');
  });

  it('returns null when the resolve carried no file', () => {
    expect(mediaInfoOf(null)).toBeNull();
  });
});

describe('qualityLabel', () => {
  it('names bit depth only above 8, so two 1080p masters read differently', () => {
    const base = { label: '1080p', codec: 'H.265', hdr: [] };
    expect(qualityLabel({ ...base, depth: 8 })).toBe('1080p · H.265');
    expect(qualityLabel({ ...base, depth: 10 })).toBe('1080p · H.265 · 10-bit');
  });

  it('keeps the HDR tags last', () => {
    expect(qualityLabel({ label: '4K', codec: 'H.265', depth: 10, hdr: ['DV', 'HDR10'] }))
      .toBe('4K · H.265 · 10-bit · DV · HDR10');
  });

  it('adds filename source tags to the quality detail', () => {
    expect(qualityLabel({ label: '4K', sourceTags: ['DS4K', 'IMAX'] }))
      .toBe('4K · DS4K · IMAX');
  });

  it('skips whatever is missing', () => {
    expect(qualityLabel({ label: '720p' })).toBe('720p');
  });
});

describe('variantDetail', () => {
  it('spells out the geometry and bitrate the tier label hides', () => {
    expect(variantDetail({ resolution: '1920x1080', bitRate: 8_400_000 }))
      .toBe('1920 × 1080 · 8.4 Mb/s');
  });

  it('shows whichever half MediaInfo knows', () => {
    expect(variantDetail({ resolution: '1280x720' })).toBe('1280 × 720');
    expect(variantDetail({ bitRate: 2_500_000 })).toBe('2.5 Mb/s');
    expect(variantDetail({})).toBe('');
  });
});

// Switching quality reloads the video in place, so whatever describes it has to follow
// the ACTIVE variant. Reading one launch-time MediaInfo left the pause card quoting the
// quality you had just switched away from.
describe('per-variant MediaInfo', () => {
  const sd = { general: { fileName: 'A.1080p.mkv' }, video: { resolution: '1920x1080', format: 'AVC' }, audio: [] };
  const uhd = { general: { fileName: 'A.2160p.mkv' }, video: { resolution: '3840x2160', format: 'HEVC', hdrDetails: 'HDR10' }, audio: [] };

  it('describes whichever variant is playing', () => {
    expect(techBadges(sd).map(b => b.label)).toEqual(['1080p', 'H.264']);
    expect(techBadges(uhd).map(b => b.label)).toEqual(['4K', 'HDR10', 'H.265']);
  });

  it("reports that variant's own geometry", () => {
    expect(row(videoSpecs(sd), 'Resolution')).toBe('1920 × 1080 (1080p)');
    expect(row(videoSpecs(uhd), 'Resolution')).toBe('3840 × 2160 (4K)');
  });
});
