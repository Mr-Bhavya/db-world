import React, { useEffect, useRef, useState } from 'react';
import { Alert, Button, DialogActions, DialogContent, DialogTitle, FormControlLabel, Radio, RadioGroup, Stack, Typography } from '@mui/material';
import { isAndroid } from '@shared/platform/platform';
import SheetDialog from '@shared/components/SheetDialog';
import { useAuth } from './context/Authentication';
import { userKeyOf } from '@shared/device/installId';
import { LOCK_PREFERENCES_EVENT, readLockPreferences, saveLockPreferences, verifyPrivacyOwner } from './appLockPreferences';
import { getSettingsControlSx, useT } from '@shared/theme';
import LockOutlined from '@mui/icons-material/LockOutlined';

const OPTIONS = [[-1, 'Off'], [0, 'Immediately'], [60000, 'After 1 minute'], [300000, 'After 5 minutes']];

export default function AppLockSetting() {
  const T = useT();
  const { auth } = useAuth();
  const [open, setOpen] = useState(false);
  const [timeoutMs, setTimeoutMs] = useState(-1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const saving = useRef(false);
  useEffect(() => {
    if (!isAndroid) return undefined;
    let alive = true;
    const read = () => readLockPreferences().then((value) => {
      if (alive) setTimeoutMs(value.timeoutMs);
    }).catch(() => { if (alive) setError('Privacy settings are unavailable. Try again.'); });
    read();
    window.addEventListener(LOCK_PREFERENCES_EVENT, read);
    return () => { alive = false; window.removeEventListener(LOCK_PREFERENCES_EVENT, read); };
  }, []);
  if (!isAndroid || !auth.isAuthenticated || auth.locked || auth.loading) return null;

  const change = async (value) => {
    if (saving.current || value === timeoutMs) return;
    saving.current = true;
    setBusy(true);
    setError('');
    try {
      await verifyPrivacyOwner(value < 0 ? 'Turn off privacy lock' : 'Set up privacy lock');
      await saveLockPreferences(value, userKeyOf(auth.user));
      setTimeoutMs(value);
    } catch { setError('Your privacy lock was not changed. Verify with your device screen lock or try again.'); }
    finally { saving.current = false; setBusy(false); }
  };
  return (
    <>
      <Button fullWidth startIcon={<LockOutlined />} sx={{ color: T.text, minHeight: (theme) => theme.spacing(5.5) }} onClick={() => setOpen(true)}>Privacy lock: {OPTIONS.find(([value]) => value === timeoutMs)?.[1]}</Button>
      <SheetDialog open={open} onClose={() => { if (!busy) setOpen(false); }} aria-labelledby="privacy-setting-title"
        sx={getSettingsControlSx(T)} PaperProps={{ sx: { bgcolor: T.sidebar, color: T.text, backgroundImage: 'none' } }}>
        <DialogTitle id="privacy-setting-title">App privacy lock</DialogTitle>
        <DialogContent>
          <Stack spacing={2}>
            <Typography>Keep your app private when you step away. Unlock with your fingerprint, face or phone screen lock when you return. This does not change how you sign in.</Typography>
            <RadioGroup aria-label="Lock after leaving the app" value={timeoutMs}
              onChange={(event) => change(Number(event.target.value))}>
              {OPTIONS.map(([value, label]) => <FormControlLabel key={value} value={value}
                control={<Radio disabled={busy} />} label={label} />)}
            </RadioGroup>
            {busy && <Typography role="status">Verifying...</Typography>}
            {error && <Alert severity="error">{error}</Alert>}
          </Stack>
        </DialogContent>
        <DialogActions><Button disabled={busy} onClick={() => setOpen(false)}>Done</Button></DialogActions>
      </SheetDialog>
    </>
  );
}
