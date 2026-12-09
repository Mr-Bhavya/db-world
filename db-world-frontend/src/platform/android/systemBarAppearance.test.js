import { describe, expect, it, vi } from 'vitest';
import { cinemaBarColor, getSystemBarAppearance, getSystemBarSurface, setSystemBarSurface } from './systemBarAppearance';

describe('Android screen appearance', () => {
  it('uses the screen surface instead of the global theme to choose readable icons', () => {
    expect(getSystemBarAppearance('/db-cinema/browse', 'light', '#132536').darkIcons).toBe(false);
    expect(getSystemBarAppearance('/', 'dark', '#efece8').darkIcons).toBe(true);
    expect(getSystemBarAppearance('/db-cinema/browse', 'light').darkIcons).toBe(false);
  });

  it('only makes real player route segments immersive', () => {
    expect(getSystemBarAppearance('/db-cinema/player/123', 'light').immersive).toBe(true);
    expect(getSystemBarAppearance('/db-live/player', 'dark').immersive).toBe(true);
    expect(getSystemBarAppearance('/db-cinema/movie/player-one', 'dark').immersive).toBe(false);
    expect(getSystemBarAppearance('/downloads', 'dark').immersive).toBe(false);
  });

  it('rejects malformed or out-of-range artwork colors', () => {
    expect(cinemaBarColor('20, 42, 64', '#141414')).toBe('#142a40');
    for (const color of ['255,-1,50', '20,40', 'bad', '20,40,256', '20,,40', null]) {
      expect(cinemaBarColor(color, '#141414')).toBe('#141414');
    }
    expect(getSystemBarAppearance('/', 'light', 'transparent').color).not.toBe('transparent');
  });

  it('does not clear a newer screen override when an older screen unmounts', () => {
    vi.stubGlobal('window', { dispatchEvent: vi.fn() });
    try {
      const releaseOld = setSystemBarSurface('/db-cinema/browse', '#132536');
      const releaseNew = setSystemBarSurface('/db-cinema/movie', '#304050');
      releaseOld();
      expect(getSystemBarSurface()).toEqual({ pathname: '/db-cinema/movie', color: '#304050' });
      releaseNew();
      expect(getSystemBarSurface()).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
