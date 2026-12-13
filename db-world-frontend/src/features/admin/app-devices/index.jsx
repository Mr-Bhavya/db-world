import { useState } from 'react';
import { Box, Typography } from '@mui/material';
import PhoneAndroidRounded from '@mui/icons-material/PhoneAndroidRounded';
import UpdateRounded from '@mui/icons-material/UpdateRounded';
import ErrorRounded from '@mui/icons-material/ErrorRounded';
import NotificationsActiveRounded from '@mui/icons-material/NotificationsActiveRounded';
import SettingsBackupRestoreRounded from '@mui/icons-material/SettingsBackupRestoreRounded';
import CampaignRounded from '@mui/icons-material/CampaignRounded';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { notify } from '@shared/notify';
import { useT } from '@shared/theme';
import {
  AdminActionButton, AdminConfirmDialog, AdminPage, ErrorState, SectionCard, StatCard, StatGrid, adminSurface,
} from '@features/admin/adminUi';

import { getAppDeviceSummary, getAppDevices, remindAppUpdate } from '../api/adminApi';
import DeviceList from './DeviceList';
import RolloutCard from './RolloutCard';
import VersionBreakdown from './VersionBreakdown';
import ApkReleasePolicy from './ApkReleasePolicy';
import FleetHealth from './FleetHealth';
import DiagnosticsPanel from './DiagnosticsPanel';
import ReleaseHistory from './ReleaseHistory';

const REMIND_COPY = {
  BEHIND: {
    title: 'Remind every outdated device?',
    message: 'Sends an "update available" notification to each install that is behind the latest release and has notifications on.',
  },
  REQUIRED: {
    title: 'Remind devices that must update?',
    message: 'Sends an "update required" notification only to installs below the minimum supported version.',
  },
};

function AdoptionLead({ T, S, summary, loading }) {
  const active = summary?.activeDevices ?? 0;
  const onLatest = summary?.latestCount ?? 0;
  const share = active ? Math.round((onLatest / active) * 100) : 0;
  const latest = summary?.latest;
  return (
    <SectionCard title="Adoption" icon={PhoneAndroidRounded} sx={{ height: '100%' }}>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1.25, flexWrap: 'wrap' }}>
          <Typography sx={{ fontSize: 'clamp(2.6rem, 9vw, 3.6rem)', fontWeight: 800, lineHeight: 1, letterSpacing: '-0.03em', color: T.text, fontVariantNumeric: 'tabular-nums' }}>
            {loading ? '--' : `${share}%`}
          </Typography>
          <Typography sx={{ fontSize: '0.95rem', color: T.textMuted, fontWeight: 600 }}>
            on the latest version
          </Typography>
        </Box>
        <Typography sx={{ fontSize: '0.88rem', color: T.textMuted, maxWidth: '52ch', lineHeight: 1.55 }}>
          {latest
            ? `${onLatest} of ${active} devices active in the last ${summary.activeDays} days run v${latest.versionName}${latest.publishedAt ? `, released ${new Date(latest.publishedAt).toLocaleDateString()}` : ''}.`
            : 'The latest release could not be read from the configured APK manifest, so versions cannot be compared yet.'}
        </Typography>
        <Box role="meter" aria-label="Devices on the latest version" aria-valuemin={0} aria-valuemax={100} aria-valuenow={share}
          sx={{ height: 10, borderRadius: 999, bgcolor: S.inset, overflow: 'hidden' }}>
          <Box sx={{ width: `${share}%`, height: '100%', bgcolor: T.teal, borderRadius: 999 }} />
        </Box>
        {latest?.releaseAudience?.toLowerCase() === 'admin' && (
          <Typography sx={{ fontSize: '0.78rem', color: T.warning, fontWeight: 600 }}>
            The latest release is limited to admins, so only admin devices are offered it.
          </Typography>
        )}
      </Box>
    </SectionCard>
  );
}

/** Admin view of Android installs: version adoption, update reminders and the live bundle rollout. */
export default function AppDevicesPage() {
  const T = useT();
  const S = adminSurface(T);
  const qc = useQueryClient();
  const [remindScope, setRemindScope] = useState(null);

  const summaryQuery = useQuery({ queryKey: ['admin', 'app-devices', 'summary'], queryFn: getAppDeviceSummary, staleTime: 30_000 });
  const listQuery = useQuery({ queryKey: ['admin', 'app-devices', 'list'], queryFn: getAppDevices, staleTime: 30_000 });
  const summary = summaryQuery.data;

  const { mutate: remind, isPending: reminding } = useMutation({
    mutationFn: remindAppUpdate,
    onSuccess: (r) => {
      setRemindScope(null);
      notify.success(r?.pushTokens
        ? `Reminder sent to ${r.devices} ${r.devices === 1 ? 'device' : 'devices'}`
        : 'No outdated device has notifications on, so nothing was sent');
    },
    onError: (e) => notify.error(e?.response?.data?.message || e?.message || 'Could not send the reminder'),
  });

  const refresh = () => qc.invalidateQueries({ queryKey: ['admin'] });
  const refreshing = summaryQuery.isFetching || listQuery.isFetching;
  const behind = summary?.behindCount ?? 0;
  const required = summary?.requiredCount ?? 0;

  const actions = (
    <>
      <AdminActionButton variant="secondary" icon={CampaignRounded} onClick={() => setRemindScope('BEHIND')} disabled={!behind && !required}>
        Remind outdated
      </AdminActionButton>
      <AdminActionButton icon={ErrorRounded} onClick={() => setRemindScope('REQUIRED')} disabled={!required}>
        Remind required
      </AdminActionButton>
    </>
  );

  return (
    <AdminPage
      title="Android Release Center"
      subtitle="APK releases, live bundles, rollout controls and device health"
      icon={PhoneAndroidRounded}
      actions={actions}
      onRefresh={refresh}
      refreshing={refreshing}
    >
      {summaryQuery.error ? (
        <SectionCard><ErrorState message="Could not load device adoption." onRetry={refresh} /></SectionCard>
      ) : (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: { xs: 2, md: 2.5 } }}>
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: '3fr 2fr' }, gap: { xs: 2, md: 2.5 } }}>
            <AdoptionLead T={T} S={S} summary={summary} loading={summaryQuery.isLoading} />
            <RolloutCard summary={summary} loading={summaryQuery.isLoading} />
          </Box>

          <StatGrid min={170}>
            <StatCard index={0} icon={UpdateRounded} accent={T.warning} label="Update available" value={behind} sub="Older, still supported" loading={summaryQuery.isLoading} />
            <StatCard index={1} icon={ErrorRounded} accent={T.error} label="Update required" value={required} sub="Below the minimum version" loading={summaryQuery.isLoading} />
            <StatCard index={2} icon={NotificationsActiveRounded} label="Reachable by push" value={summary?.pushReachable} sub="Outdated with notifications on" loading={summaryQuery.isLoading} />
            <StatCard index={3} icon={SettingsBackupRestoreRounded} accent={T.error} label="Bundle rollbacks" value={summary?.rollbackCount} sub="Live updates that failed to start" loading={summaryQuery.isLoading} />
          </StatGrid>

          <FleetHealth summary={summary} loading={summaryQuery.isLoading} />

          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', xl: '3fr 2fr' }, gap: { xs: 2, md: 2.5 }, alignItems: 'start' }}>
            <ApkReleasePolicy latest={summary?.latest} />
            <VersionBreakdown summary={summary} />
          </Box>

          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: '1fr 1fr' }, gap: { xs: 2, md: 2.5 }, alignItems: 'start' }}>
            <DiagnosticsPanel />
            <ReleaseHistory />
          </Box>

          <DeviceList devices={listQuery.data ?? []} loading={listQuery.isLoading} error={listQuery.error ? 'Could not load devices' : null} onRetry={() => listQuery.refetch()} />
        </Box>
      )}

      <AdminConfirmDialog
        open={Boolean(remindScope)}
        title={remindScope ? REMIND_COPY[remindScope].title : ''}
        message={remindScope ? REMIND_COPY[remindScope].message : ''}
        confirmLabel="Send reminder"
        danger={false}
        loading={reminding}
        onConfirm={() => remind(remindScope)}
        onClose={() => !reminding && setRemindScope(null)}
      />
    </AdminPage>
  );
}
