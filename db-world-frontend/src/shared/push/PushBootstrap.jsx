import { usePushNotifications } from './usePushNotifications';

/**
 * Root-level push wiring, mounted once for the whole app. It re-registers an already-granted
 * device on startup, after sign-in and on account switches, and attaches the foreground and tap
 * listeners on every screen rather than only on the hub where the prompt lives.
 */
export default function PushBootstrap() {
  usePushNotifications();
  return null;
}
