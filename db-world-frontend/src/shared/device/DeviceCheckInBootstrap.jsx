import { useEffect } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';

import { useAuth } from '@features/auth/context/Authentication';

import { checkInDevice } from './deviceCheckIn';
import { userKeyOf } from './installId';

/** Reports this Android install's version on startup, on sign-in or account switch, and on resume. */
export default function DeviceCheckInBootstrap() {
  const { auth } = useAuth();
  const userKey = auth.isAuthenticated && !auth.offline && !auth.locked && !auth.loading
    ? userKeyOf(auth.user)
    : null;

  useEffect(() => {
    if (!userKey || Capacitor.getPlatform() !== 'android') return undefined;
    checkInDevice(userKey);
    let listener;
    let active = true;
    CapacitorApp.addListener('appStateChange', ({ isActive }) => {
      if (isActive) checkInDevice(userKey);
    }).then((l) => { if (active) listener = l; else l.remove(); }).catch(() => {});
    return () => { active = false; listener?.remove(); };
  }, [userKey]);

  return null;
}
