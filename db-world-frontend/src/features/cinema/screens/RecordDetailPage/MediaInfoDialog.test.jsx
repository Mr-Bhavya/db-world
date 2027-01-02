import { describe, expect, it } from 'vitest';
import { availableMetadata, mediaInfoSections } from './MediaInfoDialog';
import CommonServices from '@shared/services/CommonServices';
import { mediaInfoOverview, nativeMediaInfoSections } from '../../media/MediaInfoDetails';
import { getAudioChannelLabel } from '../../media/helpers';

describe('consumer media overview', () => {
  it('derives picture, sound and subtitles from the actual file', () => {
    const overview = mediaInfoOverview({
      video: { resolution: '2560x1440', bitDepth: 8, frameRate: 25, hdrDetails: 'Dolby Vision' },
      audio: [{ language: 'English', channels: 6, format: 'E-AC-3 with Dolby Atmos' }],
      subtitle: [{ language: 'Hindi', format: 'PGS' }],
    });
    expect(overview).toMatchObject({
      quality: 'QHD', geometry: '2560 x 1440 | 25 fps', color: '8-bit color | Dolby Vision', hdr: true,
      audio: [{ language: 'English', detail: '6 ch | Dolby Atmos' }],
      subtitles: [{ language: 'Hindi', detail: 'PGS' }],
    });
  });

  it('does not invent quality, HDR or a channel layout for sparse metadata', () => {
    expect(mediaInfoOverview({ audio: [{ language: 'Hindi' }], subtitle: [{}] })).toMatchObject({
      quality: null, geometry: '', color: '', hdr: false,
      audio: [{ language: 'Hindi', detail: '' }],
      subtitles: [{ language: 'Subtitle track', detail: undefined }],
    });

  });

  it.each([
    [{ channels: 6, channelLayout: '5.1' }, '5.1 (6 ch)'],
    [{ channels: 6 }, '6 ch'],
    [{ channels: 2 }, 'Stereo (2 ch)'],
    [{ channels: 1 }, 'Mono (1 ch)'],
    [{ channelLayout: '7.1' }, '7.1'],
    [{}, null],
  ])('shows reported channel information for %j', (track, label) => {
    expect(getAudioChannelLabel(track)).toBe(label);
  });

  it('sends all technical rows to the native sheet with an overview and separate color section', () => {
    const file = {
      general: { fileName: 'Film.mkv', format: 'Matroska' },
      video: { resolution: '1920x1080', colourPrimaries: 'BT.2020', maxCLL: 1000 },
      audio: [{ language: 'Hindi', bitDepth: 24, delay: 0 }],
      subtitle: [{ language: 'English', forced: false }],
    };
    const sections = nativeMediaInfoSections(file);
    expect(sections.map(section => section.title)).toEqual(['Overview', 'General', 'Video', 'Color and HDR', 'Audio 1', 'Subtitle 1']);
    const rows = sections.slice(1).flatMap(section => section.rows);
    expect(rows).toHaveLength(mediaInfoSections(file).flatMap(section => section.rows).length);
    expect(rows).toEqual(expect.arrayContaining([
      { name: 'MaxCLL', detail: '1000 cd/m2' }, { name: 'Delay', detail: '0 ms' }, { name: 'Forced', detail: 'No' },
    ]));
    expect(nativeMediaInfoSections(null)).toEqual([]);
  });
});

describe('mediaInfoSections', () => {
  it('groups available file, video and individual tracks without inventing fields', () => {
    const file = {
      general: { format: 'Matroska', fileSize: '8 GB', fileName: 'Film.mkv' },
      video: { format: 'HEVC', resolution: '1920x804', bitDepth: 10 },
      audio: [{ language: 'Hindi', format: 'E-AC-3', channels: 6, bitRate: '640 kb/s' }],
      subtitle: [{ language: 'English', forced: 'Yes' }],
    };
    const sections = mediaInfoSections(file);
    expect(sections.map(section => section.title)).toEqual(['General', 'Video', 'Audio 1', 'Subtitle 1']);
    expect(sections[1].rows).toContainEqual(['Bit depth', '10-bit']);
    expect(sections[2].rows).toContainEqual(['Channels', '6 ch']);
    expect(sections[3].rows).toContainEqual(['Forced', 'Yes']);
    expect(sections[2].rows.some(([label]) => label === 'Sample rate')).toBe(false);
  });

  it('omits empty sections', () => {
    expect(mediaInfoSections({ general: {}, video: {}, audio: [], subtitle: [] })).toEqual([]);
  });

  it('shows bitrate and complete color/HDR metadata preserved from raw track fields', () => {
    const [file] = CommonServices.convertMediaInfoToCustomFormat(null, [{
      fileName: 'Film.mkv',
      tracks: [
        { type: 'General', format: 'Matroska', rawMediaInfo: {
          OverallBitRate: '9200000', OverallBitRate_Mode: 'VBR',
          Encoded_Application: 'mkvmerge', Encoded_Library: 'libmatroska', AudioCount: 2,
        } },
        { type: 'Video', format: 'HEVC', duration: 12000, rawMediaInfo: {
          Width: '3840', Height: '2160', CodecID: 'V_MPEGH/ISO/HEVC', BitRate: '8500000',
          BitRate_Mode: 'VBR', BitRate_Maximum: '10000000', FrameRate: '23.976', BitDepth: '10',
          ColorSpace: 'YUV', ChromaSubsampling: '4:2:0', colour_range: 'Limited',
          colour_primaries: 'BT.2020', transfer_characteristics: 'PQ', matrix_coefficients: 'BT.2020 non-constant',
          HDR_Format: 'SMPTE ST 2086', HDR_Format_Compatibility: 'HDR10 compatible',
          MasteringDisplay_ColorPrimaries: 'Display P3', MasteringDisplay_Luminance: 'min: 0.005, max: 1000 cd/m2',
          MaxCLL: '1000', MaxFALL: '400', Encoded_Library_Settings: 'crf=18',
        } },
      ],
    }]);
    const sections = mediaInfoSections(file);
    expect(sections[0].rows).toEqual(expect.arrayContaining([
      ['Overall bitrate', '9.20 Mb/s'], ['Bitrate mode', 'VBR'], ['Audio tracks', 2],
      ['Encoding application', 'mkvmerge'], ['Encoding library', 'libmatroska'],
    ]));
    expect(sections[1].rows).toEqual(expect.arrayContaining([
      ['Resolution', '3840 × 2160 (4K)'], ['Bitrate', '8.5 Mb/s'], ['Maximum bitrate', '10.0 Mb/s'],
      ['Color space', 'YUV'], ['Color range', 'Limited'], ['Color primaries', 'BT.2020'],
      ['Chroma subsampling', '4:2:0'], ['Transfer', 'PQ'], ['Matrix coefficients', 'BT.2020 non-constant'],
      ['HDR format', 'SMPTE ST 2086 | HDR10 compatible'], ['Mastering display primaries', 'Display P3'],
      ['Mastering display luminance', 'min: 0.005, max: 1000 cd/m2'],
      ['MaxCLL', '1000 cd/m2'], ['MaxFALL', '400 cd/m2'], ['Encoding settings', 'crf=18'],
    ]));
    expect(availableMetadata(file).video).toMatchObject({ maxCLL: '1000', colourRange: 'Limited' });
  });

  it('shows individual audio/subtitle details and explicit false flags without inventing missing flags', () => {
    const [file] = CommonServices.convertMediaInfoToCustomFormat(null, [{
      tracks: [
        { type: 'Audio', format: 'E-AC-3', duration: 12000, rawMediaInfo: {
          BitRate: '640000', BitRate_Mode: 'CBR', SamplingRate: '48000', BitDepth: '24',
          Default: 'Yes', Forced: 'No', Delay: '0',
        } },
        { type: 'Text', format: 'UTF-8', duration: 11000, frameCount: 42, defaultFlag: false, forced: true },
        { type: 'Text', format: 'UTF-8' },
      ],
    }]);
    const sections = mediaInfoSections(file);
    expect(sections[0].rows).toEqual(expect.arrayContaining([
      ['Bitrate', '640 kb/s'], ['Sample rate', '48000 Hz'], ['Bit depth', '24 bits'],
      ['Duration', '12s'], ['Default', 'Yes'], ['Forced', 'No'], ['Delay', '0 ms'],
    ]));
    expect(sections[1].rows).toEqual(expect.arrayContaining([
      ['Frame count', 42], ['Duration', '11s'], ['Default', 'No'], ['Forced', 'Yes'],
    ]));
    expect(sections[2].rows.some(([label]) => ['Default', 'Forced'].includes(label))).toBe(false);
  });
});

describe('availableMetadata', () => {
  it('excludes the local path and unrelated file identifiers', () => {
    const result = availableMetadata({ mediaFileId: 'private-id', general: { fileName: 'Film.mkv', filePath: '/private/Film.mkv' } });
    expect(result.general).toEqual({ fileName: 'Film.mkv' });
    expect(result).not.toHaveProperty('mediaFileId');
  });
});
