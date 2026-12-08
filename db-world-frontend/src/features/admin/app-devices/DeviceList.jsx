import { useMemo, useState } from 'react';
import {
  Box, InputAdornment, TextField, ToggleButton, ToggleButtonGroup, Typography, useMediaQuery, useTheme,
} from '@mui/material';
import PhoneAndroidRounded from '@mui/icons-material/PhoneAndroidRounded';
import SearchRounded from '@mui/icons-material/SearchRounded';
import NotificationsActiveRounded from '@mui/icons-material/NotificationsActiveRounded';
import NotificationsOffRounded from '@mui/icons-material/NotificationsOffRounded';

import { useT } from '@shared/theme';
import { AdminDataTable, EmptyState, SectionCard, TableSkeleton, adminSurface } from '@features/admin/adminUi';

import {
  STATUS_FILTERS, StatusChip, deviceLabel, lagText, relativeTime, shortBundle, userLabel,
} from './appDeviceFormat';

const STATUS_ORDER = { REQUIRED: 0, BEHIND: 1, UNKNOWN: 2, LATEST: 3 };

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

function DeviceCard({ T, S, row }) {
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
      </Box>
      <Typography sx={{ fontSize: '0.72rem', color: T.textFaint }}>Last seen {relativeTime(row.lastSeenAt)}</Typography>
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

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return devices
      .filter((d) => status === 'ALL' || d.status === status)
      .filter((d) => !q || [userLabel(d), d.email, deviceLabel(d), d.versionName]
        .some((v) => v && String(v).toLowerCase().includes(q)))
      .sort((a, b) => (STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9)
        || Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt));
  }, [devices, status, query]);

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
    { field: 'pushReachable', headerName: 'Push', width: 130, renderCell: ({ row }) => <PushState T={T} row={row} /> },
    {
      field: 'lastSeenAt', headerName: 'Last seen', width: 130,
      valueGetter: (v) => Date.parse(v) || 0,
      renderCell: ({ row }) => <Typography sx={{ fontSize: '0.8rem', color: T.textMuted }}>{relativeTime(row.lastSeenAt)}</Typography>,
    },
  ], [T]);

  const filters = (
    <Box sx={{ display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, gap: 1.25, alignItems: { xs: 'stretch', sm: 'center' }, justifyContent: 'space-between', mb: 2 }}>
      <ToggleButtonGroup
        value={status}
        exclusive
        size="small"
        onChange={(_, v) => v && setStatus(v)}
        aria-label="Filter by update status"
        sx={{ flexWrap: 'wrap', '& .MuiToggleButton-root': { textTransform: 'none', fontWeight: 700, minHeight: 40, px: 1.75, color: T.textMuted, borderColor: S.border },
          '& .Mui-selected': { color: `${T.teal} !important`, bgcolor: `${T.tealBg} !important` } }}
      >
        {STATUS_FILTERS.map((f) => <ToggleButton key={f.value} value={f.value}>{f.label}</ToggleButton>)}
      </ToggleButtonGroup>
      <TextField
        size="small"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search user, device or version"
        inputProps={{ 'aria-label': 'Search devices' }}
        InputProps={{ startAdornment: <InputAdornment position="start"><SearchRounded sx={{ fontSize: 18, color: T.textFaint }} /></InputAdornment> }}
        sx={{ width: { xs: '100%', sm: 300 }, '& .MuiInputBase-root': { minHeight: 40 } }}
      />
    </Box>
  );

  if (isMobile) {
    return (
      <SectionCard title={`Devices (${rows.length})`} icon={PhoneAndroidRounded} flushMobile padding={false}>
        <Box sx={{ p: { xs: 0, md: 2.5 }, pt: { xs: 1.5, md: 2.5 } }}>
          {filters}
          {loading ? <TableSkeleton rows={4} height={140} /> : rows.length === 0 ? (
            <EmptyState icon={PhoneAndroidRounded} title="No matching devices" message={devices.length ? 'Try another filter.' : 'Installs appear here after they open the app once.'} />
          ) : (
            <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: 1.25 }}>
              {rows.map((row) => <DeviceCard key={row.installId} T={T} S={S} row={row} />)}
            </Box>
          )}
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
        rowHeight={60}
        height={620}
        emptyIcon={PhoneAndroidRounded}
        emptyTitle="No matching devices"
        emptyMessage={devices.length ? 'Try another filter.' : 'Installs appear here after they open the app once.'}
      />
    </SectionCard>
  );
}
