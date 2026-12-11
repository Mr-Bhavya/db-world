import { useLayoutEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { setSystemBarSurface, SYSTEM_BAR_LAYER } from './systemBarAppearance';

/**
 * Publishes the colour drawn directly under the Android status bar for the current route while
 * mounted. Pass a falsy colour to publish nothing (e.g. a header that is transparent right now).
 */
export default function useSystemBarSurface(color, layer = SYSTEM_BAR_LAYER.SCREEN) {
  const { pathname } = useLocation();
  useLayoutEffect(
    () => (color ? setSystemBarSurface(pathname, color, layer) : undefined),
    [pathname, color, layer],
  );
}
