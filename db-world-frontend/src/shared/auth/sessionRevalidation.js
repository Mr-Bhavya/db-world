import axiosInstance, { isAuthFailure, refreshAccessToken } from '@shared/components/ui/utils/AxiosInstants';
import { accessTokenExpiringSoon, clearSession, decodeAccessToken, getAccessToken, hasStoredSession } from './tokenStore';
import constants from '@shared/constants';

const APP_ROLES = [constants.OWNER_USER_ROLE, constants.ADMIN_USER_ROLE, constants.VIEWER_USER_ROLE];

export function watchSession({ getAuth, onValidated, nativeApp = null }) {
  let stopped = false;
  let foreground = true;
  let pending = null;
  let nativeListener;
  const eligible = (auth) => auth.isAuthenticated && !auth.loading && !auth.locked && !auth.offline;

  const check = ({ forceRefresh = false } = {}) => {
    const started = getAuth();
    if (stopped || !foreground || !eligible(started) || !hasStoredSession()) return Promise.resolve();
    if (pending) return pending;
    const isCurrent = () => !stopped && eligible(getAuth()) && getAuth().user === started.user;
    pending = (async () => {
      try {
        if (forceRefresh || accessTokenExpiringSoon()) await refreshAccessToken();
        if (!isCurrent()) return;
        const { data } = await axiosInstance.get('/api/auth/verify', { timeout: 15_000 });
        if (!isCurrent()) return;
        const role = data?.data?.roles?.find(value => APP_ROLES.includes(value));
        if (!role) throw new Error('Session verification returned no supported role');
        // Verify reads the database, not the old JWT. Refresh before exposing newly granted UI.
        if (decodeAccessToken()?.role !== role) await refreshAccessToken();
        const currentRole = decodeAccessToken()?.role;
        if (!APP_ROLES.includes(currentRole)) throw new Error('Refreshed session returned no supported role');
        if (isCurrent()) onValidated({ token: getAccessToken(), role: currentRole });
      } catch (error) {
        if (!isCurrent()) return;
        if (isAuthFailure(error)) {
          await clearSession();
          if (isCurrent()) window.dispatchEvent(new CustomEvent('auth:force-logout'));
        } else {
          console.warn('Session revalidation deferred until connectivity recovers', error);
        }
      } finally {
        pending = null;
      }
    })();
    return pending;
  };

  const onVisible = () => {
    if (document.visibilityState === 'visible') void check();
  };
  const onOnline = () => { void check(); };
  const interval = window.setInterval(onVisible, 60_000);
  window.addEventListener('focus', onVisible);
  window.addEventListener('online', onOnline);
  document.addEventListener('visibilitychange', onVisible);
  if (nativeApp) {
    void nativeApp.addListener('appStateChange', ({ isActive }) => {
      foreground = isActive;
      if (isActive) void check({ forceRefresh: true });
    }).then(listener => {
      if (stopped) void listener.remove();
      else nativeListener = listener;
    }).catch(error => console.warn('Could not subscribe to native session resume events', error));
  }

  return () => {
    stopped = true;
    window.clearInterval(interval);
    window.removeEventListener('focus', onVisible);
    window.removeEventListener('online', onOnline);
    document.removeEventListener('visibilitychange', onVisible);
    void nativeListener?.remove();
  };
}
