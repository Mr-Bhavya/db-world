export const PERMISSIONS_ONBOARDED_KEY = 'dbworld_permissions_onboarded';
export const PERMISSION_ONBOARDING_EVENT = 'dbworld:permission-onboarding';
export const PERMISSION_SETUP_VERSION = '3';
const CHOICE_KEY = 'dbworld_permission_choices';

export function needsPermissionOnboarding() {
  return localStorage.getItem(PERMISSIONS_ONBOARDED_KEY) !== PERMISSION_SETUP_VERSION;
}

export function permissionSteps(status) {
  return [
    { id: 'notifications', enabled: status.notifications === 'granted' },
    ...(status.storageRequired ? [{ id: 'storage', enabled: status.storage === 'granted' }] : []),
    { id: 'location', enabled: status.location === 'granted' },
    { id: 'battery', enabled: status.batteryOptimization === 'unrestricted' },
    ...(status.biometricAvailable ? [{ id: 'biometric', enabled: status.biometricEnabled }] : []),
  ];
}

export function finishPermissionOnboarding(choice, announce = true) {
  localStorage.setItem(CHOICE_KEY, JSON.stringify(
    typeof choice === 'string' ? { notifications: choice } : choice,
  ));
  localStorage.setItem(PERMISSIONS_ONBOARDED_KEY, PERMISSION_SETUP_VERSION);
  if (announce) window.dispatchEvent(new Event(PERMISSION_ONBOARDING_EVENT));
}
