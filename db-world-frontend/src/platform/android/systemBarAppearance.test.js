import { describe, expect, it } from 'vitest';
import { getSystemBarAppearance } from './systemBarAppearance';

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

  it('rejects malformed or translucent overrides', () => {
    expect(getSystemBarAppearance('/', 'light', 'transparent').color).not.toBe('transparent');
  });

});
