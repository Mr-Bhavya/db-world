import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readLockPreferences, saveLockPreferences, shouldRelock, verifyPrivacyOwner } from './appLockPreferences';

const mocks = vi.hoisted(() => ({ getLockPreferences: vi.fn(), setLockPreferences: vi.fn(), verify: vi.fn() }));
vi.mock('@capacitor/core', () => ({ Capacitor: { getPlatform: () => 'android' }, registerPlugin: () => mocks }));
vi.mock('@platform/android/biometric', () => ({ verifyDeviceOwner: (...args) => mocks.verify(...args) }));

beforeEach(() => {
  vi.clearAllMocks();
  const data = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: (key) => data.delete(key),
  });
  vi.stubGlobal('window', { dispatchEvent: vi.fn() });
});

describe('privacy lock opt-in', () => {
  it('hydrates native preferences with a fresh disabled default and no account binding', async () => {
    mocks.getLockPreferences.mockResolvedValue({ timeoutMs: -1 });
    expect(await readLockPreferences()).toEqual({ timeoutMs: -1, owner: null });
  });
  it('persists account binding only after native persistence succeeds, then resets on logout', async () => {
    mocks.setLockPreferences.mockResolvedValue({ timeoutMs: 60000 });
    await saveLockPreferences(60000, 'user-one');
    mocks.getLockPreferences.mockResolvedValue({ timeoutMs: 60000 });
    expect(await readLockPreferences()).toEqual({ timeoutMs: 60000, owner: 'user-one' });
    await saveLockPreferences(-1, null);
    mocks.getLockPreferences.mockResolvedValue({ timeoutMs: -1 });
    expect(await readLockPreferences()).toEqual({ timeoutMs: -1, owner: null });
    expect(mocks.setLockPreferences).toHaveBeenLastCalledWith({ timeoutMs: -1 });
  });
  it('does not silently enable a lock when native persistence fails', async () => {
    mocks.setLockPreferences.mockRejectedValueOnce(new Error('bridge unavailable'));
    await expect(saveLockPreferences(0, 'user-one')).rejects.toThrow('bridge unavailable');
    expect(localStorage.getItem('dbworld_privacy_lock_owner')).toBeNull();
  });
  it('shares an in-flight native prompt and propagates lockout rather than granting access', async () => {
    let reject;
    mocks.verify.mockReturnValueOnce(new Promise((_, no) => { reject = no; }));
    const first = verifyPrivacyOwner('Unlock');
    const second = verifyPrivacyOwner('Unlock');
    expect(first).toBe(second);
    reject({ code: 4 });
    await expect(first).rejects.toEqual({ code: 4 });
    await expect(second).rejects.toEqual({ code: 4 });
    expect(mocks.verify).toHaveBeenCalledTimes(1);
  });
  it('honors disabled, immediate, and timed resume boundaries', () => {
    expect(shouldRelock(-1, 0, 900000)).toBe(false);
    expect(shouldRelock(0, null, 100)).toBe(false);
    expect(shouldRelock(0, 100, 100)).toBe(true);
    expect(shouldRelock(60000, 100, 60099)).toBe(false);
    expect(shouldRelock(60000, 100, 60100)).toBe(true);
    expect(shouldRelock(300000, 100, 300100)).toBe(true);
  });
});
