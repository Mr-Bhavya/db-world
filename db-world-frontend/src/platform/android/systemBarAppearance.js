import { getTokens } from '@shared/theme';
import Constants from '@shared/constants';

export const SYSTEM_BAR_SURFACE_EVENT = 'dbworld:system-bar-surface';
export const THEME_CHANGED_EVENT = 'dbworld:theme-changed';

let surface = null;

export const getSystemBarSurface = () => surface;

export function setSystemBarSurface(pathname, color) {
  const owner = { pathname, color };
  surface = owner;
  window.dispatchEvent(new Event(SYSTEM_BAR_SURFACE_EVENT));
  return () => {
    if (surface !== owner) return;
    surface = null;
    window.dispatchEvent(new Event(SYSTEM_BAR_SURFACE_EVENT));
  };
}

export function getSystemBarAppearance(pathname, mode, override) {
  const tokens = getTokens(mode);
  const cinema = pathname === Constants.DB_CINEMA_ROUTE
    || pathname.startsWith(`${Constants.DB_CINEMA_ROUTE}/`);
  const color = /^#[\da-f]{6}$/i.test(override ?? '')
    ? override : cinema ? tokens.cinemaBg : tokens.topbar;
  const channels = color.slice(1).match(/../g).map(value => {
    const channel = parseInt(value, 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  const luminance = channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
  return {
    color,
    darkIcons: (luminance + 0.05) / 0.05 > 1.05 / (luminance + 0.05),
    immersive: /(?:^|\/)player(?:\/|$)/.test(pathname),
  };
}

export function cinemaBarColor(rgb, fallback) {
  const parts = String(rgb ?? '').split(',');
  const channels = parts.map(value => Number(value.trim()));
  if (parts.some(value => !value.trim()) || channels.length !== 3
      || channels.some(value => !Number.isFinite(value) || value < 0 || value > 255)) {
    return fallback;
  }
  return `#${channels.map(value => Math.round(value).toString(16).padStart(2, '0')).join('')}`;
}
