import { Alert, Box, Button, Chip, Drawer, IconButton, Skeleton, Tooltip, Typography, useMediaQuery, useTheme } from '@mui/material';
import CloseRounded from '@mui/icons-material/CloseRounded';
import ContentCopyRounded from '@mui/icons-material/ContentCopyRounded';
import PhoneAndroidRounded from '@mui/icons-material/PhoneAndroidRounded';
import RefreshRounded from '@mui/icons-material/RefreshRounded';
import { useQuery } from '@tanstack/react-query';

import { notify } from '@shared/notify';
import { useT } from '@shared/theme';
import { ErrorState, adminSurface } from '@features/admin/adminUi';

import { getAppDeviceDetail } from '../api/adminApi';
import {
  StatusChip, deviceLabel, formatBytes, fullDateTime, lagText, shortBundle, unavailableMessage, userLabel,
} from './appDeviceFormat';

function DetailField({ T, label, children, mono = false }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography sx={{ fontSize: '0.67rem', color: T.textFaint, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
        {label}
      </Typography>
      <Typography sx={{ mt: 0.25, color: T.text, fontSize: '0.82rem', lineHeight: 1.5, fontFamily: mono ? 'monospace' : 'inherit', overflowWrap: 'anywhere' }}>
        {children ?? 'Not reported'}
      </Typography>
    </Box>
  );
}

function listFrom(data) {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.items)) return data.items;
  if (Array.isArray(data?.events)) return data.events;
  return [];
}

export default function DeviceDetailDrawer({ device, open, onClose }) {
  const T = useT();
  const S = adminSurface(T);
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('sm'));
  const installId = device?.installId;
  const query = useQuery({
    queryKey: ['admin', 'app-devices', 'detail', installId],
    queryFn: () => getAppDeviceDetail(installId),
    enabled: Boolean(open && installId),
    staleTime: 30_000,
    retry: false,
  });
  const detailUnavailable = [404, 405].includes(query.error?.response?.status);
  const current = query.data?.device || query.data?.current || query.data?.row || query.data || device || {};
  const history = listFrom(query.data?.history);
  const booleanLabel = (value) => value == null ? 'Not reported' : value ? 'Yes' : 'No';

  const copyId = async () => {
    try {
      await navigator.clipboard.writeText(installId);
      notify.success('Install ID copied');
    } catch {
      notify.error('Could not copy the install ID');
    }
  };

  return (
    <Drawer
      anchor={isMobile ? 'bottom' : 'right'}
      open={open}
      onClose={onClose}
      PaperProps={{
        sx: {
          bgcolor: S.card, color: T.text, backgroundImage: 'none',
          width: isMobile ? '100%' : 'min(32.5rem, 92vw)',
          height: isMobile ? '88dvh' : '100%',
          borderTopLeftRadius: isMobile ? 18 : 0,
          borderTopRightRadius: isMobile ? 18 : 0,
          borderLeft: isMobile ? 'none' : `1px solid ${S.border}`,
          display: 'flex', flexDirection: 'column',
        },
      }}
    >
      {isMobile && <Box sx={{ width: 40, height: 4, borderRadius: 2, bgcolor: S.border, mx: 'auto', mt: 1.25 }} />}
      <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.25, px: 2.25, py: 1.75, borderBottom: `1px solid ${S.border}` }}>
        <Box sx={{ width: 38, height: 38, display: 'grid', placeItems: 'center', flexShrink: 0, borderRadius: 2, bgcolor: T.tealBg, color: T.teal }}>
          <PhoneAndroidRounded sx={{ fontSize: 20 }} />
        </Box>
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Typography sx={{ fontWeight: 800, color: T.text, fontSize: '1rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {userLabel(current)}
          </Typography>
          <Typography sx={{ color: T.textMuted, fontSize: '0.78rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {deviceLabel(current)}
          </Typography>
        </Box>
        <Tooltip title="Refresh details">
          <span>
            <IconButton aria-label="Refresh device details" onClick={() => query.refetch()} disabled={query.isFetching}
              sx={{ color: T.textMuted, minWidth: 44, minHeight: 44 }}>
              <RefreshRounded sx={{ fontSize: 19 }} />
            </IconButton>
          </span>
        </Tooltip>
        <IconButton aria-label="Close device details" onClick={onClose} sx={{ color: T.textMuted, minWidth: 44, minHeight: 44 }}>
          <CloseRounded sx={{ fontSize: 20 }} />
        </IconButton>
      </Box>

      <Box sx={{ p: { xs: 2, sm: 2.5 }, flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 2 }}>
        {query.isLoading ? <Skeleton variant="rounded" height={180} sx={{ bgcolor: S.inset, borderRadius: 2 }} /> : null}
        {query.isError && !detailUnavailable && <ErrorState message={unavailableMessage(query.error, 'Device detail')} onRetry={() => query.refetch()} />}
        {detailUnavailable && (
          <Alert severity="info" sx={{ borderRadius: 2 }}>
            <Typography sx={{ fontWeight: 700, fontSize: '0.84rem' }}>Extended device details unavailable</Typography>
            <Typography sx={{ mt: 0.25, fontSize: '0.78rem' }}>The last check-in is shown below. History and diagnostics are not available on this server yet.</Typography>
          </Alert>
        )}

        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
          <StatusChip T={T} status={current.status} />
          <Chip size="small" label={current.pushReachable ? 'Push reachable' : 'Push unavailable'}
            sx={{ color: current.pushReachable ? T.success : T.textMuted, bgcolor: current.pushReachable ? T.successBg : S.inset }} />
        </Box>

        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', sm: 'repeat(2, minmax(0, 1fr))' }, gap: 2, rowGap: 1.75 }}>
          <DetailField T={T} label="APK version">{current.versionName ? `v${current.versionName}` : 'Not reported'}</DetailField>
          <DetailField T={T} label="Version code">{current.versionCode}</DetailField>
          <DetailField T={T} label="Update state">{lagText(current)}</DetailField>
          <DetailField T={T} label="Android">{current.osVersion ? `Android ${current.osVersion}${current.sdkInt ? `, SDK ${current.sdkInt}` : ''}` : 'Not reported'}</DetailField>
          <DetailField T={T} label="Live bundle" mono>{shortBundle(current.bundleId)}</DetailField>
          <DetailField T={T} label="Rollback from" mono>{current.rollbackBundleId ? shortBundle(current.rollbackBundleId) : 'None'}</DetailField>
          <DetailField T={T} label="First seen">{fullDateTime(current.firstSeenAt)}</DetailField>
          <DetailField T={T} label="Last seen">{fullDateTime(current.lastSeenAt)}</DetailField>
          <DetailField T={T} label="Push permission">{current.pushPermission || 'Not reported'}</DetailField>
          <DetailField T={T} label="User ID">{current.userId ?? 'Signed out'}</DetailField>
          <DetailField T={T} label="Install ID" mono>{installId}</DetailField>
        </Box>

        {current.lastUpdateError && (
          <Alert severity="error" sx={{ borderRadius: 2 }}>
            <Typography sx={{ fontSize: '0.8rem', fontWeight: 700 }}>Last update error</Typography>
            <Typography sx={{ mt: 0.3, fontSize: '0.76rem', overflowWrap: 'anywhere' }}>{current.lastUpdateError}</Typography>
            {current.lastUpdateErrorAt && (
              <Typography sx={{ mt: 0.4, fontSize: '0.7rem' }}>{fullDateTime(current.lastUpdateErrorAt)}</Typography>
            )}
          </Alert>
        )}

        <Box>
          <Typography sx={{ fontSize: '0.78rem', fontWeight: 700, color: T.text, mb: 1.25 }}>Live update runtime</Typography>
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', sm: 'repeat(2, minmax(0, 1fr))' }, gap: 2, rowGap: 1.75 }}>
            <DetailField T={T} label="Frontend source">{current.frontendSource ? current.frontendSource.toUpperCase() : 'Not reported'}</DetailField>
            <DetailField T={T} label="Next bundle" mono>{current.nextBundleId ? shortBundle(current.nextBundleId) : 'None pending'}</DetailField>
          </Box>
          <Box sx={{ mt: 1.5 }}>
            <Typography sx={{ fontSize: '0.67rem', color: T.textFaint, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Downloaded bundles
            </Typography>
            <Box sx={{ mt: 0.75, display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
              {(current.downloadedBundleIds || []).length === 0 ? (
                <Typography sx={{ fontSize: '0.76rem', color: T.textMuted }}>None reported</Typography>
              ) : current.downloadedBundleIds.map((id) => (
                <Chip key={id} size="small" label={shortBundle(id)} sx={{ fontFamily: 'monospace', bgcolor: S.inset, color: T.textMuted }} />
              ))}
            </Box>
          </Box>
          <Box sx={{ mt: 1.25 }}>
            <Typography sx={{ fontSize: '0.67rem', color: T.textFaint, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Blocked bundles
            </Typography>
            <Box sx={{ mt: 0.75, display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
              {(current.blockedBundleIds || []).length === 0 ? (
                <Typography sx={{ fontSize: '0.76rem', color: T.textMuted }}>None reported</Typography>
              ) : current.blockedBundleIds.map((id) => (
                <Chip key={id} size="small" color="error" variant="outlined" label={shortBundle(id)} sx={{ fontFamily: 'monospace' }} />
              ))}
            </Box>
          </Box>
        </Box>

        <Box>
          <Typography sx={{ fontSize: '0.78rem', fontWeight: 700, color: T.text, mb: 1.25 }}>Device capabilities</Typography>
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', sm: 'repeat(2, minmax(0, 1fr))' }, gap: 2, rowGap: 1.75 }}>
            <DetailField T={T} label="WebView">{current.webViewVersion}</DetailField>
            <DetailField T={T} label="WebView package" mono>{current.webViewPackage}</DetailField>
            <DetailField T={T} label="Install permission">{current.installPermission}</DetailField>
            <DetailField T={T} label="Free storage">{formatBytes(current.freeStorageBytes)}</DetailField>
            <DetailField T={T} label="Notifications enabled">{booleanLabel(current.notificationsEnabled)}</DetailField>
            <DetailField T={T} label="Battery saver">{booleanLabel(current.batterySaver)}</DetailField>
            <DetailField T={T} label="Background restricted">{booleanLabel(current.backgroundRestricted)}</DetailField>
          </Box>
          <Box sx={{ mt: 1.5, display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, minmax(0, 1fr))' }, gap: 1 }}>
            {[
              ['Active channel', current.notificationActive],
              ['Completed channel', current.notificationCompleted],
              ['Failed channel', current.notificationFailed],
            ].map(([label, value]) => (
              <Box key={label} sx={{ p: 1.25, borderRadius: 2, bgcolor: S.inset, border: `1px solid ${S.border}` }}>
                <Typography sx={{ fontSize: '0.65rem', color: T.textFaint, fontWeight: 700 }}>{label}</Typography>
                <Typography sx={{ mt: 0.25, fontSize: '0.78rem', color: value === 'enabled' ? T.success : T.textMuted, textTransform: 'capitalize' }}>
                  {value || 'Not reported'}
                </Typography>
              </Box>
            ))}
          </Box>
        </Box>

        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
          <Button variant="outlined" startIcon={<ContentCopyRounded />} onClick={copyId}
            sx={{ minHeight: 44, textTransform: 'none', color: T.textMuted, borderColor: S.border, fontWeight: 700 }}>
            Copy install ID
          </Button>
        </Box>

        {!detailUnavailable && query.data && (
          <>
            <Box>
              <Typography sx={{ fontSize: '0.78rem', fontWeight: 700, color: T.text, mb: 1 }}>Recent device history</Typography>
              {history.length === 0 ? (
                <Typography sx={{ fontSize: '0.76rem', color: T.textMuted }}>No device events were returned.</Typography>
              ) : history.slice(0, 8).map((item, index) => (
                <Box key={item.id ?? `${item.timestamp}-${index}`} sx={{ py: 1, borderBottom: index < Math.min(history.length, 8) - 1 ? `1px solid ${S.divider}` : 'none' }}>
                  <Typography sx={{ fontSize: '0.76rem', fontWeight: 700, color: T.text }}>{item.action || item.event || item.type || 'Check-in'}</Typography>
                  <Typography sx={{ fontSize: '0.72rem', color: T.textMuted, mt: 0.25 }}>{item.message || item.reason || item.detail || item.bundleId || ''}</Typography>
                  <Typography sx={{ fontSize: '0.68rem', color: T.textFaint, mt: 0.25 }}>{fullDateTime(item.timestamp || item.createdAt || item.occurredAt || item.at)}</Typography>
                </Box>
              ))}
            </Box>

          </>
        )}
      </Box>
    </Drawer>
  );
}
