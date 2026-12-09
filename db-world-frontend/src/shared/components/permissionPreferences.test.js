import { expect, it, vi } from 'vitest';
import { finishPermissionOnboarding, PERMISSIONS_ONBOARDED_KEY, PERMISSION_ONBOARDING_EVENT } from './permissionPreferences';

it('records dismissal separately from granting permission and wakes the next queued prompt', () => {
  const values = new Map();
  vi.stubGlobal('localStorage', { setItem: (key, value) => values.set(key, value) });
  const dispatchEvent = vi.fn();
  vi.stubGlobal('window', { dispatchEvent });
  finishPermissionOnboarding('dismissed');
  expect(values.get(PERMISSIONS_ONBOARDED_KEY)).toBe('1');
  expect(JSON.parse(values.get('dbworld_permission_choices'))).toEqual({ notifications: 'dismissed' });
  expect(dispatchEvent.mock.calls[0][0].type).toBe(PERMISSION_ONBOARDING_EVENT);
});
