import { useMemo, useState } from 'react';
import {
  Box, Button, Chip, IconButton, InputAdornment, TextField, ToggleButton, ToggleButtonGroup, Tooltip, Typography,
  useMediaQuery, useTheme,
} from '@mui/material';
import PhoneAndroidRounded from '@mui/icons-material/PhoneAndroidRounded';
import SearchRounded from '@mui/icons-material/SearchRounded';
import NotificationsActiveRounded from '@mui/icons-material/NotificationsActiveRounded';
import NotificationsOffRounded from '@mui/icons-material/NotificationsOffRounded';
import ChevronRightRounded from '@mui/icons-material/ChevronRightRounded';

import { useT } from '@shared/theme';
import { AdminDataTable, EmptyState, ErrorState, SectionCard, TableSkeleton, adminSurface } from '@features/admin/adminUi';

import {
  STATUS_FILTERS, StatusChip, deviceLabel, lagText, relativeTime, shortBundle, userLabel,
} from './appDeviceFormat';
import DeviceDetailDrawer from './DeviceDetailDrawer';

const STATUS_ORDER = { REQUIRED: 0, BEHIND: 1, UNKNOWN: 2, LATEST: 3 };
const WEEK = 7 * 24 * 60 * 60 * 1000;

function PushState({ T, row }) {
  const on = row.pushReachable;
  const Icon = on ? NotificationsActiveRounded : NotificationsOffRounded;
  const label = on ? 'Reachable' : row.pushPermission === 'denied' ? 'Blocked' : 'No token';
  return (
    <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, color: on ? T.text : T.textMuted }}>
      <Icon sx={{ fontSize: 16, color: on ? T.teal : T.textFaint }} aria-hidden />
      <Typography component="span" sx={{ fontSize: '0.8rem', color: 'inherit' }}>{label}</Typography>
    </Box>
  );
}

function BundleText({ T, row }) {
  return (
    <Box component="span" sx={{ display: 'inline-flex', flexDirection: 'column', minWidth: 0 }}>
      <Typography component="span" sx={{ fontSize: '0.8rem', fontFamily: row.bundleId ? 'monospace' : 'inherit', color: T.text }}>
        {shortBundle(row.bundleId)}{row.onPublishedBundle ? ' (published)' : ''}
      </Typography>
      {row.rollbackBundleId && (
        <Typography component="span" sx={{ fontSize: '0.7rem', color: T.error }}>
          Rolled back {shortBundle(row.rollbackBundleId)}
        </Typography>
      )}
    </Box>
  );
}

function DeviceCard({ T, S, row, onOpen }) {
  return (
    <Box component="li" sx={{ p: 1.75, borderRadius: 3, bgcolor: S.card, border: `1px solid ${S.border}`, display: 'flex', flexDirection: 'column', gap: 1 }}>
      <Box sx={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 1 }}>
        <Box sx={{ minWidth: 0 }}>
          <Typography sx={{ fontWeight: 700, color: T.text, fontSize: '0.92rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {userLabel(row)}
          </Typography>
          <Typography sx={{ fontSize: '0.76rem', color: T.textMuted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {deviceLabel(row)}
          </Typography>
        </Box>
        <StatusChip T={T} status={row.status} />
      </Box>
      <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1, rowGap: 0.75 }}>
        <Field T={T} label="Version">{row.versionName ? `v${row.versionName}` : 'Not reported'}</Field>
        <Field T={T} label="Behind">{lagText(row)}</Field>
        <Field T={T} label="Bundle"><BundleText T={T} row={row} /></Field>
        <Field T={T} label="Push"><PushState T={T} row={row} /></Field>
        <Field T={T} label="Frontend">{row.frontendSource ? String(row.frontendSource).toUpperCase() : 'Not reported'}</Field>
        <Field T={T} label="WebView">{row.webViewVersion || 'Not reported'}</Field>
      </Box>
      {row.lastUpdateError && (
        <Chip label="Recent update error" color="error" size="small" sx={{ alignSelf: 'flex-start', fontWeight: 700, fontSize: '0.68rem' }} />
      )}
      <Typography sx={{ fontSize: '0.72rem', color: T.textFaint }}>Last seen {relativeTime(row.lastSeenAt)}</Typography>
      <Button
        onClick={() => onOpen(row)}
        endIcon={<ChevronRightRounded />}
        aria-label={`View details for ${userLabel(row)}`}
        sx={{ alignSelf: 'flex-start', minHeight: 44, ml: -1, textTransform: 'none', color: T.teal, fontWeight: 700 }}
      >
        View install details
      </Button>
    </Box>
  );
}

function Field({ T, label, children }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography sx={{ fontSize: '0.68rem', color: T.textFaint, fontWeight: 600 }}>{label}</Typography>
      <Box sx={{ fontSize: '0.8rem', color: T.text, overflow: 'hidden', textOverflow: 'ellipsis' }}>{children}</Box>
    </Box>
  );
}

/** Every install seen in the last 90 days: who, which version, how far behind, and whether a reminder can reach it. */
export default function DeviceList({ devices = [], loading, error, onRetry }) {
  const T = useT();
  const S = adminSurface(T);
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('md'));
  const [status, setStatus] = useState('ALL');
  const [query, setQuery] = useState('');
  const [push, setPush] = useState('ALL');
  const [bundle, setBundle] = useState('ALL');
  const [activity, setActivity] = useState('ALL');
  const [runtime, setRuntime] = useState('ALL');
  const [selected, setSelected] = useState(null);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return devices
      .filter((d) => status === 'ALL' || d.status === status)
      .filter((d) => push === 'ALL'
        || (push === 'REACHABLE' && d.pushReachable)
        || (push === 'BLOCKED' && d.pushPermission === 'denied'))
      .filter((d) => bundle === 'ALL'
        || (bundle === 'PUBLISHED' && d.onPublishedBundle)
        || (bundle === 'ROLLBACK' && Boolean(d.rollbackBundleId))
        || (bundle === 'BUILT_IN' && !d.bundleId))
      .filter((d) => {
        if (activity === 'ALL') return true;
        const age = Date.now() - Date.parse(d.lastSeenAt);
        return activity === 'RECENT' ? age <= WEEK : age > WEEK;
      })
      .filter((d) => runtime === 'ALL'
        || (runtime === 'APK' && d.frontendSource === 'apk')
        || (runtime === 'LIVE' && d.frontendSource === 'live')
        || (runtime === 'ERROR' && Boolean(d.lastUpdateError)))
      .filter((d) => !q || [userLabel(d), d.email, deviceLabel(d), d.versionName, d.installId, d.bundleId, d.nextBundleId, d.webViewVersion]
        .some((v) => v && String(v).toLowerCase().includes(q)))
      .sort((a, b) => (STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9)
        || Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt));
  }, [devices, status, query, push, bundle, activity, runtime]);

  const columns = useMemo(() => [
    {
      field: 'user', headerName: 'User', flex: 1.3, minWidth: 180, sortable: false,
      renderCell: ({ row }) => (
        <Box sx={{ minWidth: 0, lineHeight: 1.3 }}>
          <Typography sx={{ fontSize: '0.84rem', fontWeight: 700, color: T.text, overflow: 'hidden', textOverflow: 'ellipsis' }}>{userLabel(row)}</Typography>
          {row.email && <Typography sx={{ fontSize: '0.72rem', color: T.textMuted, overflow: 'hidden', textOverflow: 'ellipsis' }}>{row.email}</Typography>}
        </Box>
      ),
    },
    { field: 'versionName', headerName: 'Version', width: 110, valueGetter: (v) => (v ? `v${v}` : 'Not reported') },
    { field: 'status', headerName: 'Status', width: 170, renderCell: ({ row }) => <StatusChip T={T} status={row.status} /> },
    {
      field: 'releasesBehind', headerName: 'Behind', flex: 1, minWidth: 170,
      renderCell: ({ row }) => <Typography sx={{ fontSize: '0.8rem', color: T.text }}>{lagText(row)}</Typography>,
    },
    { field: 'bundleId', headerName: 'Bundle', width: 170, sortable: false, renderCell: ({ row }) => <BundleText T={T} row={row} /> },
    {
      field: 'device', headerName: 'Device', flex: 1.1, minWidth: 180, sortable: false,
      renderCell: ({ row }) => <Typography sx={{ fontSize: '0.8rem', color: T.textMuted, overflow: 'hidden', textOverflow: 'ellipsis' }}>{deviceLabel(row)}</Typography>,
    },
    {
      field: 'frontendSource', headerName: 'Runtime', width: 130, sortable: false,
      renderCell: ({ row }) => (
        <Box sx={{ minWidth: 0, lineHeight: 1.3 }}>
          <Typography sx={{ fontSize: '0.8rem', fontWeight: 700, color: row.lastUpdateError ? T.error : T.text }}>
            {row.frontendSource ? String(row.frontendSource).toUpperCase() : 'Unknown'}
          </Typography>
          <Typography sx={{ fontSize: '0.68rem', color: T.textFaint, overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {row.lastUpdateError ? 'Update error' : row.webViewVersion || 'WebView unknown'}
          </Typography>
        </Box>
      ),
    },
    { field: 'pushReachable', headerName: 'Push', width: 130, renderCell: ({ row }) => <PushState T={T} row={row} /> },
    {
      field: 'lastSeenAt', headerName: 'Last seen', width: 130,
      valueGetter: (v) => Date.parse(v) || 0,
      renderCell: ({ row }) => <Typography sx={{ fontSize: '0.8rem', color: T.textMuted }}>{relativeTime(row.lastSeenAt)}</Typography>,
    },
    {
      field: 'actions', headerName: '', width: 64, sortable: false, filterable: false, disableColumnMenu: true,
      renderCell: ({ row }) => (
        <Tooltip title="View install details">
          <IconButton
            size="small"
            aria-label={`View details for ${userLabel(row)}`}
            onClick={(event) => { event.stopPropagation(); setSelected(row); }}
            sx={{ minWidth: 44, minHeight: 44, color: T.textMuted, '&:hover': { color: T.teal, bgcolor: T.tealBg } }}
          >
            <ChevronRightRounded sx={{ fontSize: 19 }} />
          </IconButton>
        </Tooltip>
      ),
    },
  ], [T]);

  const filters = (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25, mb: 2 }}>
      <Box sx={{ display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, gap: 1.25, alignItems: { xs: 'stretch', sm: 'center' }, justifyContent: 'space-between' }}>
        <ToggleButtonGroup
          value={status}
          exclusive
          size="small"
          onChange={(_, v) => v && setStatus(v)}
          aria-label="Filter by update status"
          sx={{ flexWrap: 'wrap', '& .MuiToggleButton-root': { textTransform: 'none', fontWeight: 700, minHeight: 44, px: 1.75, color: T.textMuted, borderColor: S.border },
            '& .Mui-selected': { color: `${T.teal} !important`, bgcolor: `${T.tealBg} !important` } }}
        >
          {STATUS_FILTERS.map((f) => <ToggleButton key={f.value} value={f.value}>{f.label}</ToggleButton>)}
        </ToggleButtonGroup>
        <TextField
          size="small"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search user, device, bundle or version"
          inputProps={{ 'aria-label': 'Search devices' }}
          InputProps={{ startAdornment: <InputAdornment position="start"><SearchRounded sx={{ fontSize: 18, color: T.textFaint }} /></InputAdornment> }}
          sx={{ width: { xs: '100%', sm: 330 }, '& .MuiInputBase-root': { minHeight: 44 } }}
        />
      </Box>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75, alignItems: 'center' }}>
        <Chip label={`Push: ${push === 'ALL' ? 'any' : push.toLowerCase()}`} size="small"
          onClick={() => setPush(push === 'ALL' ? 'REACHABLE' : push === 'REACHABLE' ? 'BLOCKED' : 'ALL')}
          aria-label={`Push filter: ${push}. Activate to change.`}
          variant={push === 'ALL' ? 'outlined' : 'filled'}
          sx={{ minHeight: 44, cursor: 'pointer', color: push === 'ALL' ? T.textMuted : T.teal, bgcolor: push === 'ALL' ? 'transparent' : T.tealBg, borderColor: S.border }} />
        <Chip label={`Bundle: ${bundle === 'ALL' ? 'any' : bundle.replace('_', ' ').toLowerCase()}`} size="small"
          onClick={() => setBundle(bundle === 'ALL' ? 'PUBLISHED' : bundle === 'PUBLISHED' ? 'ROLLBACK' : bundle === 'ROLLBACK' ? 'BUILT_IN' : 'ALL')}
          aria-label={`Bundle filter: ${bundle}. Activate to change.`}
          variant={bundle === 'ALL' ? 'outlined' : 'filled'}
          sx={{ minHeight: 44, cursor: 'pointer', color: bundle === 'ALL' ? T.textMuted : T.teal, bgcolor: bundle === 'ALL' ? 'transparent' : T.tealBg, borderColor: S.border }} />
        <Chip label={`Activity: ${activity === 'ALL' ? 'any time' : activity === 'RECENT' ? 'last 7 days' : 'over 7 days'}`} size="small"
          onClick={() => setActivity(activity === 'ALL' ? 'RECENT' : activity === 'RECENT' ? 'STALE' : 'ALL')}
          aria-label={`Activity filter: ${activity}. Activate to change.`}
          variant={activity === 'ALL' ? 'outlined' : 'filled'}
          sx={{ minHeight: 44, cursor: 'pointer', color: activity === 'ALL' ? T.textMuted : T.teal, bgcolor: activity === 'ALL' ? 'transparent' : T.tealBg, borderColor: S.border }} />
        <Chip label={`Runtime: ${runtime === 'ALL' ? 'any' : runtime.toLowerCase()}`} size="small"
          onClick={() => setRuntime(runtime === 'ALL' ? 'APK' : runtime === 'APK' ? 'LIVE' : runtime === 'LIVE' ? 'ERROR' : 'ALL')}
          aria-label={`Runtime filter: ${runtime}. Activate to change.`}
          variant={runtime === 'ALL' ? 'outlined' : 'filled'}
          sx={{ minHeight: 44, cursor: 'pointer', color: runtime === 'ALL' ? T.textMuted : T.teal, bgcolor: runtime === 'ALL' ? 'transparent' : T.tealBg, borderColor: S.border }} />
      </Box>
    </Box>
  );

  if (isMobile) {
    return (
      <SectionCard title={`Devices (${rows.length})`} icon={PhoneAndroidRounded} flushMobile padding={false}>
        <Box sx={{ p: { xs: 0, md: 2.5 }, pt: { xs: 1.5, md: 2.5 } }}>
          {filters}
          {error ? <ErrorState message={error} onRetry={onRetry} /> : loading ? <TableSkeleton rows={4} height={140} /> : rows.length === 0 ? (
            <EmptyState icon={PhoneAndroidRounded} title="No matching devices" message={devices.length ? 'Try another filter.' : 'Installs appear here after they open the app once.'} />
          ) : (
            <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: 1.25 }}>
              {rows.map((row) => <DeviceCard key={row.installId} T={T} S={S} row={row} onOpen={setSelected} />)}
            </Box>
          )}
          <DeviceDetailDrawer device={selected} open={Boolean(selected)} onClose={() => setSelected(null)} />
        </Box>
      </SectionCard>
    );
  }

  return (
    <SectionCard title={`Devices (${rows.length})`} icon={PhoneAndroidRounded}>
      {filters}
      <AdminDataTable
        rows={rows}
        columns={columns}
        loading={loading}
        error={error}
        onRetry={onRetry}
        getRowId={(r) => r.installId}
        onRowClick={({ row }) => setSelected(row)}
        rowHeight={60}
        height={620}
        emptyIcon={PhoneAndroidRounded}
        emptyTitle="No matching devices"
        emptyMessage={devices.length ? 'Try another filter.' : 'Installs appear here after they open the app once.'}
      />
      <DeviceDetailDrawer device={selected} open={Boolean(selected)} onClose={() => setSelected(null)} />
    </SectionCard>
  );
}
