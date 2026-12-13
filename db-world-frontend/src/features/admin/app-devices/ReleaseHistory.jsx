import { Alert, Box, Button, Chip, Typography } from '@mui/material';
import HistoryRounded from '@mui/icons-material/HistoryRounded';
import PolicyRounded from '@mui/icons-material/PolicyRounded';
import RocketLaunchRounded from '@mui/icons-material/RocketLaunchRounded';
import BlockRounded from '@mui/icons-material/BlockRounded';
import CampaignRounded from '@mui/icons-material/CampaignRounded';
import { useInfiniteQuery } from '@tanstack/react-query';

import { useT } from '@shared/theme';
import { EmptyState, ErrorState, SectionCard, adminSurface } from '@features/admin/adminUi';

import { getAppReleaseHistory } from '../api/adminApi';
import { fullDateTime, shortBundle, unavailableMessage } from './appDeviceFormat';

function historyIcon(item) {
  const text = String(item.action || item.type || item.event || '').toLowerCase();
  if (text.includes('withdraw') || text.includes('rollback')) return BlockRounded;
  if (text.includes('rollout') || text.includes('bundle')) return RocketLaunchRounded;
  if (text.includes('remind') || text.includes('notify')) return CampaignRounded;
  return PolicyRounded;
}

function historyLabel(item) {
  return item.title || item.action || item.event || item.type || 'Release change';
}

function summarizeChange(before, after) {
  const parse = (value) => {
    if (value == null) return {};
    if (typeof value === 'object') return value;
    try { return JSON.parse(value); } catch { return {}; }
  };
  const oldValue = parse(before);
  const newValue = parse(after);
  const keys = [...new Set([...Object.keys(oldValue), ...Object.keys(newValue)])]
    .filter((key) => !['createdAt', 'createdBy', 'updatedAt', 'updatedBy', 'action'].includes(key));
  const changed = keys.filter((key) => JSON.stringify(oldValue[key]) !== JSON.stringify(newValue[key]));
  return changed.slice(0, 4).map((key) => {
    const label = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/^./, (letter) => letter.toUpperCase());
    const from = oldValue[key] == null ? 'not set' : String(oldValue[key]);
    const to = newValue[key] == null ? 'not set' : String(newValue[key]);
    return `${label}: ${from} to ${to}`;
  });
}

export default function ReleaseHistory() {
  const T = useT();
  const S = adminSurface(T);
  const query = useInfiniteQuery({
    queryKey: ['admin', 'app-devices', 'history'],
    queryFn: ({ pageParam }) => getAppReleaseHistory(pageParam),
    initialPageParam: null,
    getNextPageParam: (lastPage) => lastPage?.nextCursor ?? undefined,
    staleTime: 30_000,
    retry: false,
  });
  const pages = query.data?.pages ?? [];
  const items = pages.flatMap((page) => page?.items ?? []);
  const unavailable = [404, 405].includes(query.error?.response?.status);

  return (
    <SectionCard title="Release history" icon={HistoryRounded}>
      {query.isError && !unavailable ? (
        <ErrorState message={unavailableMessage(query.error, 'Release history')} onRetry={() => query.refetch()} />
      ) : unavailable ? (
        <Alert severity="info" sx={{ borderRadius: 2 }}>
          <Typography sx={{ fontWeight: 700, fontSize: '0.86rem' }}>Release history unavailable</Typography>
          <Typography sx={{ mt: 0.35, fontSize: '0.8rem' }}>
            Audit records will appear here when the history endpoint is available.
          </Typography>
        </Alert>
      ) : query.isLoading ? (
        <Typography sx={{ color: T.textMuted, fontSize: '0.82rem' }}>Loading audit history...</Typography>
      ) : items.length === 0 ? (
        <EmptyState icon={HistoryRounded} title="No release changes yet" message="Rollout, policy and withdrawal actions will be recorded here." />
      ) : (
        <Box>
          <Box component="ol" sx={{ m: 0, p: 0, listStyle: 'none', display: 'flex', flexDirection: 'column' }}>
            {items.map((item, index) => {
              const Icon = historyIcon(item);
              const actor = item.actor || item.updatedBy || item.withdrawnBy || item.createdBy;
              const target = item.versionName ? `v${item.versionName}`
                : item.versionCode ? `Version code ${item.versionCode}`
                  : item.bundleId ? shortBundle(item.bundleId)
                    : item.targetType === 'LIVE_BUNDLE' ? shortBundle(item.target) : item.target;
              return (
                <Box component="li" key={item.id ?? `${historyLabel(item)}-${item.createdAt ?? item.timestamp ?? index}`}
                  sx={{ position: 'relative', display: 'flex', gap: 1.25, pb: index === items.length - 1 ? 0 : 1.75 }}>
                  {index !== items.length - 1 && (
                    <Box aria-hidden sx={{ position: 'absolute', left: 15, top: 32, bottom: 0, width: 1, bgcolor: S.border }} />
                  )}
                  <Box sx={{ zIndex: 1, width: 31, height: 31, flexShrink: 0, display: 'grid', placeItems: 'center', borderRadius: 2, bgcolor: T.tealBg, color: T.teal, border: `1px solid ${S.border}` }}>
                    <Icon sx={{ fontSize: 16 }} />
                  </Box>
                  <Box sx={{ minWidth: 0, pt: 0.25, flex: 1 }}>
                    <Box sx={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 1, flexWrap: 'wrap' }}>
                      <Typography sx={{ fontSize: '0.8rem', fontWeight: 700, color: T.text }}>{historyLabel(item)}</Typography>
                      <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                        {target && <Chip size="small" label={target} sx={{ height: 22, fontSize: '0.66rem', color: T.textMuted, bgcolor: S.inset }} />}
                        {item.outcome && (
                          <Chip
                            size="small"
                            label={item.outcome === 'SUCCEEDED' ? 'Completed' : item.outcome}
                            sx={{
                              height: 22, fontSize: '0.66rem',
                              color: item.outcome === 'SUCCEEDED' ? T.success : T.error,
                              bgcolor: item.outcome === 'SUCCEEDED' ? T.successBg : T.errorBg,
                            }}
                          />
                        )}
                      </Box>
                    </Box>
                    {(item.message || item.reason) && (
                      <Typography sx={{ mt: 0.25, fontSize: '0.76rem', color: T.textMuted, lineHeight: 1.5 }}>{item.message || item.reason}</Typography>
                    )}
                    {summarizeChange(item.before ?? item.beforeState, item.after ?? item.afterState).map((change) => (
                      <Typography key={change} sx={{ mt: 0.2, fontSize: '0.72rem', color: T.textMuted }}>
                        {change}
                      </Typography>
                    ))}
                    <Typography sx={{ mt: 0.5, fontSize: '0.7rem', color: T.textFaint }}>
                      {fullDateTime(item.createdAt || item.updatedAt || item.occurredAt || item.timestamp)}
                      {actor ? ` by ${actor}` : ''}
                    </Typography>
                  </Box>
                </Box>
              );
            })}
          </Box>
          {query.hasNextPage && (
            <Button onClick={() => query.fetchNextPage()} disabled={query.isFetchingNextPage}
              sx={{ mt: 1.5, minHeight: 44, textTransform: 'none', color: T.teal, fontWeight: 700 }}>
              {query.isFetchingNextPage ? 'Loading...' : 'Load older activity'}
            </Button>
          )}
        </Box>
      )}
    </SectionCard>
  );
}
