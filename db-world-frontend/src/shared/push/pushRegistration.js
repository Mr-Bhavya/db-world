import { getInstallId } from '@shared/device/installId';

import { registerPushToken, unregisterPushToken } from './pushApi';

const CACHE_KEY = 'dbworld-push-registration';
const RESYNC_MS = 24 * 60 * 60 * 1000;
const LOGOUT_UNREGISTER_MS = 3000;

let inFlight = null;

function readCache() {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
  } catch {
    return null;
  }
}

function writeCache(value) {
  try {
    if (value) localStorage.setItem(CACHE_KEY, JSON.stringify(value));
    else localStorage.removeItem(CACHE_KEY);
  } catch {
    /* storage unavailable: the next start simply registers again */
  }
}

/** The FCM token this device last registered, used to unregister it on logout. */
export const getLastPushToken = () => readCache()?.token ?? null;

/** True when the same token is already registered for this user and install recently enough. */
export function isRegistrationFresh(cache, { token, userKey, installId }, now = Date.now()) {
  return Boolean(cache)
    && cache.token === token
    && cache.userKey === userKey
    && cache.installId === installId
    && Number.isFinite(cache.at)
    && now - cache.at < RESYNC_MS;
}

/**
 * Registers the token with the backend unless the identical registration happened in the last
 * day. Startup and every resume call this, so without the throttle each launch was a write.
 * A changed token, account or install always registers immediately.
 */
export async function syncPushToken(token, platform, userKey, { force = false } = {}) {
  if (!token || !userKey) return false;
  const installId = getInstallId();
  const entry = { token, userKey, installId };
  if (!force && isRegistrationFresh(readCache(), entry)) return false;
  const key = `${token}|${userKey}|${installId}`;
  if (inFlight?.key === key) return inFlight.promise;
  const promise = registerPushToken(token, platform, installId)
    .then(() => {
      writeCache({ ...entry, at: Date.now() });
      return true;
    })
    .finally(() => { if (inFlight?.promise === promise) inFlight = null; });
  inFlight = { key, promise };
  return promise;
}

/** Forget the cached registration so the next sign-in registers again. */
export const clearPushRegistration = () => writeCache(null);

/**
 * Detach this device from the signed-in account before the session ends, so the next person who
 * signs in on a shared phone does not receive the previous account's notifications. Bounded by a
 * short timeout: logout must never hang on a slow network.
 */
export async function unregisterPushOnLogout() {
  const token = getLastPushToken();
  clearPushRegistration();
  if (!token) return;
  await Promise.race([
    unregisterPushToken(token).catch(() => {}),
    new Promise((resolve) => setTimeout(resolve, LOGOUT_UNREGISTER_MS)),
  ]);
}
