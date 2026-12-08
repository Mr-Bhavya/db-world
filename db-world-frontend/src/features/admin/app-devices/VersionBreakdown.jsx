import { Box, Typography } from '@mui/material';
import BarChartRounded from '@mui/icons-material/BarChartRounded';

import { useT } from '@shared/theme';
import { EmptyState, SectionCard, adminSurface } from '@features/admin/adminUi';

/** Share of active installs on each version, newest first, as labelled bars with exact counts. */
export default function VersionBreakdown({ summary }) {
  const T = useT();
  const S = adminSurface(T);
  const versions = summary?.versions ?? [];
  const total = Math.max(1, summary?.activeDevices ?? 0);
  const latest = summary?.latest?.versionName;

  return (
    <SectionCard title="Versions in use" icon={BarChartRounded}>
      {versions.length === 0 ? (
        <EmptyState icon={BarChartRounded} title="No devices yet" message="Installs appear here after they open the app once." />
      ) : (
        <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
          {versions.map((v) => {
            const share = Math.round((v.devices / total) * 100);
            const isLatest = v.versionName && v.versionName === latest;
            const behind = v.releasesBehind > 0 ? `${v.releasesBehind} behind` : null;
            return (
              <Box component="li" key={v.versionName ?? 'unknown'}>
                <Box sx={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 1, mb: 0.5 }}>
                  <Typography sx={{ fontSize: '0.85rem', fontWeight: 700, color: T.text, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {v.versionName ? `v${v.versionName}` : 'Not reported'}
                    {isLatest && <Box component="span" sx={{ ml: 1, fontSize: '0.72rem', color: T.success, fontWeight: 700 }}>Latest</Box>}
                    {behind && <Box component="span" sx={{ ml: 1, fontSize: '0.72rem', color: T.textMuted, fontWeight: 600 }}>{behind}</Box>}
                  </Typography>
                  <Typography sx={{ fontSize: '0.8rem', color: T.textMuted, fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>
                    {v.devices} ({share}%)
                  </Typography>
                </Box>
                <Box
                  role="meter"
                  aria-label={`${v.versionName ? `v${v.versionName}` : 'Not reported'} share`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={share}
                  sx={{ height: 8, borderRadius: 999, bgcolor: S.inset, overflow: 'hidden' }}
                >
                  <Box sx={{ width: `${share}%`, height: '100%', borderRadius: 999, bgcolor: isLatest ? T.teal : T.textFaint }} />
                </Box>
              </Box>
            );
          })}
        </Box>
      )}
    </SectionCard>
  );
}
