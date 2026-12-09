import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  effects: [], states: [], checkPermissions: vi.fn(), requestPermissions: vi.fn(),
  getCurrentPosition: vi.fn(), addListener: vi.fn(),
}));
vi.mock('react', () => ({
  useCallback: (callback) => callback,
  useEffect: (effect) => { mocks.effects.push(effect); },
  useRef: (current) => ({ current }),
  useState: (initial) => {
    const index = mocks.states.push(initial) - 1;
    return [initial, (value) => { mocks.states[index] = value; }];
  },
}));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true } }));
vi.mock('@capacitor/geolocation', () => ({ Geolocation: mocks }));
vi.mock('@capacitor/app', () => ({ App: mocks }));

import useWeatherLocation, { classifyLocationError, locationPermissionOf } from './useWeatherLocation';
const settle = async () => { for (let i = 0; i < 10; i += 1) await Promise.resolve(); };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.effects = [];
  mocks.states = [];
  mocks.getCurrentPosition.mockResolvedValue({ coords: { latitude: 23, longitude: 72 } });
  mocks.addListener.mockResolvedValue({ remove: vi.fn() });
});
describe('weather permission behavior', () => {
  it('accepts a coarse-only grant on mount without asking for precise access', async () => {
    mocks.checkPermissions.mockResolvedValue({ location: 'denied', coarseLocation: 'granted' });
    useWeatherLocation();
    const cleanups = mocks.effects.map((effect) => effect());
    await settle();
    expect(mocks.getCurrentPosition).toHaveBeenCalledTimes(1);
    expect(mocks.requestPermissions).not.toHaveBeenCalled();
    expect(mocks.states[0]).toBe('granted');
    expect(mocks.states[1]).toEqual({ latitude: 23, longitude: 72 });
    cleanups.forEach((cleanup) => cleanup?.());
  });
  it('requests coarse access only and guards duplicate requests', async () => {
    mocks.requestPermissions.mockResolvedValue({ location: 'denied', coarseLocation: 'granted' });
    const hook = useWeatherLocation();
    await Promise.all([hook.request(), hook.request()]);
    expect(mocks.requestPermissions).toHaveBeenCalledTimes(1);
    expect(mocks.requestPermissions).toHaveBeenCalledWith({ permissions: ['coarseLocation'] });
    expect(mocks.getCurrentPosition).toHaveBeenCalledTimes(1);
  });
  it('rechecks permission on resume and removes a listener resolving after cleanup', async () => {
    let resolveListener;
    mocks.addListener.mockReturnValue(new Promise((resolve) => { resolveListener = resolve; }));
    mocks.checkPermissions.mockResolvedValue({ location: 'prompt', coarseLocation: 'prompt' });
    useWeatherLocation();
    const cleanups = mocks.effects.map((effect) => effect());
    await settle();
    expect(mocks.getCurrentPosition).not.toHaveBeenCalled();
    const callback = mocks.addListener.mock.calls[0][1];
    mocks.checkPermissions.mockResolvedValue({ coarseLocation: 'granted' });
    callback({ isActive: true });
    await settle();
    expect(mocks.getCurrentPosition).toHaveBeenCalledTimes(1);
    cleanups.forEach((cleanup) => cleanup?.());
    const remove = vi.fn();
    resolveListener({ remove });
    await settle();
    expect(remove).toHaveBeenCalledOnce();
  });
  it('maps native permission, services and timeout codes to actionable states', () => {
    expect(classifyLocationError({ code: 'OS-PLUG-GLOC-0003' })).toBe('denied');
    expect(classifyLocationError({ code: 'OS-PLUG-GLOC-0007' })).toBe('services-disabled');
    expect(classifyLocationError({ code: 'OS-PLUG-GLOC-0010' })).toBe('timeout');
    expect(locationPermissionOf({ location: 'prompt-with-rationale' })).toBe('prompt');
    expect(locationPermissionOf({ location: 'denied', coarseLocation: 'denied' })).toBe('denied');
  });
});
