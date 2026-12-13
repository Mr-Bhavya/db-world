import { useEffect, useMemo, useState } from 'react';
import {
  Alert, Box, Button, Chip, TextField, ToggleButton, ToggleButtonGroup, Typography,
} from '@mui/material';
import PolicyRounded from '@mui/icons-material/PolicyRounded';
import PublishRounded from '@mui/icons-material/PublishRounded';
import AdminPanelSettingsRounded from '@mui/icons-material/AdminPanelSettingsRounded';
import RestoreRounded from '@mui/icons-material/RestoreRounded';
import SaveRounded from '@mui/icons-material/SaveRounded';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { notify } from '@shared/notify';
import { useT } from '@shared/theme';
import { AdminActionButton, AdminConfirmDialog, EmptyState, ErrorState, SectionCard, adminSurface } from '@features/admin/adminUi';

import {
  getAppReleasePolicy, promoteAppRelease, restrictAppRelease, restoreAppReleasePolicy, updateAppReleasePolicy,
} from '../api/adminApi';
import { formatBytes, fullDateTime, unavailableMessage } from './appDeviceFormat';

export default function ApkReleasePolicy({ latest }) {
  const T = useT();
  const S = adminSurface(T);
  const qc = useQueryClient();
  const [selectedCode, setSelectedCode] = useState(null);
  const [audience, setAudience] = useState('all');
  const [minimum, setMinimum] = useState('');
  const [reason, setReason] = useState('');
  const [restoreOpen, setRestoreOpen] = useState(false);

  const query = useQuery({
    queryKey: ['admin', 'app-releases', 'policies'],
    queryFn: getAppReleasePolicy,
    staleTime: 30_000,
    retry: false,
  });
  const policies = useMemo(() => (Array.isArray(query.data) ? query.data : []), [query.data]);
  const selectedPolicy = policies.find((p) => Number(p.versionCode) === Number(selectedCode));
  const isLatest = latest && Number(latest.versionCode) === Number(selectedCode);
  const release = isLatest ? latest : null;

  useEffect(() => {
    const latestCode = latest?.versionCode;
    if (latestCode != null && selectedCode == null) setSelectedCode(latestCode);
    else if (selectedCode == null && policies[0]?.versionCode != null) setSelectedCode(policies[0].versionCode);
  }, [latest?.versionCode, policies, selectedCode]);

  useEffect(() => {
    setAudience((isLatest ? latest?.releaseAudience : selectedPolicy?.releaseAudience) || 'all');
    const effectiveMinimum = isLatest ? latest?.minSupportedCode : selectedPolicy?.minSupportedCode;
    setMinimum(effectiveMinimum == null ? '' : String(effectiveMinimum));
  }, [isLatest, latest, selectedPolicy]);

  const refresh = () => {
    query.refetch();
    qc.invalidateQueries({ queryKey: ['admin', 'app-devices', 'summary'] });
  };

  const mutation = useMutation({
    mutationFn: ({ action, versionCode, body }) => {
      if (action === 'promote') return promoteAppRelease(versionCode, body);
      if (action === 'restrict') return restrictAppRelease(versionCode, body);
      if (action === 'restore') return restoreAppReleasePolicy(versionCode, body);
      return updateAppReleasePolicy(versionCode, body);
    },
    onSuccess: (_, variables) => {
      setRestoreOpen(false);
      notify.success(
        variables.action === 'promote' ? 'Release promoted to everyone'
          : variables.action === 'restrict' ? 'Release restricted to admins'
            : variables.action === 'restore' ? 'Manifest policy restored'
              : 'Release policy saved',
      );
      refresh();
    },
    onError: (e) => notify.error(e?.response?.data?.message || e?.message || 'Could not change the release policy'),
  });

  const policyOptions = useMemo(() => {
    const list = policies.map((p) => ({ versionCode: p.versionCode, active: p.active }));
    if (latest?.versionCode != null && !list.some((p) => Number(p.versionCode) === Number(latest.versionCode))) {
      list.unshift({ versionCode: latest.versionCode, active: false });
    }
    return list;
  }, [latest?.versionCode, policies]);

  const parsedMinimum = minimum === '' ? null : Number(minimum);
  const minimumInvalid = minimum !== '' && (!Number.isInteger(parsedMinimum) || parsedMinimum < 0
    || (selectedCode != null && parsedMinimum > Number(selectedCode)));

  if (query.error && [404, 405].includes(query.error?.response?.status)) {
    return (
      <SectionCard title="APK release policy" icon={PolicyRounded}>
        <Alert severity="info" sx={{ borderRadius: 2 }}>
          <Typography sx={{ fontWeight: 700, fontSize: '0.86rem' }}>Release policy controls unavailable</Typography>
          <Typography sx={{ mt: 0.35, fontSize: '0.8rem' }}>
            {latest
              ? `The effective current release is v${latest.versionName} for ${latest.releaseAudience === 'admin' ? 'admins' : 'everyone'}, with minimum version code ${latest.minSupportedCode ?? 0}.`
              : 'The current manifest policy could not be resolved.'}
          </Typography>
        </Alert>
      </SectionCard>
    );
  }

  return (
    <SectionCard title="APK release policy" icon={PolicyRounded}>
      {query.isError ? (
        <ErrorState message={unavailableMessage(query.error, 'Release policy')} onRetry={() => query.refetch()} />
      ) : policyOptions.length === 0 && !query.isLoading ? (
        <EmptyState icon={PolicyRounded} title="No release policy found" message="The current manifest does not expose a version code yet." />
      ) : (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap' }} role="group" aria-label="Choose release version code">
            {policyOptions.map((option) => (
              <Button
                key={option.versionCode}
                size="small"
                onClick={() => setSelectedCode(option.versionCode)}
                aria-pressed={Number(selectedCode) === Number(option.versionCode)}
                variant={Number(selectedCode) === Number(option.versionCode) ? 'contained' : 'outlined'}
                sx={{
                  minHeight: 44, textTransform: 'none', borderColor: S.border,
                  bgcolor: Number(selectedCode) === Number(option.versionCode) ? T.teal : 'transparent',
                  color: Number(selectedCode) === Number(option.versionCode) ? T.actionOnPrimary : T.textMuted,
                }}
              >
                {release && Number(option.versionCode) === Number(latest?.versionCode) ? `v${latest.versionName}` : `Code ${option.versionCode}`}
                {option.active && <Box component="span" sx={{ ml: 0.75, width: 6, height: 6, borderRadius: '50%', bgcolor: T.success }} />}
              </Button>
            ))}
          </Box>

          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'minmax(0, 1fr) minmax(13.75rem, 0.8fr)' }, gap: 2 }}>
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
              <Typography sx={{ fontSize: '0.72rem', color: T.textFaint, fontWeight: 700 }}>Effective audience</Typography>
              <ToggleButtonGroup
                exclusive
                value={audience}
                onChange={(_, value) => value && setAudience(value)}
                aria-label="Release audience"
                sx={{ '& .MuiToggleButton-root': { textTransform: 'none', minHeight: 44, px: 2, color: T.textMuted, borderColor: S.border } }}
              >
                <ToggleButton value="all">Everyone</ToggleButton>
                <ToggleButton value="admin">Admins only</ToggleButton>
              </ToggleButtonGroup>

              <TextField
                label="Minimum version code"
                type="number"
                size="small"
                value={minimum}
                onChange={(e) => setMinimum(e.target.value)}
                error={minimumInvalid}
                helperText={minimumInvalid ? `Enter a whole number from 0 to ${selectedCode}` : 'Devices below this code are forced to update.'}
                inputProps={{ min: 0, max: selectedCode || undefined, step: 1 }}
                sx={{ '& .MuiOutlinedInput-root': { minHeight: 44 } }}
              />
              <TextField
                label="Reason for release change"
                size="small"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                inputProps={{ maxLength: 500 }}
                helperText="Recorded in release history and shown to the next administrator."
                sx={{ '& .MuiOutlinedInput-root': { minHeight: 44 } }}
              />

              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
                <AdminActionButton icon={PublishRounded} onClick={() => mutation.mutate({
                  action: 'promote', versionCode: selectedCode,
                  body: { reason: reason.trim() || 'Promoted to every device' },
                })}
                  disabled={!selectedCode || mutation.isPending} loading={mutation.isPending && mutation.variables?.action === 'promote'}>
                  Promote
                </AdminActionButton>
                <AdminActionButton variant="secondary" icon={AdminPanelSettingsRounded}
                  onClick={() => mutation.mutate({
                    action: 'restrict', versionCode: selectedCode,
                    body: { reason: reason.trim() || 'Restricted to admin devices' },
                  })}
                  disabled={!selectedCode || mutation.isPending} loading={mutation.isPending && mutation.variables?.action === 'restrict'}>
                  Admins only
                </AdminActionButton>
                <AdminActionButton variant="secondary" icon={SaveRounded}
                  onClick={() => mutation.mutate({
                    action: 'save', versionCode: selectedCode,
                    body: {
                      releaseAudience: audience,
                      minSupportedCode: parsedMinimum,
                      reason: reason.trim() || 'Updated from Android Release Center',
                    },
                  })}
                  disabled={!selectedCode || minimumInvalid || mutation.isPending}
                  loading={mutation.isPending && mutation.variables?.action === 'save'}>
                  Save policy
                </AdminActionButton>
              </Box>
            </Box>

            <Box sx={{ p: 1.5, borderRadius: 2, bgcolor: S.inset, border: `1px solid ${S.border}` }}>
              <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
                <Typography sx={{ fontSize: '0.78rem', fontWeight: 700, color: T.text }}>
                  Version code {selectedCode ?? 'unknown'}
                </Typography>
                <Chip
                  size="small"
                  label={selectedPolicy?.active === false ? 'Manifest default' : selectedPolicy ? 'Override' : 'Manifest default'}
                  sx={{ color: selectedPolicy?.active ? T.warning : T.textMuted, bgcolor: selectedPolicy?.active ? T.warningBg : S.card }}
                />
              </Box>
              <Typography sx={{ mt: 1, fontSize: '0.76rem', color: T.textMuted, lineHeight: 1.55 }}>
                {release
                  ? `Published ${fullDateTime(release.publishedAt)}. The manifest currently offers ${release.releaseAudience === 'admin' ? 'admin devices only' : 'all devices'} and enforces code ${release.minSupportedCode ?? 0}.`
                  : 'Only policy override data is available for this historical version.'}
              </Typography>
              {release && (
                <Box sx={{ mt: 1.25, display: 'grid', gap: 0.75 }}>
                  <Typography sx={{ fontSize: '0.74rem', color: T.textMuted }}>
                    Size: <Box component="span" sx={{ color: T.text, fontWeight: 700 }}>{formatBytes(release.sizeBytes)}</Box>
                  </Typography>
                  <Typography sx={{ fontSize: '0.74rem', color: T.textMuted, overflowWrap: 'anywhere' }}>
                    SHA-256: <Box component="span" sx={{ color: T.text, fontFamily: 'monospace' }}>{release.sha256 || 'Not reported'}</Box>
                  </Typography>
                  <Typography sx={{ fontSize: '0.74rem', color: T.textMuted }}>
                    Mandatory manifest flag: <Box component="span" sx={{ color: T.text, fontWeight: 700 }}>{release.mandatory ? 'Yes' : 'No'}</Box>
                  </Typography>
                  {release.changelog && (
                    <Typography sx={{ mt: 0.25, whiteSpace: 'pre-wrap', fontSize: '0.74rem', color: T.textMuted }}>
                      {release.changelog}
                    </Typography>
                  )}
                </Box>
              )}
              <Typography sx={{ mt: 1.25, fontSize: '0.72rem', color: T.textFaint, overflowWrap: 'anywhere' }}>
                {selectedPolicy?.updatedAt
                  ? `${selectedPolicy.action || 'Updated'} by ${selectedPolicy.updatedBy || selectedPolicy.createdBy || 'unknown'} on ${fullDateTime(selectedPolicy.updatedAt)}`
                  : 'No policy override audit record exists.'}
              </Typography>
              {selectedPolicy?.active && (
                <Button size="small" color="error" startIcon={<RestoreRounded />}
                  onClick={() => setRestoreOpen(true)} disabled={mutation.isPending}
                  sx={{ mt: 1, minHeight: 44, textTransform: 'none', fontWeight: 700 }}>
                  Restore manifest policy
                </Button>
              )}
            </Box>
          </Box>
        </Box>
      )}

      <AdminConfirmDialog
        open={restoreOpen}
        title="Restore the manifest policy?"
        message="Removes the audience and minimum-version overrides for this release. The signed APK manifest becomes authoritative again."
        confirmLabel="Restore policy"
        danger
        loading={mutation.isPending && mutation.variables?.action === 'restore'}
        onConfirm={() => mutation.mutate({
          action: 'restore', versionCode: selectedCode,
          body: { reason: reason.trim() || 'Restored manifest policy' },
        })}
        onClose={() => !mutation.isPending && setRestoreOpen(false)}
      />
    </SectionCard>
  );
}
