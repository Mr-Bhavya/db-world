import { useEffect, useRef } from 'react';
import { App } from '@capacitor/app';
import { useNavigate, useLocation, useNavigationType } from 'react-router-dom';
import { notify } from '@shared/notify';
import Constants from '@shared/constants';
import { runBackInterceptors } from './backInterceptors';
import { createAppHistory, parentRoute } from './backNavigation';

const ROOTS = new Set([Constants.DB_WORLD_HOME_ROUTE, Constants.LOGIN_ROUTE]);

export default function BackButtonHandler() {
  const navigate = useNavigate();
  const location = useLocation();
  const navigationType = useNavigationType();
  const history = useRef(null);
  if (!history.current) history.current = createAppHistory(location);
  history.current.observe(location, navigationType);
  const armedAt = useRef(null);

  useEffect(() => {
    let disposed = false;
    let listener;
    App.addListener('backButton', () => {
      if (disposed || runBackInterceptors()) return;
      const path = history.current.current.pathname;
      if (!ROOTS.has(path)) {
        armedAt.current = null;
        if (history.current.back()) navigate(-1);
        else navigate(parentRoute(path, Constants.DB_WORLD_HOME_ROUTE), { replace: true });
        return;
      }
      const now = Date.now();
      if (armedAt.current !== null && now - armedAt.current <= 2000) {
        armedAt.current = null;
        // Keep the task recoverable from Recents, matching modern Android root Back.
        App.minimizeApp().catch(() => notify.error('Could not send the app to the background.'));
        return;
      }
      armedAt.current = now;
      notify.message('Press back again to send app to background', { duration: 2000 });
    }).then((handle) => { if (disposed) handle.remove(); else listener = handle; }).catch(() => {});
    return () => { disposed = true; listener?.remove(); };
  }, [navigate]);
  return null;
}
