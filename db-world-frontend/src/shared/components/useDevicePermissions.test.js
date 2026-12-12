import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  effects: [], states: [], refs: [], cursor: 0, refCursor: 0,
  getPermissionStatus: vi.fn(), checkPermissions: vi.fn(), requestPermissions: vi.fn(),
  requestStoragePermission: vi.fn(), addListener: vi.fn(), openSettings: vi.fn(), enable: vi.fn(),
}));
vi.mock('react', () => ({
  useCallback: callback => callback,
  useEffect: effect => { mocks.effects.push(effect); },
  useRef: current => {
    const index = mocks.refCursor++;
    return mocks.refs[index] ??= { current };
  },
  useState: initial => {
    const index = mocks.cursor++;
    if (!(index in mocks.states)) mocks.states[index] = initial;
    return [mocks.states[index], value => { mocks.states[index] = value; }];
  },
}));
vi.mock('@capacitor/app', () => ({ App: mocks }));
vi.mock('@capacitor/geolocation', () => ({ Geolocation: mocks }));
vi.mock('@platform/android/DbWorldDownload', () => ({ default: mocks }));
vi.mock('@platform/android/biometric', () => ({
  enableBiometric: vi.fn(), isBiometricAvailable: async () => ({ available: true }), isBiometricEnabled: () => false,
}));
vi.mock('@features/weather/useWeatherLocation', () => ({
  locationPermissionOf: status => status.coarseLocation === 'granted' ? 'granted' : status.coarseLocation,
}));
vi.mock('@shared/push/usePushNotifications', () => ({
  PUSH_PERMISSION_EVENT: 'permission-change', usePushNotifications: () => ({ enable: mocks.enable, busy: false }),
}));

import useDevicePermissions from './useDevicePermissions';
const settle = async () => { for (let index = 0; index < 15; index++) await Promise.resolve(); };
const useHarness = () => { mocks.cursor = 0; mocks.refCursor = 0; return useDevicePermissions(); };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.effects = []; mocks.states = []; mocks.refs = [];
  mocks.getPermissionStatus.mockResolvedValue({ notifications: 'prompt', location: 'denied', locationServicesEnabled: true });
  mocks.checkPermissions.mockResolvedValue({ coarseLocation: 'prompt' });
  mocks.addListener.mockResolvedValue({ remove: vi.fn() });
  mocks.openSettings.mockResolvedValue({ opened: true });
  mocks.requestStoragePermission.mockResolvedValue({ storage: 'granted' });
  vi.stubGlobal('window', { dispatchEvent: vi.fn() });
});
afterEach(() => vi.unstubAllGlobals());

it('probes silently, rechecks revoked grants on resume, and removes a late listener', async () => {
  let resolveListener;
  mocks.addListener.mockReturnValue(new Promise(resolve => { resolveListener = resolve; }));
  useHarness();
  const cleanup = mocks.effects[0]();
  await settle();
  expect(mocks.requestPermissions).not.toHaveBeenCalled();
  expect(mocks.enable).not.toHaveBeenCalled();
  mocks.getPermissionStatus.mockResolvedValue({ location: 'granted', notifications: 'denied' });
  mocks.addListener.mock.calls[0][1]({ isActive: true });
  await settle();
  expect(useHarness().status.notifications).toBe('denied');
  cleanup();
  const remove = vi.fn();
  resolveListener({ remove });
  await settle();
  expect(remove).toHaveBeenCalledOnce();
});

it('asks for approximate location only and guards repeated taps', async () => {
  useHarness(); const cleanup = mocks.effects[0]();
  await settle();
  const hook = useHarness();
  await Promise.all([hook.run('location'), hook.run('location')]);
  expect(mocks.requestPermissions).toHaveBeenCalledExactlyOnceWith({ permissions: ['coarseLocation'] });
  cleanup();
});

it('opens settings rather than repeating a blocked permission request', async () => {
  mocks.checkPermissions.mockResolvedValue({ coarseLocation: 'denied' });
  useHarness(); const cleanup = mocks.effects[0]();
  await settle();
  await useHarness().run('location');
  expect(mocks.openSettings).toHaveBeenCalledWith({ section: 'app' });
  expect(mocks.requestPermissions).not.toHaveBeenCalled();
  cleanup();
});

it('requests legacy storage permission only while Android can still show its prompt', async () => {
  mocks.getPermissionStatus.mockResolvedValue({
    notifications: 'granted', storageRequired: true, storage: 'prompt',
    location: 'granted', locationServicesEnabled: true,
  });
  useHarness(); const cleanup = mocks.effects[0]();
  await settle();
  await useHarness().run('storage');
  expect(mocks.requestStoragePermission).toHaveBeenCalledOnce();
  cleanup();
});

it('reports settings failures and clears the error after a successful refresh', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  useHarness(); const cleanup = mocks.effects[0]();
  await settle();
  mocks.openSettings.mockResolvedValue({ opened: false });
  await useHarness().run('battery');
  expect(useHarness().error).toContain('Your choice was not changed');
  await useHarness().refresh();
  expect(useHarness().error).toBe('');
  cleanup(); warn.mockRestore();
});

it('does not replace a fresh permission result with an older probe failure', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  let rejectOld;
  mocks.getPermissionStatus.mockReturnValueOnce(new Promise((_, reject) => { rejectOld = reject; }));
  useHarness(); const cleanup = mocks.effects[0]();
  await useHarness().refresh();
  rejectOld(new Error('old probe failed'));
  await settle();
  expect(useHarness().error).toBe('');
  expect(useHarness().status.notifications).toBe('prompt');
  cleanup(); warn.mockRestore();
});
