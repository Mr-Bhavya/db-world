import React, { useEffect, useRef, useState } from 'react';
import { Button, DialogActions, DialogContent, DialogTitle, Typography } from '@mui/material';
import { notify } from '@shared/notify';
import { useAuth } from './context/Authentication';
import { PERMISSIONS_ONBOARDED_KEY, PERMISSION_ONBOARDING_EVENT } from '@shared/components/permissionPreferences';
import { isBiometricAvailable, isBiometricEnabled, enableBiometric } from '@platform/android/biometric';
import SheetDialog from '@shared/components/SheetDialog';

const PROMPTED_KEY = 'dbworld_biometric_prompted';

export default function BiometricEnrollPrompt() {
  const { auth } = useAuth();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const enabling = useRef(false);
  useEffect(() => {
    let alive = true;
    const check = () => {
      if (!auth.isAuthenticated || auth.loading || auth.locked) { setOpen(false); return; }
      if (isBiometricEnabled() || localStorage.getItem(PROMPTED_KEY) ||
          !localStorage.getItem(PERMISSIONS_ONBOARDED_KEY)) return;
      isBiometricAvailable().then(({ available }) => { if (alive && available) setOpen(true); });
    };
    check();
    window.addEventListener(PERMISSION_ONBOARDING_EVENT, check);
    return () => { alive = false; window.removeEventListener(PERMISSION_ONBOARDING_EVENT, check); };
  }, [auth.isAuthenticated, auth.loading, auth.locked]);
  const dismiss = () => {
    if (enabling.current) return;
    localStorage.setItem(PROMPTED_KEY, '1');
    setOpen(false);
  };
  return (
    <SheetDialog open={open} onClose={dismiss} aria-labelledby="biometric-enrollment-title">
      <DialogTitle id="biometric-enrollment-title">Faster sign-in</DialogTitle>
      <DialogContent><Typography>Use your fingerprint or face to sign in next time. App privacy lock is a separate, optional setting in Profile.</Typography></DialogContent>
      <DialogActions>
        <Button disabled={busy} onClick={dismiss}>Not now</Button>
        <Button variant="contained" disabled={busy} onClick={async () => {
          if (enabling.current) return;
          enabling.current = true;
          setBusy(true);
          try {
            await enableBiometric();
            localStorage.setItem(PROMPTED_KEY, '1');
            setOpen(false);
            notify.success('Biometric sign-in enabled');
          } catch { notify.error('Could not enable biometric sign-in'); }
          finally { enabling.current = false; setBusy(false); }
        }}>{busy ? 'Enabling...' : 'Enable'}</Button>
      </DialogActions>
    </SheetDialog>
  );
}
