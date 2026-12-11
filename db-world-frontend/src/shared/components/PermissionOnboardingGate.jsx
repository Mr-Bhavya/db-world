import React, { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { useAuth } from '@features/auth/context/Authentication';
import { notify } from '@shared/notify';
import PermissionSetupDialog from './PermissionSetupDialog';
import { finishPermissionOnboarding, needsPermissionOnboarding } from './permissionPreferences';

export { PERMISSIONS_ONBOARDED_KEY } from './permissionPreferences';

export default function PermissionOnboardingGate() {
  const { auth } = useAuth();
  const [open, setOpen] = useState(false);
  const eligible = Capacitor.getPlatform() === 'android' && auth.isAuthenticated
    && !auth.loading && !auth.locked && !auth.offline;
  useEffect(() => { setOpen(eligible && needsPermissionOnboarding()); }, [eligible]);
  if (!eligible || !open) return null;
  return <PermissionSetupDialog onboarding onFinish={(choices) => {
    try {
      finishPermissionOnboarding(choices);
      setOpen(false);
    } catch {
      notify.error('We could not save your choices. Please try again.');
    }
  }} />;
}
