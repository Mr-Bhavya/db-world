import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { watchSession } from './sessionRevalidation';
import axiosInstance, { refreshAccessToken } from '@shared/components/ui/utils/AxiosInstants';
import { accessTokenExpiringSoon, clearSession, decodeAccessToken, hasStoredSession } from './tokenStore';

vi.mock('@shared/components/ui/utils/AxiosInstants', () => ({
  default: { get: vi.fn() },
  refreshAccessToken: vi.fn(),
  isAuthFailure: error => [401, 403].includes(error?.response?.status),
}));
vi.mock('./tokenStore', () => ({
  accessTokenExpiringSoon: vi.fn(),
  clearSession: vi.fn(),
  decodeAccessToken: vi.fn(),
  getAccessToken: () => 'current-token',
  hasStoredSession: vi.fn(),
}));

let auth;
let onValidated;
let stop;
let resume;
let remove;
const flush = async () => { await vi.advanceTimersByTimeAsync(0); };
const focus = () => window.dispatchEvent(new Event('focus'));

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetAllMocks();
  const win = new EventTarget();
  win.setInterval = setInterval;
  win.clearInterval = clearInterval;
  vi.stubGlobal('window', win);
  vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }));
  vi.stubGlobal('CustomEvent', class extends Event {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  auth = { isAuthenticated: true, user: { userId: 7 }, loading: false, locked: false, offline: false };
  onValidated = vi.fn();
  remove = vi.fn();
  hasStoredSession.mockReturnValue(true);
  accessTokenExpiringSoon.mockReturnValue(false);
  decodeAccessToken.mockReturnValue({ role: 'VIEWER' });
  axiosInstance.get.mockResolvedValue({ data: { data: { roles: ['VIEWER'] } } });
  refreshAccessToken.mockResolvedValue('current-token');
});

afterEach(() => {
  stop?.();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function start(native = false) {
  stop = watchSession({
    getAuth: () => auth,
    onValidated,
    nativeApp: native ? {
      addListener: vi.fn(async (_event, handler) => {
        resume = handler;
        return { remove };
      }),
    } : null,
  });
}

describe('foreground session revalidation', () => {
  it('picks up a promotion without reloading and refreshes the JWT first', async () => {
    axiosInstance.get.mockResolvedValue({ data: { data: { roles: ['ADMIN'] } } });
    refreshAccessToken.mockImplementation(async () => decodeAccessToken.mockReturnValue({ role: 'ADMIN' }));
    start();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(refreshAccessToken).toHaveBeenCalledTimes(1);
    expect(onValidated).toHaveBeenCalledWith({ token: 'current-token', role: 'ADMIN' });
  });

  it('refreshes on Android resume even when the access token is not expiring', async () => {
    start(true);
    resume({ isActive: true });
    await flush();
    expect(refreshAccessToken).toHaveBeenCalledTimes(1);
    expect(axiosInstance.get).toHaveBeenCalledWith('/api/auth/verify', { timeout: 15_000 });
    stop();
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it('coalesces overlapping foreground checks and stops polling while hidden', async () => {
    let resolve;
    axiosInstance.get.mockReturnValue(new Promise(done => { resolve = done; }));
    start();
    focus();
    focus();
    expect(axiosInstance.get).toHaveBeenCalledTimes(1);
    resolve({ data: { data: { roles: ['VIEWER'] } } });
    await flush();
    document.visibilityState = 'hidden';
    await vi.advanceTimersByTimeAsync(120_000);
    expect(axiosInstance.get).toHaveBeenCalledTimes(1);
  });

  it('does not contact the server from locked, offline or signed-out sessions', async () => {
    start(true);
    for (const state of [{ locked: true }, { offline: true }, { isAuthenticated: false }, { loading: true }]) {
      const previous = auth;
      auth = { ...previous, ...state };
      resume({ isActive: true });
      await flush();
      auth = previous;
    }
    expect(refreshAccessToken).not.toHaveBeenCalled();
    expect(axiosInstance.get).not.toHaveBeenCalled();
  });

  it('ends a genuinely revoked session immediately on resume', async () => {
    refreshAccessToken.mockRejectedValue({ response: { status: 401 } });
    const forcedLogout = vi.fn();
    window.addEventListener('auth:force-logout', forcedLogout);
    start(true);
    resume({ isActive: true });
    await flush();
    expect(clearSession).toHaveBeenCalledTimes(1);
    expect(forcedLogout).toHaveBeenCalledTimes(1);
  });

  it('preserves the session on network failure and retries when connectivity returns', async () => {
    axiosInstance.get.mockRejectedValueOnce(new Error('offline'));
    start();
    focus();
    await flush();
    expect(clearSession).not.toHaveBeenCalled();
    expect(console.warn).toHaveBeenCalled();
    window.dispatchEvent(new Event('online'));
    await flush();
    expect(onValidated).toHaveBeenCalledTimes(1);
  });

  it('ignores a verification response after the account changes or the watcher stops', async () => {
    let reject;
    axiosInstance.get.mockReturnValue(new Promise((_resolve, fail) => { reject = fail; }));
    start();
    focus();
    auth = { ...auth, user: { userId: 8 } };
    reject({ response: { status: 401 } });
    await flush();
    expect(clearSession).not.toHaveBeenCalled();
    expect(onValidated).not.toHaveBeenCalled();
    stop();
    focus();
    expect(axiosInstance.get).toHaveBeenCalledTimes(1);
  });
});
