import { useCallback, useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';

import { notify } from '@shared/notify';

import { getFcmToken, isPushConfigured, onForegroundMessage } from './firebaseMessaging';
import { nativeCheckPermission, nativeSetup } from './nativePush';
import { syncPushToken } from './pushRegistration';
import { resolveDeepLink } from './deepLink';
import { notifyRequestsChanged } from '@features/admin/requests/hooks/usePendingRequestCounts';
import { useAuth } from '@features/auth/context/Authentication';
import { userKeyOf } from '@shared/device/installId';

const isNative = () => Capacitor.isNativePlatform();
const webPermission = () => (typeof Notification !== 'undefined' ? Notification.permission : 'denied');
const platform = () => (isNative() ? 'android' : 'web');

/** Web push needs the Notification API + service worker + provisioned config; native needs Capacitor. */
const webSupported = () =>
  typeof window !== 'undefined' && 'Notification' in window && 'serviceWorker' in navigator && isPushConfigured();

/** Fired after a prompt changes the permission, so the root bootstrap re-reads it and syncs. */
export const PUSH_PERMISSION_EVENT = 'dbworld:push-permission';

const toastMessage = (title, body) => {
  if (title) notify.info(body ? `${title} — ${body}` : title);
};

/**
 * Unified push wiring for web (FCM JS SDK + service worker + VAPID) and native Android (Capacitor
 * `@capacitor/push-notifications`). Exposes `{ supported, permission, busy, enable }`:
 *  - `enable()` requests permission, obtains the FCM token, registers it with the backend (→ topic
 *    subscription) and starts surfacing messages.
 *  - already-granted devices silently re-sync their token on mount (tokens rotate).
 *  - foreground messages → `notify()` toast; a tapped native notification deep-links into the IPO.
 * Degrades to a no-op when unsupported/unconfigured, so it's safe to mount unconditionally.
 */
export function usePushNotifications({ autoSyncWhenGranted = true } = {}) {
  const native = isNative();
  const supported = native || webSupported();
  const [permission, setPermission] = useState(() => (native ? 'default' : webPermission()));
  const [busy, setBusy] = useState(false);
  const { auth } = useAuth();
  // Registration needs a live session: an offline or locked session has no access token.
  const userKey = auth.isAuthenticated && !auth.offline && !auth.locked && !auth.loading
    ? userKeyOf(auth.user)
    : null;

  const persist = useCallback((token) => {
    if (token && userKey) syncPushToken(token, platform(), userKey).catch(() => {});
  }, [userKey]);

  const onMessage = useCallback((n) => {
    toastMessage(n?.title, n?.body);
    // A request push arriving while the app is open → refresh the sidebar badge
    // live (event-driven, no polling). Tapped pushes navigate + refetch anyway.
    if (n?.data?.route === 'admin/requests') notifyRequestsChanged();
  }, []);
  // A tapped notification deep-links to the route in its data payload (admin
  // request/ingestion, a record, an IPO, …), falling back to the app home.
  const onAction = useCallback((n) => window.location.assign(resolveDeepLink(n?.data)), []);

  // Native permission resolves asynchronously, so read it on mount and again whenever a prompt
  // elsewhere changes it.
  useEffect(() => {
    let alive = true;
    const read = () => {
      if (!native) { setPermission(webPermission()); return; }
      nativeCheckPermission().then((p) => { if (alive) setPermission(p); });
    };
    if (native) read();
    window.addEventListener(PUSH_PERMISSION_EVENT, read);
    return () => { alive = false; window.removeEventListener(PUSH_PERMISSION_EVENT, read); };
  }, [native]);

  // Silent re-sync + listener attach for already-granted devices (token can rotate over time).
  useEffect(() => {
    if (!autoSyncWhenGranted || !supported || permission !== 'granted') return undefined;

    if (native) {
      nativeSetup({ request: false, onToken: persist, onMessage, onAction }).catch(() => {});
      return undefined; // native listeners persist for the app session
    }

    let unsubscribe = () => {};
    let active = true;
    getFcmToken().then(persist).catch(() => {});
    onForegroundMessage((payload) => onMessage({ ...payload?.notification, data: payload?.data }))
      .then((u) => { if (active) unsubscribe = u; else u(); })
      .catch(() => {});
    return () => { active = false; unsubscribe(); };
    // userKey is listed so a sign-in or account switch re-registers the token for the new user.
  }, [autoSyncWhenGranted, supported, permission, native, persist, onMessage, onAction, userKey]);

  const enable = useCallback(async () => {
    if (!supported) {
      notify.error('Notifications aren’t supported on this device or browser.');
      return;
    }
    setBusy(true);
    try {
      if (native) {
        let perm;
        try {
          perm = await nativeSetup({ request: true, onToken: persist, onMessage, onAction });
        } catch (e) {
          // Surface the staged reason (e.g. "push stalled at: request-permissions") so a hung
          // native setup is diagnosable from the toast instead of an endless spinner.
          notify.error(e?.message || 'Couldn’t enable notifications.');
          return;
        }
        setPermission(perm);
        window.dispatchEvent(new Event(PUSH_PERMISSION_EVENT));
        if (perm !== 'granted') {
          notify.info('Notifications stayed off — you can enable them in device settings.');
          return;
        }
        notify.success('Notifications on.');
        return;
      }

      const perm = await Notification.requestPermission();
      setPermission(perm);
      window.dispatchEvent(new Event(PUSH_PERMISSION_EVENT));
      if (perm !== 'granted') {
        notify.info('Notifications stayed off. You can enable them anytime in your browser settings.');
        return;
      }
      const token = await getFcmToken();
      if (!token) {
        notify.error('Couldn’t enable notifications just now. Please try again.');
        return;
      }
      // Only claim success once the token is actually registered (→ topic subscription).
      // Registration needs a signed-in session, so a 401 surfaces as "sign in" rather than a
      // misleading "Notifications on".
      if (!userKey) {
        notify.error('Please sign in to turn on notifications, then try again.');
        return;
      }
      try {
        await syncPushToken(token, 'web', userKey, { force: true });
        notify.success('Notifications on.');
      } catch {
        notify.error('Please sign in to turn on notifications, then try again.');
      }
    } catch {
      notify.error('Couldn’t enable notifications.');
    } finally {
      setBusy(false);
    }
  }, [supported, native, persist, onMessage, onAction, userKey]);

  return { supported, permission, busy, enable };
}
