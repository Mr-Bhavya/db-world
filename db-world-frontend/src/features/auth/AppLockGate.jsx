import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Box, Button, DialogActions, DialogContent, DialogTitle, Typography } from '@mui/material';
import LockRoundedIcon from '@mui/icons-material/LockRounded';
import { App } from '@capacitor/app';
import { useT } from '@shared/theme';
import { isAndroid } from '@shared/platform/platform';
import { classifyBiometricError } from '@platform/android/biometric';
import { addBackInterceptor } from '@platform/android/backInterceptors';
import { useAuth } from './context/Authentication';
import { userKeyOf } from '@shared/device/installId';
import SheetDialog from '@shared/components/SheetDialog';
import { LOCK_PREFERENCES_EVENT, isPrivacyPromptActive, readLockPreferences, saveLockPreferences, shouldRelock, verifyPrivacyOwner } from './appLockPreferences';

export default function AppLockGate() {
  const T = useT();
  const { auth, logout } = useAuth();
  const [preferences, setPreferences] = useState(null);
  const [locked, setLocked] = useState(false);
  const [background, setBackground] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [recovery, setRecovery] = useState(false);
  const prompting = useRef(false);
  const backgroundAt = useRef(null);
  const session = useRef(undefined);
  const cold = useRef(auth.loading || auth.isAuthenticated);
  const authRef = useRef(auth);
  authRef.current = auth;
  const owner = userKeyOf(auth.user);
  const active = isAndroid && auth.isAuthenticated && !auth.loading && !auth.locked;

  useEffect(() => {
    if (!isAndroid) return undefined;
    let alive = true;
    const refresh = () => readLockPreferences().then((value) => {
      if (alive) setPreferences(value);
    }).catch(() => {
      // Do not expose a potentially protected session if native hydration failed.
      if (alive) setMessage('Could not read privacy settings. Retry or sign out.');
    });
    refresh();
    window.addEventListener(LOCK_PREFERENCES_EVENT, refresh);
    return () => { alive = false; window.removeEventListener(LOCK_PREFERENCES_EVENT, refresh); };
  }, []);

  const prompt = useCallback(async () => {
    if (prompting.current || isPrivacyPromptActive()) return;
    prompting.current = true;
    setBusy(true);
    setMessage('');
    const user = userKeyOf(authRef.current.user);
    try {
      await verifyPrivacyOwner('Unlock DB World to continue');
      if (user === userKeyOf(authRef.current.user)) setLocked(false);
    } catch (error) {
      const outcome = classifyBiometricError(error);
      setMessage(outcome === 'lockedOut'
        ? 'Android has temporarily blocked unlocking. Use your device screen lock, retry later, or sign out.'
        : 'Unlock with your fingerprint, face, or device screen lock. You can also sign out and sign in again.');
    } finally {
      prompting.current = false;
      backgroundAt.current = null;
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    if (!isAndroid || auth.loading) return;
    if (auth.locked) { cold.current = false; return; }
    if (!auth.isAuthenticated) {
      cold.current = false;
      if (preferences?.timeoutMs >= 0) saveLockPreferences(-1, null).catch(error => {
        console.warn('Could not clear signed-out privacy preferences', error);
      });
      session.current = null;
      setLocked(false);
      return;
    }
    if (!preferences) return;
    if (session.current === owner) return;
    const enabled = preferences.timeoutMs >= 0 && preferences.owner === owner;
    if (preferences.timeoutMs >= 0 && !enabled) saveLockPreferences(-1, null).catch(error => {
      console.warn('Could not reset privacy preferences for the changed account', error);
    });
    session.current = owner;
    if (cold.current && enabled) { setLocked(true); prompt(); }
    cold.current = false;
  }, [auth.loading, auth.locked, auth.isAuthenticated, owner, preferences, prompt]);

  useEffect(() => {
    if (!isAndroid) return undefined;
    let disposed = false;
    let listener;
    App.addListener('appStateChange', ({ isActive }) => {
      if (prompting.current) return;
      if (!isActive) {
        backgroundAt.current = Date.now();
        setBackground(true);
        return;
      }
      if (active && preferences?.owner === owner &&
          shouldRelock(preferences.timeoutMs, backgroundAt.current)) {
        setLocked(true);
        prompt();
      }
      setBackground(false);
      backgroundAt.current = null;
    }).then((handle) => { if (disposed) handle.remove(); else listener = handle; }).catch(error => {
      console.error('Could not monitor privacy lock lifecycle', error);
      if (!disposed && active && preferences?.timeoutMs >= 0) {
        setLocked(true);
        setMessage('Could not monitor app privacy. Restart DB World or sign out.');
      }
    });
    return () => { disposed = true; listener?.remove(); };
  }, [active, owner, preferences, prompt]);

  const cover = isAndroid && auth.isAuthenticated && !auth.locked &&
    (!preferences || (preferences.timeoutMs >= 0 && preferences.owner === owner &&
      (auth.loading || locked || background || (cold.current && session.current !== owner))));

  useEffect(() => {
    if (!cover) return undefined;
    const root = document.getElementById('root');
    root?.setAttribute('inert', '');
    const remove = addBackInterceptor(() => true);
    return () => { root?.removeAttribute('inert'); remove(); };
  }, [cover]);

  if (!cover) return null;
  return (
    <SheetDialog open fullScreen disableBack disableEscapeKeyDown aria-labelledby="privacy-lock-title"
      sx={{ zIndex: (theme) => theme.zIndex.modal + 1 }}
      PaperProps={{ sx: { bgcolor: T.bg, color: T.textPrimary } }}>
      <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', gap: 3, p: 3 }}>
        <LockRoundedIcon color="primary" fontSize="large" />
        <Typography id="privacy-lock-title" variant="h5">DB World is locked</Typography>
        {message && <Typography role="status">{message}</Typography>}
        <Button variant="contained" disabled={busy || background || auth.loading}
          onClick={preferences ? prompt : () => window.dispatchEvent(new Event(LOCK_PREFERENCES_EVENT))}>
          {busy ? 'Unlocking...' : 'Unlock'}
        </Button>
        <Button disabled={busy} onClick={() => setRecovery(true)}>Sign out and use password</Button>
      </Box>
      <SheetDialog open={recovery} onClose={() => setRecovery(false)} aria-labelledby="lock-recovery-title">
        <DialogTitle id="lock-recovery-title">Sign out to recover access?</DialogTitle>
        <DialogContent>
          Your protected session will be closed. Sign in again with your account credentials.
          {message && <Typography role="alert">{message}</Typography>}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setRecovery(false)}>Cancel</Button>
          <Button color="error" onClick={async () => {
            setBusy(true);
            setMessage('');
            try { await logout(); await saveLockPreferences(-1, null); setRecovery(false); }
            catch (error) {
              console.error('Could not finish privacy lock recovery', error);
              setMessage('Could not finish signing out. Check your connection and try again.');
            }
            finally { setBusy(false); }
          }} disabled={busy}>Sign out</Button>
        </DialogActions>
      </SheetDialog>
    </SheetDialog>
  );
}
