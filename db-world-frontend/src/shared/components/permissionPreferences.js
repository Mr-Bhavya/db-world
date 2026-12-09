export const PERMISSIONS_ONBOARDED_KEY = 'dbworld_permissions_onboarded';
export const PERMISSION_ONBOARDING_EVENT = 'dbworld:permission-onboarding';
const CHOICE_KEY = 'dbworld_permission_choices';

export function finishPermissionOnboarding(choice, announce = true) {
  localStorage.setItem(CHOICE_KEY, JSON.stringify({ notifications: choice }));
  localStorage.setItem(PERMISSIONS_ONBOARDED_KEY, '1');
  if (announce) window.dispatchEvent(new Event(PERMISSION_ONBOARDING_EVENT));
}
