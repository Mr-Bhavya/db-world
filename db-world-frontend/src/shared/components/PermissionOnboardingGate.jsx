import React, { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Button, DialogActions, DialogContent, DialogTitle, Typography } from '@mui/material';
import { useAuth } from '@features/auth/context/Authentication';
import { usePushNotifications } from '@shared/push/usePushNotifications';
import SheetDialog from './SheetDialog';
import { finishPermissionOnboarding, PERMISSIONS_ONBOARDED_KEY, PERMISSION_ONBOARDING_EVENT } from './permissionPreferences';

export { PERMISSIONS_ONBOARDED_KEY } from './permissionPreferences';

export default function PermissionOnboardingGate() {
  const { auth } = useAuth();
  const push = usePushNotifications({ autoSyncWhenGranted: false });
  const [open, setOpen] = useState(false);
  const pendingChoice = useRef(null);
  useEffect(() => {
    setOpen(Capacitor.getPlatform() === 'android' && auth.isAuthenticated && !auth.loading &&
      !auth.locked && !localStorage.getItem(PERMISSIONS_ONBOARDED_KEY));
  }, [auth.isAuthenticated, auth.loading, auth.locked]);
  const finish = (choice) => {
    finishPermissionOnboarding(choice, false);
    pendingChoice.current = choice;
    setOpen(false);
  };
  return (
    <SheetDialog open={open} onClose={() => { if (!push.busy) finish('dismissed'); }}
      TransitionProps={{ onExited: () => {
        if (pendingChoice.current) window.dispatchEvent(new Event(PERMISSION_ONBOARDING_EVENT));
        pendingChoice.current = null;
      } }} aria-labelledby="permission-onboarding-title">
      <DialogTitle id="permission-onboarding-title">Download notifications</DialogTitle>
      <DialogContent>
        <Typography>Get download progress and completion alerts. Notifications are optional. Files save to Downloads/Db-world without all-files access.</Typography>
        <Typography sx={{ mt: 2 }}>Location is asked only when you choose local weather. You can review each choice in Profile, Permissions.</Typography>
      </DialogContent>
      <DialogActions>
        <Button disabled={push.busy} onClick={() => finish('dismissed')}>Not now</Button>
        <Button variant="contained" disabled={push.busy} onClick={async () => {
          await push.enable();
          finish('requested');
        }}>{push.busy ? 'Requesting...' : 'Enable notifications'}</Button>
      </DialogActions>
    </SheetDialog>
  );
}
