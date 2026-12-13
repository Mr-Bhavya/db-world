import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getDeviceInfo: vi.fn(),
  liveAvailable: false,
  getCurrentBundle: vi.fn(),
  getNextBundle: vi.fn(),
  getDownloadedBundles: vi.fn(),
  getBlockedBundles: vi.fn(),
}));
vi.mock('@capacitor/core', () => ({
  Capacitor: { isPluginAvailable: () => mocks.liveAvailable },
  registerPlugin: () => mocks,
}));
vi.mock('@capacitor/app', () => ({ App: { getInfo: async () => ({ build: '100', version: '3.0' }) } }));
vi.mock('@capawesome/capacitor-live-update', () => ({ LiveUpdate: mocks }));
vi.mock('@shared/components/ui/utils/AxiosInstants', () => ({ default: {} }));
vi.mock('@shared/appupdate/liveUpdate', () => ({ ROLLBACK_KEY: 'rollback' }));
vi.mock('@shared/push/nativePush', () => ({ nativeCheckPermission: async () => 'granted' }));
vi.mock('./installId', () => ({ getInstallId: () => 'current-install' }));

import { collectDeviceReport } from './deviceCheckIn';

beforeEach(() => {
  mocks.liveAvailable = false;
  mocks.getCurrentBundle.mockReset();
  mocks.getNextBundle.mockReset();
  mocks.getDownloadedBundles.mockReset();
  mocks.getBlockedBundles.mockReset();
  vi.stubGlobal('localStorage', { getItem: () => null });
});

it('reports the scoped device key separately from the current push installation', async () => {
  mocks.getDeviceInfo.mockResolvedValue({ deviceKey: 'a'.repeat(64), model: 'Phone' });
  expect(await collectDeviceReport()).toMatchObject({
    installId: 'current-install', deviceKey: 'a'.repeat(64), deviceModel: 'Phone',
  });
});

it('keeps older APK reports compatible without inventing a model-based identity', async () => {
  mocks.getDeviceInfo.mockResolvedValue({ model: 'Phone' });
  expect(await collectDeviceReport()).toMatchObject({
    installId: 'current-install', deviceKey: null, frontendSource: 'apk',
  });
});

it('reports native diagnostics and live bundle state when the plugins support it', async () => {
  mocks.liveAvailable = true;
  mocks.getDeviceInfo.mockResolvedValue({
    deviceKey: 'a'.repeat(64),
    webViewVersion: '143.0.0.0',
    webViewPackage: 'com.google.android.webview',
    installPermission: 'denied',
    notificationsEnabled: true,
    notificationChannels: { active: 'enabled', completed: 'missing', failed: 'disabled' },
    batterySaver: true,
    backgroundRestricted: false,
    freeStorageBytes: 12_345_678,
    lastUpdateError: 'DOWNLOAD_START_FAILED: network unavailable',
    lastUpdateErrorAt: 1_700_000_000_000,
  });
  mocks.getCurrentBundle.mockResolvedValue({ bundleId: 'current'.repeat(8) });
  mocks.getNextBundle.mockResolvedValue({ bundleId: 'next' });
  mocks.getDownloadedBundles.mockResolvedValue({ bundleIds: ['next', 'extra', 'next'] });
  mocks.getBlockedBundles.mockResolvedValue({ bundleIds: ['broken'] });

  await expect(collectDeviceReport()).resolves.toMatchObject({
    frontendSource: 'live',
    bundleId: 'current'.repeat(8),
    nextBundleId: 'next',
    downloadedBundleIds: ['next', 'extra'],
    blockedBundleIds: ['broken'],
    webViewVersion: '143.0.0.0',
    webViewPackage: 'com.google.android.webview',
    installPermission: 'denied',
    notificationsEnabled: true,
    notificationChannels: { active: 'enabled', completed: 'missing', failed: 'disabled' },
    batterySaver: true,
    backgroundRestricted: false,
    freeStorageBytes: 12_345_678,
    lastUpdateError: 'DOWNLOAD_START_FAILED: network unavailable',
    lastUpdateErrorAt: 1_700_000_000_000,
  });
});

it('keeps reporting when optional diagnostic probes fail', async () => {
  mocks.liveAvailable = true;
  mocks.getDeviceInfo.mockRejectedValue(new Error('old APK'));
  mocks.getCurrentBundle.mockRejectedValue(new Error('not available'));
  mocks.getNextBundle.mockRejectedValue(new Error('not available'));
  mocks.getDownloadedBundles.mockRejectedValue(new Error('not available'));
  mocks.getBlockedBundles.mockRejectedValue(new Error('not available'));

  await expect(collectDeviceReport()).resolves.toMatchObject({
    installId: 'current-install',
    frontendSource: null,
    bundleId: null,
    nextBundleId: null,
    downloadedBundleIds: null,
    blockedBundleIds: null,
    webViewVersion: null,
    installPermission: null,
    notificationsEnabled: null,
    batterySaver: null,
    freeStorageBytes: null,
  });
});
