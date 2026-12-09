import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  auth: {}, slots: [], index: 0, effects: [], preferences: null, verify: vi.fn(),
  save: vi.fn(), logout: vi.fn(), listeners: [], inert: vi.fn(), removeInert: vi.fn(),
}));
vi.mock('react', async (original) => {
  const react = await original();
  const changed = (a, b) => !a || !b || a.some((value, index) => value !== b[index]);
  return { ...react,
    useState(initial) {
      const index = h.index++;
      if (!(index in h.slots)) h.slots[index] = typeof initial === 'function' ? initial() : initial;
      return [h.slots[index], (next) => { h.slots[index] = next; }];
    },
    useRef(current) {
      const index = h.index++;
      return h.slots[index] ?? (h.slots[index] = { current });
    },
    useCallback(callback, deps) {
      const index = h.index++;
      if (changed(h.slots[index]?.deps, deps)) h.slots[index] = { callback, deps };
      return h.slots[index].callback;
    },
    useEffect(effect, deps) {
      const index = h.index++;
      if (!changed(h.slots[index]?.deps, deps)) return;
      h.effects.push(() => {
        h.slots[index]?.cleanup?.();
        h.slots[index] = { deps, cleanup: effect() };
      });
    },
  };
});
vi.mock('@mui/material', () => Object.fromEntries(['Box', 'Button', 'DialogActions', 'DialogContent', 'DialogTitle', 'Typography'].map((name) => [name, name])));
vi.mock('@mui/icons-material/LockRounded', () => ({ default: 'lock-icon' }));
vi.mock('@shared/theme', () => ({ useT: () => ({}) }));
vi.mock('@shared/components/SheetDialog', () => ({ default: 'sheet-dialog' }));
vi.mock('@shared/platform/platform', () => ({ isAndroid: true }));
vi.mock('./context/Authentication', () => ({ useAuth: () => ({ auth: h.auth, logout: h.logout }) }));
vi.mock('@platform/android/biometric', () => ({ classifyBiometricError: () => 'lockedOut' }));
vi.mock('@platform/android/backInterceptors', () => ({ addBackInterceptor: () => () => {} }));
vi.mock('@capacitor/app', () => ({ App: { addListener: vi.fn(async (_event, callback) => {
  h.listeners.push(callback);
  return { remove: vi.fn() };
}) } }));
vi.mock('./appLockPreferences', () => ({
  LOCK_PREFERENCES_EVENT: 'lock-change', isPrivacyPromptActive: () => false,
  readLockPreferences: async () => h.preferences, saveLockPreferences: (...args) => h.save(...args),
  verifyPrivacyOwner: (...args) => h.verify(...args),
  shouldRelock: (timeout, at, now = Date.now()) => timeout >= 0 && at !== null && now - at >= timeout,
}));
import AppLockGate from './AppLockGate';
async function render() {
  let result;
  for (let pass = 0; pass < 5; pass += 1) {
    h.index = 0;
    result = AppLockGate();
    h.effects.splice(0).forEach((effect) => effect());
    await Promise.resolve();
    await Promise.resolve();
  }
  return result;
}
beforeEach(() => {
  vi.clearAllMocks();
  h.slots = []; h.index = 0; h.effects = []; h.listeners = [];
  h.auth = { isAuthenticated: true, loading: false, locked: false, user: { id: 'one' } };
  h.preferences = { timeoutMs: -1, owner: null };
  h.verify.mockResolvedValue(true);
  h.save.mockResolvedValue(undefined);
  h.logout.mockResolvedValue(undefined);
  vi.stubGlobal('window', { addEventListener: vi.fn(), removeEventListener: vi.fn() });
  vi.stubGlobal('document', { getElementById: () => ({ setAttribute: h.inert, removeAttribute: h.removeInert }) });
});
describe('authenticated privacy gate', () => {
  it('does not force privacy authentication on a fresh install or a guest', async () => {
    expect(await render()).toBeNull();
    h.auth = { isAuthenticated: false, loading: false };
    expect(await render()).toBeNull();
    expect(h.verify).not.toHaveBeenCalled();
  });
  it('covers an authenticated cold start and keeps lockout covered without bypass', async () => {
    h.preferences = { timeoutMs: 60000, owner: 'one' };
    h.verify.mockRejectedValue({ code: 4 });
    const cover = await render();
    expect(cover).not.toBeNull();
    expect(cover.props.fullScreen).toBe(true);
    expect(cover.props.disableBack).toBe(true);
    expect(h.verify).toHaveBeenCalledOnce();
    expect(h.inert).toHaveBeenCalledWith('inert', '');
  });
  it('waits for session verification before prompting over an authenticated cold start', async () => {
    h.preferences = { timeoutMs: 60000, owner: 'one' };
    h.auth.loading = true;
    expect(await render()).not.toBeNull();
    expect(h.verify).not.toHaveBeenCalled();
    h.auth.loading = false;
    expect(await render()).toBeNull();
    expect(h.verify).toHaveBeenCalledOnce();
  });
  it('lets cold biometric login own verification and avoids a second privacy prompt after login', async () => {
    h.preferences = { timeoutMs: 0, owner: 'one' };
    h.auth = { ...h.auth, isAuthenticated: false, locked: true };
    expect(await render()).toBeNull();
    h.auth = { ...h.auth, isAuthenticated: true, locked: false };
    expect(await render()).toBeNull();
    expect(h.verify).not.toHaveBeenCalled();
  });
  it('resets the native opt-in on logout or account switch instead of trapping another user', async () => {
    h.preferences = { timeoutMs: 0, owner: 'another-account' };
    expect(await render()).toBeNull();
    expect(h.save).toHaveBeenCalledWith(-1, null);
    expect(h.verify).not.toHaveBeenCalled();
  });
  it('surfaces recovery sign-out failure without an unhandled rejection', async () => {
    h.preferences = { timeoutMs: 0, owner: 'one' };
    h.verify.mockRejectedValue({ code: 4 });
    h.logout.mockRejectedValue(new Error('offline'));
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const find = (element, predicate) => {
      if (!element || typeof element !== 'object') return undefined;
      if (predicate(element)) return element;
      for (const child of [element.props?.children].flat(Infinity)) {
        const found = find(child, predicate);
        if (found) return found;
      }
      return undefined;
    };
    try {
      const cover = await render();
      const signOut = find(cover, element => element.type === 'Button' && element.props.children === 'Sign out');
      await expect(signOut.props.onClick()).resolves.toBeUndefined();
      const updated = await render();
      expect(find(updated, element => element.props?.role === 'alert').props.children)
        .toContain('Could not finish signing out');
      expect(h.save).not.toHaveBeenCalled();
      expect(logged).toHaveBeenCalled();
    } finally { logged.mockRestore(); }
  });
});
