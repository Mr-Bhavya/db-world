import { useLayoutEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { useLocation } from 'react-router-dom';
import { getActiveThemeMode, useThemeMode } from '@shared/theme';
import {
  getSystemBarAppearance, SYSTEM_INSETS_CHANGED_EVENT, THEME_CHANGED_EVENT,
} from './systemBarAppearance';
import NativeAppearance from './nativeAppearanceBridge';

export default function NativeSystemBars() {
  const { pathname } = useLocation();
  const { mode } = useThemeMode();
  const [, update] = useState(0);

  useLayoutEffect(() => {
    const changed = () => update(value => value + 1);
    window.addEventListener(THEME_CHANGED_EVENT, changed);
    return () => window.removeEventListener(THEME_CHANGED_EVENT, changed);
  }, []);

  const activeMode = getActiveThemeMode() || mode;
  const { color, darkIcons, immersive } = getSystemBarAppearance(pathname, activeMode);

  useLayoutEffect(() => {
    if (Capacitor.getPlatform() !== 'android') return undefined;
    let disposed = false;
    let listener;
    const apply = () => {
      if (!disposed) {
        void NativeAppearance.setSystemBars({ color, darkIcons, immersive })
          .then((insets) => {
            const root = document.documentElement;
            for (const edge of ['left', 'top', 'right', 'bottom']) {
              root.style.setProperty(
                `--db-safe-area-inset-${edge}`,
                `${Number(insets?.[edge]) || 0}px`,
              );
            }
            window.dispatchEvent(new Event(SYSTEM_INSETS_CHANGED_EVENT));
          })
          .catch(error => console.warn('Could not update Android system bars; a native app update may be required', error));
      }
    };
    apply();
    void App.addListener('appStateChange', ({ isActive }) => { if (isActive) apply(); })
      .then(handle => {
        if (disposed) void handle.remove();
        else listener = handle;
      })
      .catch(error => console.warn('Could not subscribe to Android system-bar resume events', error));
    return () => {
      disposed = true;
      void listener?.remove();
    };
  }, [color, darkIcons, immersive]);

  return null;
}
