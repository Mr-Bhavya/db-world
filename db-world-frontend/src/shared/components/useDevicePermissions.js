import { useCallback, useEffect, useRef, useState } from 'react';
import { App } from '@capacitor/app';
import { Geolocation } from '@capacitor/geolocation';
import DbWorldDownload from '@platform/android/DbWorldDownload';
import { enableBiometric, isBiometricAvailable, isBiometricEnabled } from '@platform/android/biometric';
import { locationPermissionOf } from '@features/weather/useWeatherLocation';
import { PUSH_PERMISSION_EVENT, usePushNotifications } from '@shared/push/usePushNotifications';

export default function useDevicePermissions() {
  const push = usePushNotifications({ autoSyncWhenGranted: false });
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const mounted = useRef(false);
  const pending = useRef(false);
  const revision = useRef(0);

  const refresh = useCallback(async () => {
    const request = ++revision.current;
    try {
      const [native, biometric] = await Promise.all([
        DbWorldDownload.getPermissionStatus(), isBiometricAvailable(),
      ]);
      let locationRequestState = null;
      try {
        locationRequestState = locationPermissionOf(await Geolocation.checkPermissions());
      } catch (failure) {
        // Location services being off can prevent the plugin probe; the native grant is still valid.
        console.warn('Could not check whether location can be requested', failure);
      }
      const next = {
        ...native, locationRequestState,
        biometricAvailable: biometric.available, biometricEnabled: isBiometricEnabled(),
      };
      if (mounted.current && request === revision.current) { setStatus(next); setError(''); }
      return next;
    } catch (failure) {
      console.warn('Could not refresh app permissions', failure);
      if (mounted.current && request === revision.current) setError('We could not check your choices. Please try again.');
      return null;
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void refresh();
    let disposed = false;
    let handle;
    App.addListener('appStateChange', ({ isActive }) => {
      if (!isActive) return;
      void refresh();
      window.dispatchEvent(new Event(PUSH_PERMISSION_EVENT));
    }).then(listener => {
      if (disposed) void listener.remove();
      else handle = listener;
    }).catch(failure => {
      console.warn('Could not listen for permission changes', failure);
      if (mounted.current) setError('Tap Refresh after changing a choice in your phone settings.');
    });
    return () => { mounted.current = false; disposed = true; void handle?.remove(); };
  }, [refresh]);

  const openSettings = async (section) => {
    const result = await DbWorldDownload.openSettings({ section });
    if (!result?.opened) throw new Error('Settings did not open');
  };

  const run = async (id) => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      switch (id) {
        case 'notifications':
          if (status?.notifications === 'denied') await openSettings('notifications');
          else await push.enable();
          break;
        case 'storage':
          if (status?.storage === 'denied') await openSettings('app');
          else await DbWorldDownload.requestStoragePermission();
          break;
        case 'location':
          if (status?.location === 'granted' && !status.locationServicesEnabled) await openSettings('location');
          else if (status?.locationRequestState === 'prompt') {
            await Geolocation.requestPermissions({ permissions: ['coarseLocation'] });
          } else await openSettings('app');
          break;
        case 'notifications-settings': await openSettings('notifications'); break;
        case 'battery': await openSettings('battery'); break;
        case 'biometric': await enableBiometric(); break;
        default: await openSettings(id);
      }
      await refresh();
    } catch (failure) {
      console.warn('Could not update app permission', failure);
      if (mounted.current) setError('Your choice was not changed. Please try again or open your phone settings.');
    } finally {
      pending.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  return { status, busy: busy || push.busy, error, refresh, run };
}
