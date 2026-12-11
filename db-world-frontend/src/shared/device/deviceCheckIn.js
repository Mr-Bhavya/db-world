import { Capacitor, registerPlugin } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
import { LiveUpdate } from '@capawesome/capacitor-live-update';

import axiosInstance from '@shared/components/ui/utils/AxiosInstants';
import { ROLLBACK_KEY } from '@shared/appupdate/liveUpdate';
import { nativeCheckPermission } from '@shared/push/nativePush';

import { getInstallId } from './installId';

const AppUpdate = registerPlugin('AppUpdate');
const CACHE_KEY = 'dbworld-device-checkin';
const RECHECK_MS = 6 * 60 * 60 * 1000;

let inFlight = null;

const safe = (promise) => Promise.resolve(promise).catch(() => null);

const PERMISSION = { granted: 'granted', denied: 'denied', default: 'prompt' };

const trim = (value, max) => (typeof value === 'string' && value ? value.slice(0, max) : null);

/** Collects what this install reports. Every native call is optional so an older APK still checks in. */
export async function collectDeviceReport() {
  const installId = getInstallId();
  if (!installId) return null;
  const [info, device, bundle, permission] = await Promise.all([
    safe(CapacitorApp.getInfo()),
    safe(AppUpdate.getDeviceInfo()),
    Capacitor.isPluginAvailable('LiveUpdate') ? safe(LiveUpdate.getCurrentBundle()) : null,
    safe(nativeCheckPermission()),
  ]);
  let rollback = null;
  try { rollback = localStorage.getItem(ROLLBACK_KEY); } catch { /* storage unavailable */ }
  const code = Number.parseInt(info?.build, 10);
  const sdk = Number(device?.sdkInt);
  return {
    installId,
    deviceKey: /^[a-f0-9]{64}$/.test(device?.deviceKey ?? '') ? device.deviceKey : null,
    versionName: trim(info?.version, 40),
    versionCode: Number.isSafeInteger(code) && code >= 0 ? code : null,
    bundleId: trim(bundle?.bundleId, 80),
    nativeFingerprint: trim(device?.nativeFingerprint, 64),
    osVersion: trim(device?.osVersion, 40),
    sdkInt: Number.isInteger(sdk) && sdk > 0 && sdk <= 1000 ? sdk : null,
    deviceModel: trim(device?.model, 100),
    manufacturer: trim(device?.manufacturer, 100),
    pushPermission: PERMISSION[permission] ?? null,
    rollbackBundleId: trim(rollback, 80),
  };
}

/** Same user, same report, and checked in within the window: nothing new to tell the server. */
export function isCheckInFresh(cache, userKey, report, now = Date.now()) {
  return Boolean(cache)
    && cache.userKey === userKey
    && cache.report === JSON.stringify(report)
    && Number.isFinite(cache.at)
    && now - cache.at < RECHECK_MS;
}

/**
 * Tells the backend which version, live bundle and push state this Android install is on, so the
 * admin App Devices page can show adoption. Runs on startup, resume and sign-in; a changed report
 * is sent at once, an unchanged one at most every six hours. Never throws.
 */
export async function checkInDevice(userKey) {
  if (!userKey || Capacitor.getPlatform() !== 'android') return false;
  if (inFlight) return inFlight;
  inFlight = (async () => {
    try {
      const report = await collectDeviceReport();
      if (!report) return false;
      let cache = null;
      try { cache = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'); } catch { /* ignore */ }
      if (isCheckInFresh(cache, userKey, report)) return false;
      await axiosInstance.post('/api/app/devices/check-in', report);
      try {
        localStorage.setItem(CACHE_KEY, JSON.stringify({ userKey, report: JSON.stringify(report), at: Date.now() }));
      } catch { /* the next start checks in again */ }
      return true;
    } catch {
      return false;
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}
