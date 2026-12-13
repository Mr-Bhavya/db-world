import { webcrypto } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ROLLBACK_KEY, applyBundleWithdrawal, isWithdrawnBundle, mayTakeBundle,
  recordRollback, verifyLiveManifest,
} from './liveUpdate';

const liveUpdate = vi.hoisted(() => ({
  getCurrentBundle: vi.fn(),
  getNextBundle: vi.fn(),
  getDownloadedBundles: vi.fn(),
  setNextBundle: vi.fn(),
  deleteBundle: vi.fn(),
  reset: vi.fn(),
  reload: vi.fn(),
}));

vi.mock('@capacitor/core', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    Capacitor: {
      ...actual.Capacitor,
      isPluginAvailable: vi.fn((plugin) => plugin === 'LiveUpdate'),
    },
    registerPlugin: vi.fn(() => ({})),
  };
});

vi.mock('@capawesome/capacitor-live-update', () => ({ LiveUpdate: liveUpdate }));

class MemoryStorage {
  constructor() { this.map = new Map(); }
  getItem(k) { return this.map.has(k) ? this.map.get(k) : null; }
  setItem(k, v) { this.map.set(k, String(v)); }
  removeItem(k) { this.map.delete(k); }
  clear() { this.map.clear(); }
}
globalThis.localStorage = new MemoryStorage();

const NATIVE = 'b'.repeat(64);
const encode = (bytes) => Buffer.from(bytes).toString('base64');

async function signedManifest(overrides = {}) {
  const keys = await webcrypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true, ['sign', 'verify'],
  );
  const bundleId = 'a'.repeat(64);
  const payload = new TextEncoder().encode(JSON.stringify({
    format: 1, revision: 1, nativeFingerprint: NATIVE,
    bundleId, signature: 'YWJj', url: `https://db-world.in/android-updates/${bundleId}.zip`,
    ...overrides,
  }));
  const signature = await webcrypto.subtle.sign('RSASSA-PKCS1-v1_5', keys.privateKey, payload);
  const publicKey = await webcrypto.subtle.exportKey('spki', keys.publicKey);
  return { envelope: { payload: encode(payload), signature: encode(signature) }, publicKey: encode(publicKey) };
}

describe('live update manifest verification', () => {
  it('accepts a signed manifest only for APKs with the same native fingerprint', async () => {
    const { envelope, publicKey } = await signedManifest();
    expect(await verifyLiveManifest(envelope, publicKey, NATIVE)).toMatchObject({ revision: 1 });
    expect(await verifyLiveManifest(envelope, publicKey, 'c'.repeat(64))).toBeNull();
  });

  it('rejects builds without a native fingerprint', async () => {
    const { envelope, publicKey } = await signedManifest();
    await expect(verifyLiveManifest(envelope, publicKey, 'DISABLED')).rejects.toThrow('invalid');
  });

  it('rejects a modified payload even if it is valid JSON', async () => {
    const { envelope, publicKey } = await signedManifest();
    const payload = JSON.parse(Buffer.from(envelope.payload, 'base64').toString());
    payload.nativeFingerprint = 'c'.repeat(64);
    envelope.payload = encode(Buffer.from(JSON.stringify(payload)));
    await expect(verifyLiveManifest(envelope, publicKey, NATIVE)).rejects.toThrow('signature');
  });

  it('rejects a correctly signed manifest with an unsafe bundle URL', async () => {
    const { envelope, publicKey } = await signedManifest({ url: 'https://other.example/bundle.zip' });
    await expect(verifyLiveManifest(envelope, publicKey, NATIVE)).rejects.toThrow('invalid');
  });
});

describe('staged live rollout', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  it('holds the bundle back when the rollout is paused, at 0%, or cannot be read', async () => {
    expect(await mayTakeBundle('a'.repeat(64), async () => ({ percent: 100, paused: true }))).toBe(false);
    expect(await mayTakeBundle('a'.repeat(64), async () => ({ percent: 0, paused: false }))).toBe(false);
    expect(await mayTakeBundle('a'.repeat(64), async () => { throw new Error('offline'); })).toBe(false);
    expect(await mayTakeBundle('a'.repeat(64), async () => ({ percent: 100, paused: false }))).toBe(true);
  });

  it('records a withdrawn bundle so it cannot be downloaded again', () => {
    const withdrawn = 'f'.repeat(64);
    expect(isWithdrawnBundle(withdrawn)).toBe(false);
    localStorage.setItem('dbworld-live-withdrawn', withdrawn);
    expect(isWithdrawnBundle(withdrawn)).toBe(true);
    expect(isWithdrawnBundle('e'.repeat(64))).toBe(false);
  });

  it('resets an active withdrawn bundle before another manifest check can run', async () => {
    const withdrawn = 'f'.repeat(64);
    liveUpdate.getCurrentBundle.mockResolvedValue({ bundleId: withdrawn });
    liveUpdate.getNextBundle.mockResolvedValue({ bundleId: null });
    liveUpdate.getDownloadedBundles.mockResolvedValue({ bundleIds: [withdrawn] });

    await expect(applyBundleWithdrawal(withdrawn)).resolves.toBe(true);
    expect(liveUpdate.reset).toHaveBeenCalledOnce();
    expect(liveUpdate.reload).toHaveBeenCalledOnce();
    expect(isWithdrawnBundle(withdrawn)).toBe(true);
  });

  it('keeps a rollback on record until a different bundle starts cleanly', () => {
    recordRollback({ rollback: true, previousBundleId: 'bad', currentBundleId: 'good' });
    expect(localStorage.getItem(ROLLBACK_KEY)).toBe('bad');
    recordRollback({ rollback: false, currentBundleId: 'good' });
    expect(localStorage.getItem(ROLLBACK_KEY)).toBe('bad');
    recordRollback({ rollback: false, currentBundleId: 'newer' });
    expect(localStorage.getItem(ROLLBACK_KEY)).toBeNull();
  });
});
