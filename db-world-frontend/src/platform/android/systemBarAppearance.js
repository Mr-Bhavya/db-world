import { decomposeColor, hslToRgb, rgbToHex } from '@mui/material/styles';
import { getTokens } from '@shared/theme';
import Constants from '@shared/constants';

export const SYSTEM_BAR_SURFACE_EVENT = 'dbworld:system-bar-surface';
export const THEME_CHANGED_EVENT = 'dbworld:theme-changed';

/** Layer order: a screen paints the backdrop, its header paints over it once it turns solid. */
export const SYSTEM_BAR_LAYER = Object.freeze({ SCREEN: 0, HEADER: 1 });

let surfaces = [];

const notify = () => window.dispatchEvent(new Event(SYSTEM_BAR_SURFACE_EVENT));

/** The top-most published surface, or null. */
export const getSystemBarSurface = () => {
  const top = surfaces.reduce((best, item) => (!best || item.layer >= best.layer ? item : best), null);
  return top ? { pathname: top.pathname, color: top.color } : null;
};

/**
 * Publishes what the screen shows directly under the status bar. Colours may be translucent
 * (a header's `rgba(...)` fill); they are composited over the layers below them, so the bar
 * matches what the eye sees through the header.
 */
export function setSystemBarSurface(pathname, color, layer = SYSTEM_BAR_LAYER.SCREEN) {
  const owner = { pathname, color, layer };
  surfaces = [...surfaces, owner];
  notify();
  return () => {
    if (!surfaces.includes(owner)) return;
    surfaces = surfaces.filter(item => item !== owner);
    notify();
  };
}

function rgba(color) {
  try {
    const parsed = decomposeColor(String(color).startsWith('hsl') ? hslToRgb(color) : color);
    if (!parsed.type.startsWith('rgb') || parsed.values.length < 3) return null;
    const [r, g, b, a = 1] = parsed.values;
    return [r, g, b, Math.min(1, Math.max(0, a))];
  } catch {
    return null;
  }
}

/** Flattens a possibly translucent colour over an opaque base into `#rrggbb`. */
export function flattenColor(color, base) {
  const top = rgba(color);
  const under = rgba(base) ?? [0, 0, 0, 1];
  if (!top) return null;
  const mix = top.slice(0, 3).map((channel, i) => channel * top[3] + under[i] * (1 - top[3]));
  return rgbToHex(`rgb(${mix.map(Math.round).join(', ')})`);
}

/** Composites every surface published for `pathname`, bottom layer first, over `base`. */
export function composeSystemBarSurfaces(pathname, base) {
  return surfaces
    .map((item, order) => ({ ...item, order }))
    .filter(item => item.pathname === pathname)
    .sort((a, b) => a.layer - b.layer || a.order - b.order)
    .reduce((under, item) => flattenColor(item.color, under) ?? under, base);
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
