import { Capacitor, CapacitorHttp, registerPlugin } from '@capacitor/core';
import { App } from '@capacitor/app';
import { LiveUpdate } from '@capawesome/capacitor-live-update';

import axiosInstance from '@shared/components/ui/utils/AxiosInstants';
import { getInstallId } from '@shared/device/installId';
import { isInRollout } from '@shared/device/rolloutBucket';

const AppUpdate = registerPlugin('AppUpdate');
const MANIFEST_URL = 'https://db-world.in/android-updates/latest.json';
const WATERMARK_KEY = 'dbworld-live-update-revision';
/** Bundle that failed and was rolled back; reported in the device check-in. */
export const ROLLBACK_KEY = 'dbworld-live-rollback';
const ROLLBACK_RESTORED_KEY = 'dbworld-live-rollback-restored';
const WITHDRAWN_BUNDLE_KEY = 'dbworld-live-withdrawn';

function decodeBase64(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) {
    throw new Error('Invalid live update encoding');
  }
  return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
}

const FINGERPRINT = /^[a-f0-9]{64}$/;

/**
 * Staged rollout set by an admin. A device outside the current percentage, or any device while
 * the rollout is paused, keeps its bundle and asks again on the next resume. If the setting
 * cannot be read the device waits too: holding back is the safe side of a staged release.
 */
export async function mayTakeBundle(bundleId, fetchRollout = fetchLiveRollout) {
  let rollout;
  try {
    rollout = await fetchRollout();
  } catch {
    return false;
  }
  return isInRollout(rollout, getInstallId(), bundleId);
}

export async function applyBundleWithdrawal(bundleId) {
  if (!bundleId || !Capacitor.isPluginAvailable('LiveUpdate')) return false;
  const [current, next, downloaded] = await Promise.all([
    LiveUpdate.getCurrentBundle(), LiveUpdate.getNextBundle(), LiveUpdate.getDownloadedBundles(),
  ]);
  const active = current.bundleId === bundleId;
  const staged = next.bundleId === bundleId;
  const saved = downloaded.bundleIds.includes(bundleId);
  if (!active && !staged && !saved) {
    localStorage.setItem(WITHDRAWN_BUNDLE_KEY, bundleId);
    return false;
  }
  localStorage.setItem(WITHDRAWN_BUNDLE_KEY, bundleId);
  if (active) {
    await LiveUpdate.reset();
    await LiveUpdate.reload();
    return true;
  }
  if (staged) await LiveUpdate.setNextBundle({ bundleId: null });
  if (saved) await LiveUpdate.deleteBundle({ bundleId });
  return true;
}

export function isWithdrawnBundle(bundleId) {
  try { return Boolean(bundleId) && localStorage.getItem(WITHDRAWN_BUNDLE_KEY) === bundleId; }
  catch { return false; }
}

async function fetchLiveRollout() {
  const response = await axiosInstance.get('/api/app/live-rollout', { timeout: 10000 });
  return response?.data?.data;
}

/** Remembers a rolled-back bundle until a different bundle starts successfully. */
export function recordRollback(result) {
  try {
    if (result?.rollback) {
      if (result.previousBundleId) localStorage.setItem(ROLLBACK_KEY, result.previousBundleId);
      localStorage.setItem(ROLLBACK_RESTORED_KEY, result.currentBundleId ?? 'builtin');
      return;
    }
    const restored = localStorage.getItem(ROLLBACK_RESTORED_KEY);
    if (restored && restored !== (result?.currentBundleId ?? 'builtin')) {
      localStorage.removeItem(ROLLBACK_KEY);
      localStorage.removeItem(ROLLBACK_RESTORED_KEY);
    }
  } catch {
    /* storage unavailable: the dashboard simply misses this rollback */
  }
}

export async function verifyLiveManifest(envelope, publicKey, nativeFingerprint) {
  const payload = decodeBase64(envelope?.payload);
  const signature = decodeBase64(envelope?.signature);
  const key = await crypto.subtle.importKey('spki', decodeBase64(publicKey),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, signature, payload);
  if (!valid) throw new Error('Live update manifest signature is invalid');
  const manifest = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(payload));
  if (manifest.format !== 1 || !Number.isSafeInteger(manifest.revision) || manifest.revision <= 0
      || typeof manifest.nativeFingerprint !== 'string' || !FINGERPRINT.test(manifest.nativeFingerprint)
      || typeof nativeFingerprint !== 'string' || !FINGERPRINT.test(nativeFingerprint)
      || !/^[a-f0-9]{64}$/.test(manifest.bundleId)
      || typeof manifest.signature !== 'string'
      || !/^[A-Za-z0-9+/]+={0,2}$/.test(manifest.signature)
      || manifest.url !== `https://db-world.in/android-updates/${manifest.bundleId}.zip`) {
    throw new Error('Live update manifest is invalid');
  }
  // A bundle built against different native code or plugins waits for the next APK instead.
  if (manifest.nativeFingerprint !== nativeFingerprint) return null;
  return manifest;
}

export async function checkForLiveUpdate() {
  const rollout = await fetchLiveRollout();
  if (rollout?.withdrawnBundleId
      && await applyBundleWithdrawal(rollout.withdrawnBundleId)) return;

  const [{ publicKey, nativeFingerprint }, response] = await Promise.all([
    AppUpdate.getLiveUpdateKey(),
    CapacitorHttp.get({
      url: MANIFEST_URL, headers: { 'Cache-Control': 'no-cache' },
      connectTimeout: 15000, readTimeout: 15000,
    }),
  ]);
  if (response.status !== 200) throw new Error(`Live update manifest returned HTTP ${response.status}`);
  const envelope = typeof response.data === 'string' ? JSON.parse(response.data) : response.data;
  const manifest = await verifyLiveManifest(envelope, publicKey, nativeFingerprint);
  if (!manifest) return;

  const stored = JSON.parse(localStorage.getItem(WATERMARK_KEY) || 'null');
  if (stored && (manifest.revision < stored.revision
      || (manifest.revision === stored.revision && manifest.bundleId !== stored.bundleId))) {
    throw new Error('Live update manifest is older than the last accepted release');
  }
  const [current, next, blocked, downloaded] = await Promise.all([
    LiveUpdate.getCurrentBundle(), LiveUpdate.getNextBundle(),
    LiveUpdate.getBlockedBundles(), LiveUpdate.getDownloadedBundles(),
  ]);
  if (rollout?.withdrawnBundleId === manifest.bundleId) return;
  if (isWithdrawnBundle(manifest.bundleId)) return;
  if (blocked.bundleIds.includes(manifest.bundleId)) {
    throw new Error('The live update was previously rolled back');
  }
  if (current.bundleId !== manifest.bundleId && next.bundleId !== manifest.bundleId) {
    if (!(await mayTakeBundle(manifest.bundleId, async () => rollout))) return;
    if (!downloaded.bundleIds.includes(manifest.bundleId)) {
      await LiveUpdate.downloadBundle({
        url: manifest.url, bundleId: manifest.bundleId, signature: manifest.signature, artifactType: 'zip',
      });
    }
    await AppUpdate.stageLiveBundle({ bundleId: manifest.bundleId });
    await LiveUpdate.setNextBundle({ bundleId: manifest.bundleId });
  }
  localStorage.setItem(WATERMARK_KEY, JSON.stringify({
    revision: manifest.revision, bundleId: manifest.bundleId,
  }));
}

export function startLiveUpdates() {
  if (Capacitor.getPlatform() !== 'android' || !Capacitor.isPluginAvailable('LiveUpdate')) {
    return () => {};
  }
  let stopped = false;
  let checking = false;
  let listener;
  const check = async () => {
    if (stopped || checking) return;
    checking = true;
    try {
      await checkForLiveUpdate();
    } catch (cause) {
      console.warn('Live update check failed; the current bundle remains in use.', cause);
    } finally {
      checking = false;
    }
  };
  (async () => {
    try {
      const result = await LiveUpdate.ready();
      await AppUpdate.liveBundleReady();
      recordRollback(result);
      if (result.rollback) console.warn('The previous live update was rolled back.');
      if (stopped) return;
      listener = await App.addListener('appStateChange', ({ isActive }) => {
        if (isActive) check();
      });
      if (stopped) {
        await listener.remove();
        return;
      }
      await check();
    } catch (cause) {
      console.warn('Live update startup failed; the bundled app remains available.', cause);
    }
  })();
  return () => {
    stopped = true;
    listener?.remove();
  };
}
