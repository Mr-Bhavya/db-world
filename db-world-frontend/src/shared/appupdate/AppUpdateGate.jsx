import React, { useCallback, useEffect, useState } from 'react';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { Browser } from '@capacitor/browser';
import { App as CapacitorApp } from '@capacitor/app';
import SystemUpdateAltRoundedIcon from '@mui/icons-material/SystemUpdateAltRounded';
import axiosInstance from '@shared/components/ui/utils/AxiosInstants';
import { getApiBaseUrl } from '@shared/config/apiBaseUrl';
import AppPromoDialog from '@shared/components/AppPromoDialog';
import { useAuth } from '@features/auth/context/Authentication';

const AppUpdate = registerPlugin('AppUpdate');

// Pretty-print the release size when the backend reports it (0 / missing → hidden).
function formatSize(bytes) {
  if (!bytes || bytes < 1024) return null;
  const mb = bytes / (1024 * 1024);
  return mb >= 1 ? `${mb.toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`;
}

/**
 * What to do with an update that targets the "admin" audience, given the current auth snapshot.
 *
 * <p>Three outcomes, and the third is the one whose absence caused the bug:
 * <ul>
 *   <li>{@code 'show'}: a confirmed ADMIN/OWNER.</li>
 *   <li>{@code 'discard'}: a confirmed non-admin. A real answer, so stop holding the update.</li>
 *   <li>{@code 'wait'}: no answer YET. Either the initial verify is still running, or the app is
 *       biometric-locked, or nobody is signed in and still might be.</li>
 * </ul>
 *
 * <p>`locked` matters as much as `loading`. With biometric unlock enabled the auth context starts
 * at <code>{ ...INITIAL_AUTH, loading: false, locked: true }</code>: loading is already false
 * while role is still null, because the fingerprint prompt has not been answered. Treating that as
 * "resolved, not an admin" discarded the update before the user could possibly have unlocked.
 *
 * @param {{loading?: boolean, locked?: boolean, isAuthenticated?: boolean, role?: string}} auth
 * @returns {'show'|'discard'|'wait'}
 */
export function adminAudienceDecision(auth) {
  if (auth?.loading || auth?.locked) return 'wait';
  const role = String(auth?.role ?? '').replace(/^ROLE_/i, '').trim().toUpperCase();
  if (role === 'ADMIN' || role === 'OWNER') return 'show';
  return auth?.isAuthenticated ? 'discard' : 'wait';
}

export function isUpdateRequired(installedCode, minSupportedCode) {
  return Number.isSafeInteger(installedCode) && installedCode > 0
    && Number.isSafeInteger(minSupportedCode) && minSupportedCode > 0
    && installedCode < minSupportedCode;
}

export function shouldOpenBrowserForUpdateFailure(cause) {
  const code = String(cause?.code ?? '').toUpperCase();
  const message = String(cause?.message ?? '');
  return code === 'DOWNLOAD_START_FAILED'
    || /Could not start update download|Download storage is unavailable|valid HTTPS URL and version code are required|not implemented on android/i.test(message);
}

/**
 * Self-update gate for the sideloaded Android app. On launch it asks the
 * backend for the latest published build (GET /api/app/version) and, if newer
 * than the installed versionCode, shows the shared AppPromoDialog. Tapping
 * Update downloads the APK and hands off to the system installer (native
 * AppUpdate plugin). Only an installed build below minSupportedCode renders
 * the dialog non-dismissable. No-op on web.
 *
 * releaseAudience logic:
 *   "all"   → prompt shown immediately to every user (default, same as before)
 *   "admin" → prompt deferred until auth resolves; only ADMIN / OWNER see it
 * minSupportedCode floor always overrides the audience filter: if the installed
 * build is dangerously old, every user is force-prompted regardless.
 */
export default function AppUpdateGate() {
  const { auth } = useAuth();

  const [info, setInfo] = useState(null);           // latest build + computed `mandatory`
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [download, setDownload] = useState(null);
  const [needsPerm, setNeedsPerm] = useState(false);
  const [error, setError] = useState(null);
  const [browserFallback, setBrowserFallback] = useState(false);
  // Holds a fetched update that targets "admin" audience until auth is ready.
  const [pendingAdminUpdate, setPendingAdminUpdate] = useState(null);

  // Check for a newer build once on mount (Android only).
  useEffect(() => {
    if (Capacitor.getPlatform() !== 'android') return undefined;
    let cancelled = false;
    (async () => {
      try {
        const cur = await CapacitorApp.getInfo();             // { build, version }
        const curCode = Number(cur?.build);
        if (!Number.isSafeInteger(curCode) || curCode <= 0) {
          throw new Error('Installed Android version code is unavailable');
        }
        const res = await axiosInstance.get('/api/app/version');
        const latest = res?.data?.data ?? res?.data;
        if (cancelled || !latest || typeof latest.versionCode !== 'number') return;
        if (latest.versionCode <= curCode) return;

        const isBelowFloor = isUpdateRequired(curCode, latest.minSupportedCode);
        const audience = latest.releaseAudience ?? 'all';

        // Floor override: everyone must update regardless of audience.
        if (audience === 'all' || isBelowFloor) {
          setInfo({ ...latest, mandatory: isBelowFloor });
          setOpen(true);
        } else {
          // "admin" audience: wait for auth to resolve before deciding.
          setPendingAdminUpdate({ ...latest, _curCode: curCode });
        }
      } catch (cause) {
        console.warn('Android update check failed; the app remains available.', cause);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  /**
   * Once auth is ready, evaluate any deferred admin-audience update.
   *
   * <p>"Ready" has to include `locked`, not just `loading`. When biometric unlock is enabled the
   * context starts the session at `{ ...INITIAL_AUTH, loading: false, locked: true }`: loading is
   * ALREADY false while the role is still null, because the user has not unlocked yet. The old
   * condition read that as "auth resolved, role is not admin", and then consumed the pending
   * update permanently. The dialog was thrown away before the fingerprint prompt had even been
   * answered, so an admin on a biometric-locked phone could never see an admin-audience release.
   *
   * <p>That is why this looked like a regression after v3.0.26: every release up to it shipped
   * `releaseAudience: "all"`, which takes the immediate path above and never touches this effect.
   * v3.0.27 and v3.0.28 were both published admin-only, which routed them straight into the bug.
   *
   * <p>Consumption is now tied to getting a real ANSWER. A signed-in non-admin is a definitive no.
   * An anonymous visitor is not an answer at all: they may still sign in this session, so the
   * update keeps waiting rather than being discarded, which also covers "use password instead".
   */
  useEffect(() => {
    if (!pendingAdminUpdate) return;
    const decision = adminAudienceDecision(auth);
    if (decision === 'wait') return;
    if (decision === 'show') {
      setInfo({ ...pendingAdminUpdate, mandatory: false });
      setOpen(true);
    }
    setPendingAdminUpdate(null);
  }, [pendingAdminUpdate, auth]);

  useEffect(() => {
    if (Capacitor.getPlatform() !== 'android' || !info) return undefined;
    let cancelled = false;
    const refresh = async () => {
      try {
        const state = await AppUpdate.getDownload();
        if (!cancelled) setDownload(state?.versionCode === info.versionCode ? state : null);
      } catch (cause) {
        console.warn('Could not read Android update download state.', cause);
        if (!cancelled) setError('Could not check the download. Please try again.');
      }
    };
    refresh();
    const timer = setInterval(refresh, 2000);
    return () => { cancelled = true; clearInterval(timer); };
  }, [info]);

  const startUpdate = useCallback(async () => {
    if (!info) return;
    setBusy(true); setError(null); setNeedsPerm(false); setBrowserFallback(false);
    try {
      if (download?.status === 'ready') {
        const result = await AppUpdate.installDownloadedApk();
        if (result?.status === 'needs_permission') setNeedsPerm(true);
      } else {
        if (!info.apkUrl) throw new Error('Update download URL is missing');
        const base = getApiBaseUrl();
        const url = info.apkUrl.startsWith('http') ? info.apkUrl : `${base}${info.apkUrl}`;
        const state = await AppUpdate.downloadApk({
          url, versionCode: info.versionCode, sha256: info.sha256 || '',
        });
        setDownload(state);
      }
    } catch (cause) {
      console.warn('Android update failed.', cause);
      if (cause?.code === 'INVALID_APK') {
        setDownload(null);
        setError('The downloaded update could not be verified. Please download it again.');
      } else if (shouldOpenBrowserForUpdateFailure(cause)) {
        try {
          await Browser.open({ url: info.apkUrl.startsWith('http') ? info.apkUrl : `${getApiBaseUrl()}${info.apkUrl}` });
          setBrowserFallback(true);
          setError(null);
        } catch {
          setError('Android could not start the update and the browser download could not be opened. Copy the APK link from the website.');
        }
      } else if (cause?.code === 'DOWNLOAD_REPLACE_FAILED') {
        setError('A previous update is locked. Clear DB World storage for app downloads, then retry.');
      } else {
        setError(cause?.message || 'Could not start the update. Please try again.');
      }
    } finally {
      setBusy(false);
    }
  }, [info, download]);

  if (!open || !info) return null;

  const size = formatSize(info.sizeBytes);
  const chip = [info.versionName && `v${info.versionName}`, size].filter(Boolean).join(' · ') || null;

  // One inline status line: hard error > permission hint > mandatory notice.
  const downloading = download?.status === 'downloading' || download?.status === 'paused';
  const note = error
    ? { tone: 'error', text: error }
    : browserFallback
      ? { tone: 'warning', text: 'Android could not start the in-app downloader. The APK was opened in your browser. Open Downloads when it finishes, then confirm installation.' }
    : download?.status === 'failed'
      ? { tone: 'error', text: download.message || 'The download failed. Please try again.' }
    : needsPerm
      ? { tone: 'warning', text: 'Allow “Install unknown apps” for DB-World in the settings that just opened, then tap Install again.' }
    : download?.status === 'paused'
      ? { tone: 'warning', text: download?.message || 'Android is waiting to continue the update.' }
    : downloading
      ? { tone: 'warning', text: 'Downloading in the background. Reopen the app to return to this screen.' }
      : info.mandatory
        ? { tone: 'warning', text: 'This update is required to keep using the app.' }
        : null;

  return (
    <AppPromoDialog
      open
      dismissible={!info.mandatory}
      onClose={() => setOpen(false)}
      icon={<SystemUpdateAltRoundedIcon />}
      title="Update available"
      chip={chip}
      subtitle={download?.status === 'ready' ? 'The update is downloaded. Android will ask you to confirm installation.' : 'Download in the background using Wi-Fi or mobile data. Android will ask you to confirm installation.'}
      body={info.changelog || null}
      note={note}
      progress={downloading ? download?.progress : null}
      showIndeterminate={downloading && !Number.isFinite(download?.progress)}
      progressLabel={download?.status === 'paused' ? 'Download paused' : 'Downloading update'}
      busy={busy}
      primaryDisabled={downloading}
      primaryLabel={busy ? 'Please wait' : downloading ? 'Downloading' : download?.status === 'ready' ? 'Install update' : 'Download update'}
      onPrimary={startUpdate}
      secondaryLabel={info.mandatory ? undefined : 'Later'}
      onSecondary={() => setOpen(false)}
    />
  );
}
