import { useEffect, useState } from 'react';
import { Box, FormControlLabel, Slider, Switch, Typography } from '@mui/material';
import RocketLaunchRounded from '@mui/icons-material/RocketLaunchRounded';
import SaveRounded from '@mui/icons-material/SaveRounded';
import BlockRounded from '@mui/icons-material/BlockRounded';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { notify } from '@shared/notify';
import { useT } from '@shared/theme';
import { AdminActionButton, AdminConfirmDialog, SectionCard, adminSurface } from '@features/admin/adminUi';

import { getAppBundleWithdrawal, updateLiveRollout, withdrawLiveBundle } from '../api/adminApi';
import { relativeTime, shortBundle } from './appDeviceFormat';

const MARKS = [0, 25, 50, 75, 100].map((value) => ({ value, label: `${value}%` }));

/**
 * Staged rollout of the published live web bundle. A device takes the bundle only when its
 * install bucket is below the percentage, so raising it widens the same cohort rather than
 * picking new phones. Pausing holds every device that has not taken it yet.
 */
export default function RolloutCard({ summary, loading }) {
  const T = useT();
  const S = adminSurface(T);
  const qc = useQueryClient();
  const saved = summary?.rollout ?? { percent: 100, paused: false };
  const [percent, setPercent] = useState(saved.percent);
  const [paused, setPaused] = useState(saved.paused);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const withdrawalQuery = useQuery({
    queryKey: ['admin', 'app-devices', 'withdrawal'],
    queryFn: getAppBundleWithdrawal,
    staleTime: 30_000,
    retry: false,
  });

  useEffect(() => {
    setPercent(saved.percent);
    setPaused(saved.paused);
  }, [saved.percent, saved.paused]);

  const { mutate: saveRollout, isPending: saving } = useMutation({
    mutationFn: updateLiveRollout,
    onSuccess: (next) => {
      notify.success(`Live rollout set to ${next?.percent ?? percent}%`);
      qc.invalidateQueries({ queryKey: ['admin', 'app-devices'] });
    },
    onError: (e) => notify.error(e?.response?.data?.message || e?.message || 'Could not update the rollout'),
  });

  const { mutate: updatePause, isPending: pausing } = useMutation({
    mutationFn: updateLiveRollout,
    onSuccess: (next) => {
      setPaused(Boolean(next?.paused));
      notify.success(next?.paused ? 'Live rollout paused' : 'Live rollout resumed');
      qc.invalidateQueries({ queryKey: ['admin', 'app-devices'] });
    },
    onError: (e) => {
      setPaused(Boolean(saved.paused));
      notify.error(e?.response?.data?.message || e?.message || 'Could not change the pause state');
    },
  });

  const { mutate: withdraw, isPending: withdrawing } = useMutation({
    mutationFn: withdrawLiveBundle,
    onSuccess: () => {
      setWithdrawOpen(false);
      notify.success('Live bundle withdrawn. Installed devices will roll back on their next check.');
      qc.invalidateQueries({ queryKey: ['admin', 'app-devices'] });
    },
    onError: (e) => notify.error(e?.response?.data?.message || e?.message || 'Could not withdraw the live bundle'),
  });

  const dirty = percent !== saved.percent;
  const bundle = summary?.publishedBundle;
  const reached = summary?.onPublishedBundle ?? 0;
  const withdrawal = withdrawalQuery.data;
  const withdrawnId = withdrawal?.bundleId ?? saved.withdrawalBundleId ?? saved.withdrawnBundleId;

  return (
    <SectionCard title="Live bundle rollout" icon={RocketLaunchRounded} sx={{ height: '100%' }}>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <Box sx={{ p: 1.5, borderRadius: 2, bgcolor: S.inset, border: `1px solid ${S.border}` }}>
          <Typography sx={{ fontSize: '0.72rem', color: T.textMuted, fontWeight: 600 }}>Published bundle</Typography>
          <Typography sx={{ fontSize: '0.95rem', color: T.text, fontWeight: 800, fontFamily: 'monospace', mt: 0.25 }}>
            {bundle ? shortBundle(bundle.bundleId) : 'None published'}
          </Typography>
          <Typography sx={{ fontSize: '0.75rem', color: T.textMuted, mt: 0.25 }}>
            {bundle ? `Revision ${bundle.revision}, running on ${reached} active ${reached === 1 ? 'device' : 'devices'}` : 'Run the live update workflow to publish one.'}
          </Typography>
        </Box>

        <Box sx={{ px: 1 }}>
          <Typography id="rollout-percent-label" sx={{ fontSize: '0.82rem', color: T.text, fontWeight: 700 }}>
            Devices that take it: {percent}%
          </Typography>
          <Slider
            aria-labelledby="rollout-percent-label"
            value={percent}
            onChange={(_, v) => setPercent(v)}
            step={5}
            min={0}
            max={100}
            marks={MARKS}
            disabled={loading || saving || pausing || paused}
            valueLabelDisplay="auto"
            sx={{ color: T.teal, minHeight: 44, mt: 0.5, '& .MuiSlider-markLabel': { color: T.textMuted, fontSize: '0.7rem' } }}
          />
        </Box>

        <FormControlLabel
          control={(
            <Switch
              checked={paused}
              onChange={(e) => {
                const next = e.target.checked;
                setPaused(next);
                updatePause({
                  paused: next,
                  reason: next ? 'Paused from Android Release Center' : 'Resumed from Android Release Center',
                });
              }}
              disabled={loading || saving || pausing || withdrawing}
              sx={{ '& .MuiSwitch-switchBase.Mui-checked': { color: T.warning }, '& .MuiSwitch-switchBase.Mui-checked + .MuiSwitch-track': { bgcolor: T.warning } }}
            />
          )}
          label={(
            <Box>
              <Typography sx={{ fontSize: '0.85rem', color: T.text, fontWeight: 700 }}>Pause rollout</Typography>
              <Typography sx={{ fontSize: '0.74rem', color: T.textMuted }}>Devices that already have it keep it.</Typography>
            </Box>
          )}
          sx={{ mx: 0, minHeight: 44, alignItems: 'flex-start', gap: 1, '& .MuiSwitch-root': { mt: -0.5 } }}
        />

        {withdrawnId && (
          <Typography sx={{ fontSize: '0.76rem', color: T.error, lineHeight: 1.5 }}>
            Withdrawn {shortBundle(withdrawnId)}
            {withdrawal?.withdrawnAt ? ` ${relativeTime(withdrawal.withdrawnAt)}` : ''}
            {withdrawal?.withdrawnBy ? ` by ${withdrawal.withdrawnBy}` : ''}.
          </Typography>
        )}

        <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 1, flexWrap: 'wrap' }}>
          <AdminActionButton
            variant="danger"
            icon={BlockRounded}
            onClick={() => setWithdrawOpen(true)}
            disabled={!bundle || bundle.bundleId === withdrawnId || loading || saving}
          >
            Withdraw bundle
          </AdminActionButton>
          <AdminActionButton
            icon={SaveRounded}
            onClick={() => saveRollout({
              percent,
              reason: `Rollout percentage changed to ${percent}%`,
            })}
            disabled={!dirty || loading || paused}
            loading={saving}
          >
            Save rollout
          </AdminActionButton>
        </Box>
      </Box>

      <AdminConfirmDialog
        open={withdrawOpen}
        title="Withdraw the published bundle?"
        message="Stops this live update immediately. Devices that already installed it will restore the native APK bundle on their next app check. New devices will not receive it."
        confirmLabel="Withdraw bundle"
        danger
        loading={withdrawing}
        onConfirm={() => withdraw({
          bundleId: bundle.bundleId,
          reason: 'Withdrawn from Android Release Center',
        })}
        onClose={() => !withdrawing && setWithdrawOpen(false)}
      />
    </SectionCard>
  );
}
