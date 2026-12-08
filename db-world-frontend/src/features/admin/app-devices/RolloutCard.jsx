import { useEffect, useState } from 'react';
import { Box, FormControlLabel, Slider, Switch, Typography } from '@mui/material';
import RocketLaunchRounded from '@mui/icons-material/RocketLaunchRounded';
import SaveRounded from '@mui/icons-material/SaveRounded';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import { notify } from '@shared/notify';
import { useT } from '@shared/theme';
import { AdminActionButton, SectionCard, adminSurface } from '@features/admin/adminUi';

import { updateLiveRollout } from '../api/adminApi';
import { shortBundle } from './appDeviceFormat';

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

  useEffect(() => {
    setPercent(saved.percent);
    setPaused(saved.paused);
  }, [saved.percent, saved.paused]);

  const { mutate, isPending } = useMutation({
    mutationFn: updateLiveRollout,
    onSuccess: (next) => {
      notify.success(next?.paused ? 'Live rollout paused' : `Live rollout set to ${next?.percent ?? percent}%`);
      qc.invalidateQueries({ queryKey: ['admin', 'app-devices'] });
    },
    onError: (e) => notify.error(e?.response?.data?.message || e?.message || 'Could not update the rollout'),
  });

  const dirty = percent !== saved.percent || paused !== saved.paused;
  const bundle = summary?.publishedBundle;
  const reached = summary?.onPublishedBundle ?? 0;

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
            disabled={loading || isPending || paused}
            valueLabelDisplay="auto"
            sx={{ color: T.teal, mt: 0.5, '& .MuiSlider-markLabel': { color: T.textMuted, fontSize: '0.7rem' } }}
          />
        </Box>

        <FormControlLabel
          control={(
            <Switch
              checked={paused}
              onChange={(e) => setPaused(e.target.checked)}
              disabled={loading || isPending}
              sx={{ '& .MuiSwitch-switchBase.Mui-checked': { color: T.warning }, '& .MuiSwitch-switchBase.Mui-checked + .MuiSwitch-track': { bgcolor: T.warning } }}
            />
          )}
          label={(
            <Box>
              <Typography sx={{ fontSize: '0.85rem', color: T.text, fontWeight: 700 }}>Pause rollout</Typography>
              <Typography sx={{ fontSize: '0.74rem', color: T.textMuted }}>Devices that already have it keep it.</Typography>
            </Box>
          )}
          sx={{ mx: 0, alignItems: 'flex-start', gap: 1, '& .MuiSwitch-root': { mt: -0.5 } }}
        />

        <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
          <AdminActionButton
            icon={SaveRounded}
            onClick={() => mutate({ percent, paused })}
            disabled={!dirty || loading}
            loading={isPending}
          >
            Save rollout
          </AdminActionButton>
        </Box>
      </Box>
    </SectionCard>
  );
}
