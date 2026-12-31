import { describe, expect, it } from 'vitest';
import { mediaDuplicateKey, sourceFileName } from './mediaDuplicate';

describe('media duplicate detection', () => {
  it('extracts and decodes a URL filename', () => {
    expect(sourceFileName('https://host/file/Hello%20Kadhal%202026%201080p.mkv?token=1'))
      .toBe('Hello Kadhal 2026 1080p.mkv');
  });

  it('matches a rich original filename to a compact canonical filename', () => {
    expect(mediaDuplicateKey(
      'Hello.Kadhal.2026.1080p.10Bit.DS4K.ZEE5.WEBRip.x265-BunnyJMB.mkv',
    )).toBe(mediaDuplicateKey('Hello.Kadhal.2026.1080p.10Bit.mkv'));
  });

  it('does not merge different titles or resolutions', () => {
    expect(mediaDuplicateKey('Hello.Kadhal.2026.1080p.mkv'))
      .not.toBe(mediaDuplicateKey('Hello.Kadhal.2026.2160p.mkv'));
    expect(mediaDuplicateKey('Other.Movie.2026.1080p.mkv'))
      .not.toBe(mediaDuplicateKey('Hello.Kadhal.2026.1080p.mkv'));
  });
});
