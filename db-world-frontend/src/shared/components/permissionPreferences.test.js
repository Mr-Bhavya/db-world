import { afterEach, expect, it, vi } from 'vitest';
import {
  finishPermissionOnboarding, needsPermissionOnboarding, permissionSteps,
  PERMISSIONS_ONBOARDED_KEY, PERMISSION_ONBOARDING_EVENT,
} from './permissionPreferences';

afterEach(() => vi.unstubAllGlobals());

it('records dismissal separately from granting permission and wakes the next queued prompt', () => {
  const values = new Map();
  vi.stubGlobal('localStorage', { setItem: (key, value) => values.set(key, value) });
  const dispatchEvent = vi.fn();
  vi.stubGlobal('window', { dispatchEvent });
  finishPermissionOnboarding('dismissed');
  expect(values.get(PERMISSIONS_ONBOARDED_KEY)).toBe('3');
  expect(JSON.parse(values.get('dbworld_permission_choices'))).toEqual({ notifications: 'dismissed' });
  expect(dispatchEvent.mock.calls[0][0].type).toBe(PERMISSION_ONBOARDING_EVENT);
});

it('offers the updated setup to existing users once and preserves optional skips', () => {
  const values = new Map([[PERMISSIONS_ONBOARDED_KEY, '1']]);
  vi.stubGlobal('localStorage', {
    getItem: key => values.get(key),
    setItem: (key, value) => values.set(key, value),
  });
  vi.stubGlobal('window', { dispatchEvent: vi.fn() });
  expect(needsPermissionOnboarding()).toBe(true);
  finishPermissionOnboarding({ location: 'skipped', battery: 'enabled' });
  expect(needsPermissionOnboarding()).toBe(false);
  expect(JSON.parse(values.get('dbworld_permission_choices'))).toEqual({ location: 'skipped', battery: 'enabled' });
});

it('offers only missing choices and accepts approximate location without requiring device location services', () => {
  const status = {
    notifications: 'granted', location: 'granted', locationAccuracy: 'approximate',
    locationServicesEnabled: false, batteryOptimization: 'optimized', biometricAvailable: false,
  };
  expect(permissionSteps(status).filter(step => !step.enabled).map(step => step.id)).toEqual(['battery']);
  expect(permissionSteps({ ...status, biometricAvailable: true, biometricEnabled: false })
    .filter(step => !step.enabled).map(step => step.id)).toEqual(['battery', 'biometric']);
});

it('adds storage only for Android versions that need the legacy file permission', () => {
  const status = {
    notifications: 'granted', storageRequired: true, storage: 'denied',
    location: 'granted', batteryOptimization: 'unrestricted', biometricAvailable: false,
  };
  expect(permissionSteps(status).map(step => step.id)).toEqual([
    'notifications', 'storage', 'location', 'battery',
  ]);
  expect(permissionSteps({ ...status, storageRequired: false }).map(step => step.id)).not.toContain('storage');
});
