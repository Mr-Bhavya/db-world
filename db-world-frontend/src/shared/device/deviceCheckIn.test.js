import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ getDeviceInfo: vi.fn() }));
vi.mock('@capacitor/core', () => ({
  Capacitor: { isPluginAvailable: () => false },
  registerPlugin: () => mocks,
}));
vi.mock('@capacitor/app', () => ({ App: { getInfo: async () => ({ build: '100', version: '3.0' }) } }));
vi.mock('@capawesome/capacitor-live-update', () => ({ LiveUpdate: {} }));
vi.mock('@shared/components/ui/utils/AxiosInstants', () => ({ default: {} }));
vi.mock('@shared/appupdate/liveUpdate', () => ({ ROLLBACK_KEY: 'rollback' }));
vi.mock('@shared/push/nativePush', () => ({ nativeCheckPermission: async () => 'granted' }));
vi.mock('./installId', () => ({ getInstallId: () => 'current-install' }));

import { collectDeviceReport } from './deviceCheckIn';

beforeEach(() => {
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
  expect(await collectDeviceReport()).toMatchObject({ installId: 'current-install', deviceKey: null });
});
