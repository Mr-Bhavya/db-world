import { Box, Typography } from '@mui/material';
import CheckCircleRounded from '@mui/icons-material/CheckCircleRounded';
import UpdateRounded from '@mui/icons-material/UpdateRounded';
import ErrorRounded from '@mui/icons-material/ErrorRounded';
import HelpOutlineRounded from '@mui/icons-material/HelpOutlineRounded';

/** Status vocabulary shared by the chip, the filter and the mobile cards. Icon plus words, never colour alone. */
export const statusMeta = (T, status) => ({
  LATEST:   { label: 'Up to date',       color: T.success,   bg: T.successBg, Icon: CheckCircleRounded },
  BEHIND:   { label: 'Update available', color: T.warning,   bg: T.warningBg, Icon: UpdateRounded },
  REQUIRED: { label: 'Update required',  color: T.error,     bg: T.errorBg,   Icon: ErrorRounded },
}[status] ?? { label: 'Unknown', color: T.textMuted, bg: T.border, Icon: HelpOutlineRounded });

export const STATUS_FILTERS = [
  { value: 'ALL', label: 'All' },
  { value: 'REQUIRED', label: 'Required' },
  { value: 'BEHIND', label: 'Behind' },
  { value: 'LATEST', label: 'Up to date' },
];

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** "2 releases behind, 18 days" for an outdated install; "Current" or "Not reported" otherwise. */
export function lagText(row) {
  if (row.status === 'LATEST') return 'Current';
  if (row.releasesBehind == null) return row.status === 'UNKNOWN' ? 'Not reported' : 'Behind';
  const releases = plural(row.releasesBehind, 'release');
  return row.daysBehind == null ? `${releases} behind` : `${releases} behind, ${plural(row.daysBehind, 'day')}`;
}

/** Live bundle ids are 64 hex chars; the first 8 identify them in a list. */
export const shortBundle = (id) => (id ? id.slice(0, 8) : 'Built in');

export const userLabel = (row) => row.userName || row.email || (row.userId ? `User ${row.userId}` : 'Signed out');

export const fullDateTime = (iso) => {
  const at = Date.parse(iso);
  return Number.isFinite(at) ? new Date(at).toLocaleString() : 'Not recorded';
};

export const formatBytes = (bytes) => {
  if (bytes == null || bytes === '' || !Number.isFinite(Number(bytes)) || Number(bytes) < 0) return 'Not reported';
  const value = Number(bytes);
  if (value < 1024) return `${value} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let scaled = value / 1024;
  let unit = 0;
  while (scaled >= 1024 && unit < units.length - 1) {
    scaled /= 1024;
    unit += 1;
  }
  return `${scaled >= 10 ? scaled.toFixed(0) : scaled.toFixed(1)} ${units[unit]}`;
};

export const unavailableMessage = (error, label) => {
  const status = error?.response?.status;
  if (status === 404 || status === 405) return `${label} is not available on this server yet.`;
  return error?.response?.data?.message || error?.message || `${label} could not be loaded.`;
};

export const deviceLabel = (row) => {
  const name = [row.manufacturer, row.deviceModel].filter(Boolean).join(' ');
  const os = row.osVersion ? `Android ${row.osVersion}` : null;
  return [name, os].filter(Boolean).join(', ') || 'Unknown device';
};

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export function relativeTime(iso, now = Date.now()) {
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return 'Never';
  const ago = Math.max(0, now - at);
  if (ago < MINUTE) return 'Just now';
  if (ago < HOUR) return `${Math.floor(ago / MINUTE)} min ago`;
  if (ago < DAY) return `${Math.floor(ago / HOUR)} h ago`;
  if (ago < 30 * DAY) return plural(Math.floor(ago / DAY), 'day') + ' ago';
  return new Date(at).toLocaleDateString();
}

export function StatusChip({ T, status }) {
  const { label, color, bg, Icon } = statusMeta(T, status);
  return (
    <Box
      component="span"
      sx={{
        display: 'inline-flex', alignItems: 'center', gap: 0.5, px: 1, py: 0.25,
        borderRadius: 999, bgcolor: bg, color, whiteSpace: 'nowrap',
      }}
    >
      <Icon sx={{ fontSize: 15 }} aria-hidden />
      <Typography component="span" sx={{ fontSize: '0.74rem', fontWeight: 700, color: 'inherit' }}>{label}</Typography>
    </Box>
  );
}
