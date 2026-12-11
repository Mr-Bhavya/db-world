import React, { useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Button } from '@mui/material';
import TuneRounded from '@mui/icons-material/TuneRounded';
import { useT } from '@shared/theme';
import PermissionSetupDialog from './PermissionSetupDialog';

export default function PermissionCenter({ label = 'Permissions and sign-in' }) {
  const T = useT();
  const [open, setOpen] = useState(false);
  if (Capacitor.getPlatform() !== 'android') return null;
  return <>
    <Button fullWidth startIcon={<TuneRounded />}
      sx={{ color: T.text, minHeight: theme => theme.spacing(5.5) }} onClick={() => setOpen(true)}>{label}</Button>
    {open && <PermissionSetupDialog onClose={() => setOpen(false)} />}
  </>;
}
