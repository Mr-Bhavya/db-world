import { Alert, Box, Chip, Typography } from '@mui/material';
import TroubleshootRounded from '@mui/icons-material/TroubleshootRounded';
import CheckCircleRounded from '@mui/icons-material/CheckCircleRounded';
import WarningAmberRounded from '@mui/icons-material/WarningAmberRounded';
import ErrorRounded from '@mui/icons-material/ErrorRounded';
import { useQuery } from '@tanstack/react-query';

import { useT } from '@shared/theme';
import { ErrorState, SectionCard, adminSurface } from '@features/admin/adminUi';

import { getAppDeviceDiagnostics } from '../api/adminApi';
import { fullDateTime, unavailableMessage } from './appDeviceFormat';

function statusMeta(status, T) {
  const normalized = String(status || '').toLowerCase();
  if (['ok', 'healthy', 'pass', 'passed', 'available'].includes(normalized)) {
    return { color: T.success, bg: T.successBg, Icon: CheckCircleRounded, label: 'Healthy' };
  }
  if (['warn', 'warning', 'degraded'].includes(normalized)) {
    return { color: T.warning, bg: T.warningBg, Icon: WarningAmberRounded, label: 'Warning' };
  }
  if (['error', 'fail', 'failed', 'critical', 'unavailable'].includes(normalized)) {
    return { color: T.error, bg: T.errorBg, Icon: ErrorRounded, label: 'Unavailable' };
  }
  return { color: T.textMuted, bg: T.border, Icon: TroubleshootRounded, label: status || 'Unknown' };
}

function diagnosticRows(data) {
  if (Array.isArray(data?.checks)) return data.checks;
  if (Array.isArray(data?.items)) return data.items;
  if (Array.isArray(data?.results)) return data.results;
  if (!data || typeof data !== 'object') return [];
  return Object.entries(data)
    .filter(([key, value]) => !['reason', 'available', 'availability', 'status', 'checkedAt', 'generatedAt'].includes(key)
      && ['string', 'number', 'boolean'].includes(typeof value))
    .map(([name, value]) => ({ name, value }));
}

function humanize(value) {
  return String(value)
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/^\w/, (letter) => letter.toUpperCase());
}

export default function DiagnosticsPanel() {
  const T = useT();
  const S = adminSurface(T);
  const query = useQuery({
    queryKey: ['admin', 'app-devices', 'diagnostics'],
    queryFn: getAppDeviceDiagnostics,
    staleTime: 60_000,
    retry: false,
  });
  const data = query.data;
  const unavailable = data?.available === false || [404, 405].includes(query.error?.response?.status);
  const rows = diagnosticRows(data);
  const overall = statusMeta(data?.status ?? data?.overallStatus ?? data?.availability, T);

  return (
    <SectionCard title="Release diagnostics" icon={TroubleshootRounded}>
      {query.isError && !unavailable ? (
        <ErrorState message={unavailableMessage(query.error, 'Diagnostics')} onRetry={() => query.refetch()} />
      ) : unavailable ? (
        <Alert severity="info" sx={{ borderRadius: 2 }}>
          <Typography sx={{ fontWeight: 700, fontSize: '0.86rem' }}>Diagnostics unavailable</Typography>
          <Typography sx={{ mt: 0.35, fontSize: '0.8rem' }}>
            {data?.reason || unavailableMessage(query.error, 'Diagnostics')}
          </Typography>
        </Alert>
      ) : query.isLoading ? (
        <Typography sx={{ color: T.textMuted, fontSize: '0.82rem' }}>Checking release services...</Typography>
      ) : (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
            <Chip
              size="small"
              icon={<overall.Icon sx={{ fontSize: 16 }} />}
              label={overall.label}
              sx={{ bgcolor: overall.bg, color: overall.color, fontWeight: 700, '& .MuiChip-icon': { color: overall.color } }}
            />
            {(data?.checkedAt || data?.generatedAt) && (
              <Typography sx={{ fontSize: '0.72rem', color: T.textFaint }}>
                Checked {fullDateTime(data.checkedAt || data.generatedAt)}
              </Typography>
            )}
          </Box>

          {rows.length === 0 ? (
            <Typography sx={{ fontSize: '0.8rem', color: T.textMuted }}>
              No diagnostic checks were returned.
            </Typography>
          ) : (
            <Box component="ul" sx={{ m: 0, p: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 0.75 }}>
              {rows.map((row, index) => {
                const meta = statusMeta(row.status ?? (row.available === false ? 'unavailable' : row.available === true ? 'available' : null), T);
                const name = humanize(row.name || row.check || row.title || `Check ${index + 1}`);
                const detail = row.message || row.detail || row.reason || '';
                return (
                  <Box component="li" key={`${name}-${index}`}
                    sx={{ display: 'flex', alignItems: 'flex-start', gap: 1, p: 1.25, borderRadius: 2, bgcolor: S.inset, border: `1px solid ${S.border}` }}>
                    <meta.Icon sx={{ mt: 0.15, fontSize: 17, color: meta.color }} aria-hidden />
                    <Box sx={{ minWidth: 0 }}>
                      <Typography sx={{ fontSize: '0.8rem', fontWeight: 700, color: T.text }}>{name}</Typography>
                      {detail && <Typography sx={{ fontSize: '0.74rem', color: T.textMuted, lineHeight: 1.5, overflowWrap: 'anywhere' }}>{detail}</Typography>}
                    </Box>
                    {row.value == null ? (
                      <Chip size="small" label={meta.label} sx={{ ml: 'auto', height: 22, bgcolor: meta.bg, color: meta.color, fontWeight: 700, fontSize: '0.68rem' }} />
                    ) : (
                      <Typography sx={{ ml: 'auto', pl: 1, fontSize: '0.86rem', color: T.text, fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{row.value}</Typography>
                    )}
                  </Box>
                );
              })}
            </Box>
          )}
        </Box>
      )}
    </SectionCard>
  );
}
