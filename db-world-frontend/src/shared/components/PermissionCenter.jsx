import React, { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Geolocation } from '@capacitor/geolocation';
import { Alert, Button, DialogActions, DialogContent, DialogTitle, Divider, Stack, Typography } from '@mui/material';
import { useNavigate } from 'react-router-dom';
import DbWorldDownload from '@platform/android/DbWorldDownload';
import { PUSH_PERMISSION_EVENT, usePushNotifications } from '@shared/push/usePushNotifications';
import SheetDialog from './SheetDialog';
import AppLockSetting from '@features/auth/AppLockSetting';
import { notify } from '@shared/notify';
import Constants from '@shared/constants';
import { locationPermissionOf } from '@features/weather/useWeatherLocation';
import { getSettingsControlSx, useT } from '@shared/theme';

export default function PermissionCenter({ label = 'Permissions and app lock' }) {
  const T = useT();
  const [open, setOpen] = useState(false);
  if (Capacitor.getPlatform() !== 'android') return null;
  return <>
    <Button fullWidth sx={{ color: T.text, minHeight: (theme) => theme.spacing(5.5) }} onClick={() => setOpen(true)}>{label}</Button>
    <SheetDialog open={open} onClose={() => setOpen(false)} aria-labelledby="permission-center-title"
      sx={getSettingsControlSx(T)} PaperProps={{ sx: { bgcolor: T.sidebar, color: T.text, backgroundImage: 'none' } }}>
      {open && <PermissionDetails onClose={() => setOpen(false)} />}
    </SheetDialog>
  </>;
}

function PermissionDetails({ onClose }) {
  const navigate = useNavigate();
  const push = usePushNotifications({ autoSyncWhenGranted: false });
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const mounted = useRef(true);
  const pending = useRef(false);
  const refresh = async () => {
    try {
      const next = await DbWorldDownload.getPermissionStatus();
      try { next.locationRequestState = locationPermissionOf(await Geolocation.checkPermissions()); }
      catch { /* The native status remains available when the plugin cannot probe. */ }
      if (mounted.current) { setStatus(next); setError(''); }
    } catch { if (mounted.current) setError('Could not read Android permissions. Try again.'); }
  };
  useEffect(() => {
    mounted.current = true;
    refresh();
    let disposed = false;
    let handle;
    App.addListener('appStateChange', ({ isActive }) => {
      if (isActive) {
        refresh();
        window.dispatchEvent(new Event(PUSH_PERMISSION_EVENT));
      }
    }).then((listener) => { if (disposed) listener.remove(); else handle = listener; }).catch(() => {});
    return () => { mounted.current = false; disposed = true; handle?.remove(); };
  }, []);
  const run = async (action) => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    try { await action(); await refresh(); }
    catch { if (mounted.current) setError('Android could not complete this action. Try device settings.'); }
    finally { pending.current = false; if (mounted.current) setBusy(false); }
  };
  const settings = (section) => run(async () => {
    const result = await DbWorldDownload.openSettings({ section });
    if (result?.opened === false) notify.error('Open Android Settings, then Apps, DB World.');
  });
  const location = status?.locationAccuracy === 'approximate' ? 'Approximate location allowed'
    : status?.location === 'granted' ? 'Precise location allowed'
      : status?.locationRequestState === 'prompt' ? 'Not requested, or Android allows another request'
        : status?.location === 'denied' ? 'Not allowed: enable location permission in App settings' : 'Not requested';
  return <>
    <DialogTitle id="permission-center-title">Permissions and app lock</DialogTitle>
    <DialogContent>
      <Stack spacing={2} aria-busy={busy || push.busy}>
        {error && <Alert severity="error" action={<Button onClick={refresh}>Retry</Button>}>{error}</Alert>}
        {!status && !error && <Typography role="status">Reading Android settings...</Typography>}
        <Typography variant="h6">Notifications</Typography>
        <Typography>{status?.notifications ?? 'Checking'}. Download alerts are optional.</Typography>
        {status?.notificationChannels && Object.values(status.notificationChannels).some((enabled) => !enabled) &&
          <Typography>Some download notification channels are off. Review them in notification settings.</Typography>}
        <Button variant="contained" disabled={busy || push.busy} onClick={() => run(push.enable)}>Enable notifications</Button>
        <Button disabled={busy} onClick={() => settings('notifications')}>Notification settings</Button>
        <Divider />
        <Typography variant="h6">Weather location</Typography>
        <Typography>{location}. Approximate location is enough for city weather.</Typography>
        {status?.locationServicesEnabled === false && <Alert severity="info">Device location services are off.</Alert>}
        <Button disabled={busy} onClick={() => run(() => Geolocation.requestPermissions({ permissions: ['coarseLocation'] }))}>Allow approximate location</Button>
        <Button disabled={busy} onClick={() => settings('app')}>Location permission settings</Button>
        <Button disabled={busy} onClick={() => settings('location')}>Device location services</Button>
        <Button onClick={() => { onClose(); navigate(Constants.DB_WEATHER_ROUTE); }}>Choose a city instead</Button>
        <Divider />
        <Typography variant="h6">Downloads and reliability</Typography>
        <Typography>Files save in Downloads/Db-world. Android 10 and newer need no storage permission.</Typography>
        {status?.storage === 'denied' && <Typography>On older Android devices, allow storage when starting a download, or review App settings.</Typography>}
        <Typography>Battery: {status?.batteryOptimization ?? 'Checking'}. Unrestricted battery use is optional and may use more power.</Typography>
        <Button disabled={busy} onClick={() => settings('battery')}>Battery settings</Button>
        <Button disabled={busy} onClick={() => settings('app')}>App settings</Button>
        <Typography>Install permission is requested only when you choose to install an app update.</Typography>
        <Divider />
        <AppLockSetting />
      </Stack>
    </DialogContent>
    <DialogActions><Button onClick={onClose}>Done</Button></DialogActions>
  </>;
}
