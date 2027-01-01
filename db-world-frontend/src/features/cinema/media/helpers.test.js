import { describe, expect, it } from 'vitest';
import { getQuality, getSourceTags } from './helpers';

describe('media quality', () => {
  it.each([
    ['1918x800', '1080p'], ['1920x804', '1080p'], ['1280x536', '720p'],
    ['3840x1600', '4K'], ['854x480', '480p'],
  ])('classifies cropped %s from geometry', (resolution, expected) => {
    expect(getQuality({ resolution }, 'incorrect.720p.mkv')).toBe(expected);
  });

  it('prefers the backend display tier for anamorphic media', () => {
    expect(getQuality({ resolution: '1440x1080', resolutionLabel: '1080p' })).toBe('1080p');
    expect(getQuality({ displayWidth: 1920, displayHeight: 800 })).toBe('1080p');
    expect(getQuality({}, 'Movie.2160P.mkv')).toBe('4K');
  });

  it('recognizes the DCP rip claim in the original filename', () => {
    expect(getSourceTags('Movie (2026) 1080p DCPRip x265.mkv')).toContain('DCPRip');
  });
});
