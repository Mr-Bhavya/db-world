import { Capacitor } from '@capacitor/core';
import { verifyDeviceOwner } from '@platform/android/biometric';
import NativeAppearance from '@platform/android/nativeAppearanceBridge';

export const LOCK_PREFERENCES_EVENT = 'dbworld:lock-preferences';
const OWNER_KEY = 'dbworld_privacy_lock_owner';
const TIMEOUT_KEY = 'dbworld_privacy_lock_timeout';
export const LOCK_TIMEOUTS = [-1, 0, 60000, 300000];
let verification;
export const isPrivacyPromptActive = () => Boolean(verification);

export function verifyPrivacyOwner(reason) {
  if (!verification) {
    verification = verifyDeviceOwner(reason).finally(() => { verification = null; });
  }
  return verification;
}

export async function readLockPreferences() {
  let timeoutMs = Number(localStorage.getItem(TIMEOUT_KEY) ?? -1);
  if (Capacitor.getPlatform() === 'android') {
    ({ timeoutMs } = await NativeAppearance.getLockPreferences());
  }
  return { timeoutMs: LOCK_TIMEOUTS.includes(timeoutMs) ? timeoutMs : -1,
    owner: localStorage.getItem(OWNER_KEY) };
}

export async function saveLockPreferences(timeoutMs, owner) {
  if (!LOCK_TIMEOUTS.includes(timeoutMs)) throw new Error('Unsupported lock timeout');
  if (Capacitor.getPlatform() === 'android') {
    await NativeAppearance.setLockPreferences({ timeoutMs });
  }
  localStorage.setItem(TIMEOUT_KEY, String(timeoutMs));
  if (timeoutMs >= 0 && owner) localStorage.setItem(OWNER_KEY, owner);
  else localStorage.removeItem(OWNER_KEY);
  window.dispatchEvent(new Event(LOCK_PREFERENCES_EVENT));
}

export function shouldRelock(timeoutMs, backgroundAt, now = Date.now()) {
  return timeoutMs >= 0 && backgroundAt !== null && now - backgroundAt >= timeoutMs;
}
