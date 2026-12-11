import React, { useEffect, useRef, useState } from 'react';
import {
  Alert, Box, Button, Chip, DialogActions, DialogContent, DialogTitle, Divider,
  Fade, LinearProgress, Stack, Step, StepLabel, Stepper, Typography, useMediaQuery, useTheme,
} from '@mui/material';
import BatteryChargingFullRounded from '@mui/icons-material/BatteryChargingFullRounded';
import CheckRounded from '@mui/icons-material/CheckRounded';
import FingerprintRounded from '@mui/icons-material/FingerprintRounded';
import LocationOnRounded from '@mui/icons-material/LocationOnRounded';
import NotificationsRounded from '@mui/icons-material/NotificationsRounded';
import PrivacyTipOutlined from '@mui/icons-material/PrivacyTipOutlined';
import RefreshRounded from '@mui/icons-material/RefreshRounded';
import SettingsOutlined from '@mui/icons-material/SettingsOutlined';
import { useNavigate } from 'react-router-dom';
import AppLockSetting from '@features/auth/AppLockSetting';
import BiometricSetting from '@features/auth/BiometricSetting';
import Constants from '@shared/constants';
import { getSettingsControlSx, useT } from '@shared/theme';
import SheetDialog from './SheetDialog';
import useDevicePermissions from './useDevicePermissions';
import { permissionSteps } from './permissionPreferences';

const DETAILS = {
  notifications: {
    Icon: NotificationsRounded, label: 'Alerts', title: 'Stay in the know',
    description: 'Get download progress, completion alerts and updates that matter to you.',
    settingsDescription: 'Get download progress, completion alerts and updates that matter to you.',
    note: 'You can choose which alerts you receive in your phone settings.',
    action: 'Allow notifications',
  },
  location: {
    Icon: LocationOnRounded, label: 'Weather', title: 'Weather, closer to home',
    description: 'See the forecast for your area without searching for your city.',
    settingsDescription: 'Use your approximate location for local forecasts, or choose a city yourself.',
    note: 'Your approximate location is enough. Prefer not to share it? Choose a city in Weather instead.',
    action: 'Allow location',
  },
  battery: {
    Icon: BatteryChargingFullRounded, label: 'Downloads', title: 'Keep downloads moving',
    description: 'Let DB World keep downloading when you switch apps or turn off the screen.',
    settingsDescription: 'Keep downloads going when you leave the app. Allowing background use may use more battery.',
    note: 'Choose DB World in battery settings and allow unrestricted use, if available. This is optional and may use more battery.',
    action: 'Review battery settings',
  },
  biometric: {
    Icon: FingerprintRounded, label: 'Sign-in', title: 'A simpler way to sign in',
    description: 'Use your fingerprint or face instead of typing your password next time.',
    note: 'Your fingerprint and face stay on your phone. You can still use your password.',
    action: 'Enable quick sign-in',
  },
};

function PermissionIcon({ id, complete = false, large = false }) {
  const T = useT();
  const { Icon } = DETAILS[id];
  return <Box sx={{
    display: 'grid', placeItems: 'center', flexShrink: 0, borderRadius: large ? 4 : 2,
    width: theme => theme.spacing(large ? 9 : 5.5), height: theme => theme.spacing(large ? 9 : 5.5),
    bgcolor: T.tealBg, color: T.text,
  }}>
    {complete ? <CheckRounded /> : <Icon fontSize={large ? 'large' : 'medium'} />}
  </Box>;
}

export default function PermissionSetupDialog({ onboarding = false, onClose, onFinish }) {
  const T = useT();
  const theme = useTheme();
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  const navigate = useNavigate();
  const { status, busy, error, refresh, run } = useDevicePermissions();
  const [steps, setSteps] = useState(null);
  const [index, setIndex] = useState(0);
  const choices = useRef({});
  const heading = useRef(null);
  const allSteps = status ? permissionSteps(status) : [];

  useEffect(() => {
    if (!status || steps) return;
    setSteps(permissionSteps(status).filter(step => !step.enabled).map(step => step.id));
  }, [status, steps]);
  useEffect(() => { heading.current?.focus(); }, [index, steps]);

  const finish = () => onFinish?.(choices.current);
  const close = () => {
    if (busy) return;
    if (onboarding) {
      for (const id of steps ?? []) {
        if (!choices.current[id]) choices.current[id] = allSteps.find(step => step.id === id)?.enabled ? 'enabled' : 'skipped';
      }
      finish();
    } else onClose();
  };
  const next = () => {
    choices.current[steps[index]] = allSteps.find(step => step.id === steps[index])?.enabled ? 'enabled' : 'skipped';
    if (index + 1 < steps.length) setIndex(value => value + 1);
    else finish();
  };
  const id = steps?.[index];
  const detail = DETAILS[id];
  const enabled = allSteps.find(step => step.id === id)?.enabled;
  const actionLabel = (key) => {
    if (key === 'location' && status?.location === 'granted' && !status.locationServicesEnabled) return 'Turn on location';
    if ((key === 'notifications' && status?.notifications === 'denied')
      || (key === 'location' && status?.locationRequestState !== 'prompt')) return 'Open settings';
    return DETAILS[key].action;
  };
  const statusLabel = (step) => {
    if (step.id === 'location' && step.enabled && !status.locationServicesEnabled) return 'Location is off on your phone';
    if (step.id === 'battery') return step.enabled ? 'Background use allowed' : 'Battery use managed by your phone';
    return step.enabled ? 'On' : 'Not enabled';
  };
  const settingsAction = (step) => {
    if (!step.enabled) return step.id;
    if (step.id === 'notifications') return 'notifications-settings';
    if (step.id === 'location') return status.locationServicesEnabled ? 'app' : 'location';
    return 'battery';
  };

  return <SheetDialog open onClose={close} maxWidth="sm" fullWidth
    transitionDuration={reducedMotion ? 0 : undefined}
    aria-labelledby="permission-setup-title"
    sx={{
      ...getSettingsControlSx(T),
      '@media (prefers-reduced-motion: reduce)': { '& *, & *::before, & *::after': { animation: 'none !important', transition: 'none !important' } },
    }}
    PaperProps={{ sx: { bgcolor: T.sidebar, color: T.text, backgroundImage: 'none' } }}>
    <DialogTitle id="permission-setup-title">
      {onboarding ? 'Make DB World yours' : 'Permissions and sign-in'}
    </DialogTitle>
    <DialogContent>
      <Stack spacing={3} aria-busy={busy}>
        <Typography sx={{ color: T.textMuted }}>
          {onboarding ? 'A few optional choices. Turn on what works for you, or skip and decide later.'
            : 'You are in control. Review your choices here and change them whenever you need.'}
        </Typography>
        {error && <Alert severity="error" action={<Button disabled={busy} onClick={refresh}>Refresh</Button>}>{error}</Alert>}
        {!status && !error && <Box role="status" aria-label="Checking your choices"><LinearProgress /><Typography sx={{ mt: 1 }}>Checking your choices...</Typography></Box>}
        {onboarding && steps?.length > 0 && <>
          <Stepper activeStep={index} alternativeLabel aria-label="Permission setup progress">
            {steps.map((key, position) => <Step key={key} completed={position < index && choices.current[key] === 'enabled'}>
              <StepLabel sx={{
                '& .MuiStepLabel-label, & .MuiStepLabel-label.Mui-active, & .MuiStepLabel-label.Mui-completed': { color: T.text },
                '& .MuiStepIcon-root': { color: T.textMuted },
                '& .MuiStepIcon-root.Mui-active, & .MuiStepIcon-root.Mui-completed': { color: T.actionPrimary },
                '& .MuiStepIcon-text': { fill: T.actionOnPrimary },
              }} optional={position < index ? <Typography variant="caption" sx={{ color: T.textMuted }}>
                {choices.current[key] === 'enabled' ? 'On' : 'Skipped'}
              </Typography> : undefined}>{DETAILS[key].label}</StepLabel>
            </Step>)}
          </Stepper>
          <Fade key={id} in timeout={reducedMotion ? 0 : theme.transitions.duration.shortest}>
            <Stack spacing={2} alignItems="flex-start">
              <Typography variant="caption" sx={{ color: T.textMuted }}>Step {index + 1} of {steps.length}</Typography>
              <PermissionIcon id={id} large complete={enabled} />
              <Typography variant="h4" component="h2" tabIndex={-1} ref={heading}
                sx={{ fontWeight: theme.typography.fontWeightBold, outline: 'none' }}>{detail.title}</Typography>
              <Typography>{detail.description}</Typography>
              <Typography sx={{ color: T.textMuted }}>{detail.note}</Typography>
              <Chip icon={enabled ? <CheckRounded /> : <PrivacyTipOutlined />} label={enabled ? 'Enabled' : 'Your choice'} variant="outlined"
                sx={{ color: T.text, borderColor: T.borderHover, '& .MuiChip-icon': { color: 'inherit' } }} />
              {id === 'location' && status.locationServicesEnabled === false &&
                <Alert severity="info">Location is off on your phone. You can turn it on in settings or choose a city in Weather.</Alert>}
            </Stack>
          </Fade>
        </>}
        {onboarding && steps?.length === 0 && <Stack spacing={2}>
          <Typography variant="h5" component="h3" ref={heading} tabIndex={-1}>You are all set</Typography>
          <Typography>Your available permissions are already enabled. You can review them anytime in Profile.</Typography>
        </Stack>}
        {!onboarding && status && <>
          {allSteps.filter(step => step.id !== 'biometric').map(step => <React.Fragment key={step.id}>
            <Stack spacing={2}>
              <Stack direction="row" spacing={2} alignItems="center">
                <PermissionIcon id={step.id} />
                <Box sx={{ minWidth: 0 }}>
                  <Typography variant="h6" component="h3">{step.id === 'battery' ? 'Background downloads' : step.id === 'location' ? 'Weather location' : 'Notifications'}</Typography>
                  <Typography variant="body2" sx={{ color: T.textMuted }}>{statusLabel(step)}</Typography>
                </Box>
              </Stack>
              <Typography sx={{ color: T.textMuted }}>{DETAILS[step.id].settingsDescription}</Typography>
              <Button variant="outlined" disabled={busy} startIcon={<SettingsOutlined />}
                onClick={() => run(settingsAction(step))}>
                {step.enabled && !(step.id === 'location' && !status.locationServicesEnabled) ? 'Manage in settings' : actionLabel(step.id)}
              </Button>
              {step.id === 'location' && <Button disabled={busy} onClick={() => { onClose(); navigate(Constants.DB_WEATHER_ROUTE); }}>Choose a city instead</Button>}
              {step.id === 'notifications' && status.notificationChannels &&
                Object.values(status.notificationChannels).some(value => !value) &&
                <Alert severity="info">Some download alerts are off. Choose which ones you want in notification settings.</Alert>}
            </Stack>
            <Divider sx={{ borderColor: T.border }} />
          </React.Fragment>)}
          <Stack direction="row" spacing={2} alignItems="center">
            <PermissionIcon id="biometric" />
            <Box><Typography variant="h6" component="h3">Sign-in and privacy</Typography><Typography sx={{ color: T.textMuted }}>Make signing in easier and keep your app private.</Typography></Box>
          </Stack>
          <BiometricSetting />
          <AppLockSetting />
          <Typography variant="body2" sx={{ color: T.textMuted }}>
            Downloads save to your Downloads folder. If your phone needs permission to save a file or install an update, we will ask when you choose that action.
          </Typography>
        </>}
      </Stack>
    </DialogContent>
    <DialogActions sx={{ flexWrap: 'wrap', gap: 1, p: 3 }}>
      {onboarding && detail ? <>
        <Button variant={enabled ? 'contained' : 'text'} disabled={busy} onClick={next}>{enabled ? index === steps.length - 1 ? 'Done' : 'Continue' : index === steps.length - 1 ? 'Maybe later' : 'Skip for now'}</Button>
        {!enabled && <Button variant="contained" disabled={busy} startIcon={<detail.Icon />} onClick={() => run(id)}>
          {busy ? 'Please wait...' : actionLabel(id)}
        </Button>}
      </> : <>
        {!onboarding && <Button disabled={busy} startIcon={<RefreshRounded />} onClick={refresh}>Refresh</Button>}
        <Button variant="contained" disabled={busy} onClick={close}>Done</Button>
      </>}
    </DialogActions>
  </SheetDialog>;
}
