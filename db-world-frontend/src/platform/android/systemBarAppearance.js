import { getTokens } from '@shared/theme';
import Constants from '@shared/constants';

export const THEME_CHANGED_EVENT = 'dbworld:theme-changed';
export const SYSTEM_INSETS_CHANGED_EVENT = 'dbworld:system-insets-changed';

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
