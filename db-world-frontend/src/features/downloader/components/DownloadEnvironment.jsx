import React, { useEffect, useState } from 'react';
import { Alert, Stack, Typography } from '@mui/material';
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import DbWorldDownload from '@platform/android/DbWorldDownload';
import PermissionCenter from '@shared/components/PermissionCenter';
import { PUSH_PERMISSION_EVENT } from '@shared/push/usePushNotifications';

export default function DownloadEnvironment() {
  const [status, setStatus] = useState(null);
  const [error, setError] = useState('');
  const native = Capacitor.getPlatform() === 'android';
  useEffect(() => {
    if (!native) return undefined;
    let disposed = false;
    let listener;
    const refresh = async () => {
      try {
        const permissions = await DbWorldDownload.getPermissionStatus();
        if (!disposed) { setStatus(permissions); setError(''); }
      } catch {
        if (!disposed) setError('Could not read download permissions. Review Permissions and app lock.');
      }
    };
    void refresh();
    window.addEventListener(PUSH_PERMISSION_EVENT, refresh);
    void App.addListener('appStateChange', ({ isActive }) => { if (isActive) void refresh(); })
      .then(handle => {
        if (disposed) void handle.remove();
        else listener = handle;
      })
      .catch(failure => {
        console.warn('Could not subscribe to download permission changes', failure);
        if (!disposed) setError('Return to Downloads to refresh changed Android settings.');
      });
    return () => {
      disposed = true;
      window.removeEventListener(PUSH_PERMISSION_EVENT, refresh);
      void listener?.remove();
    };
  }, [native]);

  if (!native) return null;
  const channelsOff = status?.notificationChannels
    && Object.values(status.notificationChannels).some(enabled => !enabled);
  return (
    <Stack spacing={1} sx={{ mb: 2 }}>
      <Typography variant="body2" color="text.secondary">
        Saved files: Downloads/Db-world. Background transfers remain subject to Android battery and force-stop limits.
      </Typography>
      {(status?.notifications === 'denied' || channelsOff) && (
        <Alert severity="info">
          Download notifications are off or limited. Transfers can continue, but progress or completion alerts may not appear.
        </Alert>
      )}
      {error && <Alert severity="warning">{error}</Alert>}
      <PermissionCenter label="Permissions and download settings" />
    </Stack>
  );
}
