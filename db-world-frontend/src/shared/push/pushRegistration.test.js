import { beforeEach, describe, expect, it, vi } from 'vitest';

class MemoryStorage {
  constructor() { this.map = new Map(); }
  getItem(k) { return this.map.has(k) ? this.map.get(k) : null; }
  setItem(k, v) { this.map.set(k, String(v)); }
  removeItem(k) { this.map.delete(k); }
  clear() { this.map.clear(); }
}
globalThis.localStorage = new MemoryStorage();

vi.mock('./pushApi', () => ({
  registerPushToken: vi.fn(() => Promise.resolve({})),
  unregisterPushToken: vi.fn(() => Promise.resolve({})),
}));

const { registerPushToken, unregisterPushToken } = await import('./pushApi');
const { getLastPushToken, syncPushToken, unregisterPushOnLogout } = await import('./pushRegistration');

describe('push registration sync', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  it('registers once, then skips an identical registration until it goes stale', async () => {
    expect(await syncPushToken('tok-1', 'android', 'user-1')).toBe(true);
    expect(await syncPushToken('tok-1', 'android', 'user-1')).toBe(false);
    expect(registerPushToken).toHaveBeenCalledTimes(1);
    expect(registerPushToken.mock.calls[0][2]).toMatch(/^[A-Za-z0-9-]{8,64}$/);
  });

  it('registers again at once for a rotated token or another account', async () => {
    await syncPushToken('tok-1', 'android', 'user-1');
    await syncPushToken('tok-2', 'android', 'user-1');
    await syncPushToken('tok-2', 'android', 'user-2');
    expect(registerPushToken).toHaveBeenCalledTimes(3);
  });

  it('does nothing without a signed-in user', async () => {
    expect(await syncPushToken('tok-1', 'android', null)).toBe(false);
    expect(registerPushToken).not.toHaveBeenCalled();
  });

  it('unregisters the last token on logout and forgets it', async () => {
    await syncPushToken('tok-9', 'web', 'user-1');
    await unregisterPushOnLogout();
    expect(unregisterPushToken).toHaveBeenCalledWith('tok-9');
    expect(getLastPushToken()).toBeNull();
    await syncPushToken('tok-9', 'web', 'user-1');
    expect(registerPushToken).toHaveBeenCalledTimes(2);
  });
});
