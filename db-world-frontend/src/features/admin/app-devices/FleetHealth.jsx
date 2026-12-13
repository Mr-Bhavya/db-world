import { Box, Chip, Typography } from '@mui/material';
import HealthAndSafetyRounded from '@mui/icons-material/HealthAndSafetyRounded';
import WarningAmberRounded from '@mui/icons-material/WarningAmberRounded';
import DevicesRounded from '@mui/icons-material/DevicesRounded';
import CheckCircleRounded from '@mui/icons-material/CheckCircleRounded';
import HistoryRounded from '@mui/icons-material/HistoryRounded';

import { useT } from '@shared/theme';
import { SectionCard, adminSurface } from '@features/admin/adminUi';

import { fullDateTime, shortBundle } from './appDeviceFormat';

function Metric({ S, T, label, value, detail, color, Icon }) {
  return (
    <Box sx={{ p: 1.5, borderRadius: 2, bgcolor: S.inset, border: `1px solid ${S.border}` }}>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
        <Typography sx={{ fontSize: '0.72rem', color: T.textMuted, fontWeight: 700 }}>{label}</Typography>
        <Icon sx={{ fontSize: 17, color }} aria-hidden />
      </Box>
      <Typography sx={{ mt: 0.75, fontSize: '1.55rem', fontWeight: 800, color, lineHeight: 1, fontVariantNumeric: 'tabular-nums' }}>
        {value ?? 0}
      </Typography>
      <Typography sx={{ mt: 0.5, fontSize: '0.7rem', color: T.textFaint, lineHeight: 1.4 }}>{detail}</Typography>
    </Box>
  );
}

export default function FleetHealth({ summary, loading }) {
  const T = useT();
  const S = adminSurface(T);
  const active = summary?.activeDevices ?? 0;
  const healthy = summary?.latestCount ?? 0;
  const attention = (summary?.behindCount ?? 0) + (summary?.requiredCount ?? 0);
  const unknown = summary?.unknownCount ?? 0;
  const bundleRows = summary?.bundles ?? [];
  const liveDevices = bundleRows.reduce((sum, bundle) => sum + (bundle.devices || 0), 0);
  const apkBundled = Math.max(0, active - liveDevices);

  return (
    <SectionCard title="Fleet health" icon={HealthAndSafetyRounded}>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, 1fr)', lg: 'repeat(4, 1fr)' }, gap: 1.25 }}>
        <Metric S={S} T={T} Icon={DevicesRounded} color={T.teal} label="Active installs" value={loading ? '--' : active}
          detail={`Seen in the last ${summary?.activeDays ?? 30} days`} />
        <Metric S={S} T={T} Icon={CheckCircleRounded} color={T.success} label="Healthy" value={loading ? '--' : healthy}
          detail={active ? `${Math.round((healthy / active) * 100)}% on the latest APK` : 'No active installs yet'} />
        <Metric S={S} T={T} Icon={WarningAmberRounded} color={attention ? T.warning : T.success} label="Needs update" value={loading ? '--' : attention}
          detail={`${summary?.requiredCount ?? 0} required, ${summary?.behindCount ?? 0} available`} />
        <Metric S={S} T={T} Icon={HistoryRounded} color={unknown ? T.textMuted : T.success} label="Not classified" value={loading ? '--' : unknown}
          detail="Missing release or check-in data" />
      </Box>

      <Box sx={{ mt: 2 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, mb: 1 }}>
          <Typography sx={{ fontSize: '0.78rem', color: T.text, fontWeight: 700 }}>Live bundle adoption</Typography>
          <Typography sx={{ fontSize: '0.7rem', color: T.textFaint }}>
            Rollout {summary?.rollout?.paused ? 'paused' : 'active'}
          </Typography>
        </Box>
        <Box sx={{ mb: 1, display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
          <Chip
            size="small"
            label={`APK bundled frontend: ${apkBundled}`}
            variant="outlined"
            sx={{ color: T.textMuted, borderColor: S.border }}
          />
        </Box>
        {bundleRows.length === 0 ? (
          <Typography sx={{ fontSize: '0.8rem', color: T.textMuted }}>
            No active device is reporting a downloaded live bundle.
          </Typography>
        ) : (
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
            {bundleRows.map((bundle) => (
              <Chip
                key={bundle.bundleId}
                size="small"
                label={`${shortBundle(bundle.bundleId)}: ${bundle.devices}`}
                color={bundle.published ? 'success' : 'default'}
                variant={bundle.published ? 'filled' : 'outlined'}
                sx={{ fontFamily: 'monospace', color: bundle.published ? undefined : T.textMuted, borderColor: S.border }}
                aria-label={`${bundle.bundleId}, ${bundle.devices} devices${bundle.published ? ', published' : ''}`}
              />
            ))}
          </Box>
        )}
        {summary?.rollout?.updatedAt && (
          <Typography sx={{ mt: 1.25, fontSize: '0.7rem', color: T.textFaint }}>
            Rollout last changed {fullDateTime(summary.rollout.updatedAt)}
            {summary.rollout.updatedBy ? ` by ${summary.rollout.updatedBy}` : ''}
          </Typography>
        )}
      </Box>
    </SectionCard>
  );
}
