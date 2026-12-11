import React, { useEffect, useState } from 'react';
import { Box, Switch, Typography, CircularProgress } from '@mui/material';
import FingerprintRoundedIcon from '@mui/icons-material/FingerprintRounded';
import { notify } from '@shared/notify';
import { useT } from '@shared/theme';
import { haptic } from '@shared/platform/platform';
import {
  isBiometricAvailable, isBiometricEnabled, enableBiometric, disableBiometric,
} from '@platform/android/biometric';

/**
 * Profile setting row to turn fingerprint/face unlock on or off. Renders nothing unless the device
 * has biometrics available (so users without hardware/enrollment never see a dead control).
 */
export default function BiometricSetting() {
  const T = useT();
  const [available, setAvailable] = useState(false);
  const [enabled, setEnabled] = useState(isBiometricEnabled());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    isBiometricAvailable().then(({ available: a }) => { if (!cancelled) setAvailable(a); });
    return () => { cancelled = true; };
  }, []);

  if (!available) return null;

  const toggle = async () => {
    setBusy(true);
    try {
      if (enabled) {
        await disableBiometric();
        setEnabled(false);
        notify.success('Quick sign-in is off');
      } else {
        await enableBiometric();
        setEnabled(true);
        haptic.success();
        notify.success('Quick sign-in is on');
      }
    } catch (_e) {
      notify.error(enabled ? 'We could not turn off quick sign-in. Please try again.' : 'We could not turn on quick sign-in. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Box
      sx={{
        display: 'flex', alignItems: 'center', gap: 1.5, px: 2, py: 1.4, borderRadius: 2,
        bgcolor: T.glass, borderColor: T.glassBorder, borderWidth: 1, borderStyle: 'solid',
      }}
    >
      <Box sx={{ width: theme => theme.spacing(5), height: theme => theme.spacing(5), borderRadius: '50%', display: 'grid', placeItems: 'center', bgcolor: T.tealBg, color: T.text, flexShrink: 0 }}>
        <FingerprintRoundedIcon />
      </Box>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography variant="subtitle2" component="p" sx={{ color: T.text }}>Fingerprint or face sign-in</Typography>
        <Typography variant="body2" sx={{ color: T.textMuted }}>
          {enabled ? 'Enabled on this device' : 'Sign in without typing your password'}
        </Typography>
      </Box>
      {busy ? (
        <CircularProgress aria-label="Updating sign-in" size="1.25rem" sx={{ color: T.text, mr: 1 }} />
      ) : (
        <Switch
          checked={enabled}
          disabled={busy}
          slotProps={{ input: { role: 'switch', 'aria-label': 'Fingerprint or face sign-in' } }}
          onChange={toggle}
          sx={{
            '& .MuiSwitch-switchBase.Mui-checked': { color: T.text },
            '& .MuiSwitch-switchBase.Mui-checked + .MuiSwitch-track': { backgroundColor: T.actionPrimary, opacity: 1 },
            '& .MuiSwitch-switchBase.Mui-focusVisible': { outline: 'solid', outlineColor: T.text },
            '@media (prefers-reduced-motion: reduce)': { '& *': { transition: 'none' } },
          }}
        />
      )}
    </Box>
  );
}
