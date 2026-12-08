import React, { useEffect, useState, Suspense, lazy, useMemo } from 'react';
import Header from '@shared/components/layout/Header';
import Footer from '@shared/components/layout/Footer';
import { ThemeTokensProvider, useThemeMode } from '@shared/theme';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation, useNavigate } from "react-router-dom";
import ScrollMemory from "./ScrollMemory";
import Login from '@features/auth/Login';
import LogOut from '@features/auth/LogOut';
import Registration from '@features/users/registration';
import ResetPassword from '@features/auth/ResetPassword';
import VerifyEmail from '@features/auth/VerifyEmail';
import Home from '@shared/components/layout/home/Home';
import ErrorPage from '@shared/components/layout/ErrorPage';
import PasswordManagment from '@features/password-manager/PasswordManagement';
import GeneratePassword from '@features/password-manager/GeneratePassword';
import AddPassword from '@features/password-manager/AddPassword';
import Constants from '@shared/constants';
import ViewPassword from '@features/password-manager/ViewPassword';
import VaultTrash from '@features/password-manager/VaultTrash';
import Profile from '@features/users/Profile';
import EditProfile from '@features/users/EditProfile';
import { AuthProvider } from '@features/auth/context/Authentication';
import PrivateRoute from '@features/auth/PrivateRoute';
import BackButtonHandler from '@platform/android/BackButtonHandler.js';
import CssBaseline from '@mui/material/CssBaseline';
import { Box, createTheme, ThemeProvider, useMediaQuery } from '@mui/material';
import { StatusBar } from '@capacitor/status-bar';
import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
import { CategoryProvider } from '@features/cinema/navbar/CategoryContext.js';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ReactQueryDevtools } from '@tanstack/react-query-devtools';
import NotifyProvider from '@shared/notify/NotifyProvider';
import { RequireAuthProvider } from '@features/auth/useRequireAuth';
import DbWorldDownload from '@platform/android/DbWorldDownload';
import { useDownloadEventReporter } from '@features/cinema/download-queue/useDownloadEventReporter';
import AppUpdateGate from '@shared/appupdate/AppUpdateGate';
import PushBootstrap from '@shared/push/PushBootstrap';
import DeviceCheckInBootstrap from '@shared/device/DeviceCheckInBootstrap';
import InstallAppPrompt from '@shared/components/InstallAppPrompt';
import PermissionOnboardingGate, { PERMISSIONS_ONBOARDED_KEY } from '@shared/components/PermissionOnboardingGate';
import BiometricGate from '@features/auth/BiometricGate';
import BiometricEnrollPrompt from '@features/auth/BiometricEnrollPrompt';
import AppLockGate from '@features/auth/AppLockGate';
import { useAppLinks } from '@shared/deeplink/useAppLinks';
import useCanonicalUrl from '@shared/hooks/useCanonicalUrl';
import LegacyPrefixRedirect from './LegacyPrefixRedirect';
import { isChunkLoadError, reloadForStaleChunks } from '@shared/utils/chunkReload';
import AppLoader from '@shared/components/ui/AppLoader';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 2,
      gcTime: 1000 * 60 * 10,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

// Admin layout + pages
import AdminLayout from '@features/admin/layout/AdminLayout.jsx';
// Admin module route components come from the single registry (auto-wires
// sidebar + dashboard + router). Add a module there, not here.
import { routedAdminModules } from '@features/admin/adminModules';

// Lazy load heavy components for better performance
const LazyMediaFilesPage      = lazy(() => import('@features/cinema/screens/media-files/index.js'));
const LazyRecordDetailPage    = lazy(() => import('@features/cinema/screens/RecordDetailPage/index.jsx'));
const LazyCollectionPage      = lazy(() => import('@features/cinema/screens/CollectionPage/index.jsx'));
const LazyRecordDetailModal   = lazy(() => import('@features/cinema/screens/RecordDetailPage/RecordDetailModal.jsx'));
const LazyRecordDetailSheet   = lazy(() => import('@features/cinema/screens/RecordDetailPage/RecordDetailSheet.jsx'));
const LazyCinemaPage          = lazy(() => import('@features/cinema/screens/CinemaPage/CinemaPage.jsx'));
const LazyDownloadQueuePage   = lazy(() => import('@features/downloader/DownloadCenter.jsx'));
const LazyMediaDownloader     = lazy(() => import('@features/downloader/MediaDownloader.jsx'));
const LazyHybridPlayerPage    = lazy(() => import('@features/cinema/player/hybrid/HybridPlayerPage.jsx'));
const LazyPlayerDemo          = lazy(() => import('@features/cinema/player/hybrid/PlayerDemo.jsx'));
const LazyMyActivityPage      = lazy(() => import('@features/cinema/me/activity/index.jsx'));
const LazyWallet              = lazy(() => import('@features/wallet'));
const LazyTally               = lazy(() => import('@features/tally'));
const LazyTallyGroupShell     = lazy(() => import('@features/tally/TallyGroupShell'));
const LazyTallyGroup          = lazy(() => import('@features/tally/TallyGroupPage'));
const LazyTallyReport         = lazy(() => import('@features/tally/TallyReportPage'));
const LazyTallyGroupReport    = lazy(() => import('@features/tally/TallyGroupReportPage'));
const LazyTallyGroupHistory   = lazy(() => import('@features/tally/TallyGroupHistoryPage'));
const LazySharedDocument      = lazy(() => import('@features/wallet/SharedDocumentPage'));
const LazyLiveTvPage          = lazy(() => import('@features/live/LiveTvPage.jsx'));
const LazyLivePlayerPage      = lazy(() => import('@features/live/LivePlayerPage.jsx'));
const LazyIpoListPage         = lazy(() => import('@features/ipo/pages/IpoListPage.jsx'));
const LazyIpoDetailPage       = lazy(() => import('@features/ipo/pages/IpoDetailPage.jsx'));
const LazyMyIposPage          = lazy(() => import('@features/ipo/pages/MyIposPage.jsx'));
// Imported eagerly (it's tiny) so it can serve as the detail route's OWN Suspense fallback —
// a page-shaped placeholder during the code-split chunk download, instead of the generic top bar.
import IpoDetailSkeleton from '@features/ipo/components/IpoDetailSkeleton.jsx';

// Non-critical standalone routes — split out of the initial (cinema) bundle.
// Weather pulls in Leaflet; Games are five separate mini-apps rarely hit first.
// Legal pages — tiny, but split out so they never sit in the initial bundle.
const PrivacyPolicy  = lazy(() => import('@features/legal/PrivacyPolicy'));
const TermsOfService = lazy(() => import('@features/legal/TermsOfService'));
const ContactPage    = lazy(() => import('@features/legal/Contact'));
const AboutPage      = lazy(() => import('@features/legal/About'));

const Weather     = lazy(() => import('@features/weather/WeatherPage'));
const Games       = lazy(() => import('@features/games/Games'));
const TicTacToe   = lazy(() => import('@features/games/TicTacToe'));
const Snake       = lazy(() => import('@features/games/Snake'));
const MemoryMatch = lazy(() => import('@features/games/MemoryMatch'));
const Game2048    = lazy(() => import('@features/games/Game2048'));
const Minesweeper = lazy(() => import('@features/games/Minesweeper'));
const ConnectFour = lazy(() => import('@features/games/ConnectFour'));


// Error Boundary Component
class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null, reloading: false };
  }

  static getDerivedStateFromError(error) {
    // For stale-chunk failures (old hashes 404 after a deploy) show a brief
    // "updating" screen instead of the generic error card — componentDidCatch
    // triggers the actual reload, or clears this flag if the loop guard fires.
    return { hasError: true, error, reloading: isChunkLoadError(error) };
  }

  componentDidCatch(error, errorInfo) {
    if (isChunkLoadError(error)) {
      // New build deployed while this page was open — reload once to fetch the
      // current chunks. If the guard suppresses it, fall through to the error UI.
      if (reloadForStaleChunks()) return;
      this.setState({ reloading: false });
      return;
    }
    console.error('Error caught by boundary:', error, errorInfo);
  }

  render() {
    if (this.state.reloading) {
      return <AppLoader message="Updating to the latest version…" />;
    }

    if (this.state.hasError) {
      const isDark = localStorage.getItem('dbworld-theme') !== 'light';
      const bg     = isDark ? '#000000' : '#ffffff';
      const card   = isDark ? '#111111' : '#f8fafc';
      const text   = isDark ? '#ffffff' : '#000000';
      const muted  = isDark ? 'rgba(255,255,255,0.5)' : 'rgba(0,0,0,0.5)';
      const border = isDark ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.10)';
      return (
        <div style={{ minHeight: '100vh', background: bg, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1.5rem' }}>
          <div style={{ background: card, border: `1px solid ${border}`, borderRadius: 16, padding: '2.5rem 2rem', maxWidth: 420, width: '100%', textAlign: 'center' }}>
            <div style={{ fontSize: '3rem', marginBottom: '1rem' }}>⚠️</div>
            <h2 style={{ color: text, margin: '0 0 0.5rem', fontSize: '1.25rem', fontWeight: 700 }}>
              Something went wrong
            </h2>
            <p style={{ color: muted, margin: '0 0 1.5rem', fontSize: '0.875rem', lineHeight: 1.6 }}>
              An unexpected error occurred on this page. You can go back to the previous page or reload.
            </p>
            <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'center' }}>
              <button
                onClick={() => { window.history.back(); }}
                style={{ padding: '0.6rem 1.25rem', background: 'transparent', color: '#0d9488', border: '1px solid #0d9488', borderRadius: 8, cursor: 'pointer', fontWeight: 600, fontSize: '0.875rem' }}
              >
                Go Back
              </button>
              <button
                onClick={() => window.location.reload()}
                style={{ padding: '0.6rem 1.25rem', background: '#0d9488', color: '#fff', border: 'none', borderRadius: 8, cursor: 'pointer', fontWeight: 600, fontSize: '0.875rem' }}
              >
                Reload Page
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

const buildMuiTheme = (mode) => createTheme({
  palette: {
    mode,
    primary:    { main: '#0d9488', contrastText: '#ffffff' },
    secondary:  { main: '#4db6ac', contrastText: '#ffffff' },
    background: {
      default: mode === 'dark' ? '#000000' : '#ffffff',
      paper:   mode === 'dark' ? '#111111' : '#ffffff',
    },
  },
  shape: { borderRadius: 8 },
  typography: { fontFamily: '"Inter", "Roboto", "Helvetica", "Arial", sans-serif' },

  components: {
    MuiCssBaseline: {
      styleOverrides: {
        // index.html paints html AND body black so the boot loader has no white flash before
        // React mounts. CssBaseline then themes `body` but leaves `html` on that boot black, so in
        // light mode the document element stayed #000 — visible as a black band whenever the page
        // overscrolls (rubber-band on Android, trackpad bounce on desktop) or is shorter than the
        // viewport. Re-theme html alongside body.
        html: { backgroundColor: mode === 'dark' ? '#000000' : '#ffffff' },
      },
    },
  },
});

/** Thin wrapper so the lazy import receives the pageType prop. */
const CinemaPageWrapper = ({ pageType }) => <LazyCinemaPage pageType={pageType} />;


// Route configuration for better maintainability
const routeConfig = {
  public: [
    // The hub IS the root now. There used to be a second entry here sending `/` to
    // `/db-world` with <Navigate>, which is why Google indexed `/` — a client-side
    // redirect it had to run JavaScript to follow — and served the empty shell as the
    // home page. Both are the same path now, so a second entry would just shadow this.
    { path: Constants.DB_WORLD_HOME_ROUTE, element: <Home /> },

    // Anything still asking for the old `/db-world/...` prefix. nginx 301s these for
    // anyone arriving over HTTP, so this is for the cases nginx never sees: a deep
    // link handed to the router in-process by an older Android build, and a push
    // notification whose `data.link` is still in the old format (which is deliberate
    // — see RequestPushLinks on the backend).
    { path: `${Constants.LEGACY_PATH_PREFIX}/*`, element: <LegacyPrefixRedirect /> },
    { path: Constants.LEGACY_PATH_PREFIX, element: <Navigate to={Constants.DB_WORLD_HOME_ROUTE} replace /> },
    { path: Constants.LOGIN_ROUTE, element: <Login /> },
    { path: Constants.DB_WEATHER_ROUTE, element: <Weather /> },
    { path: Constants.REGISTRATION_ROUTE, element: <Registration /> },
    // Public on purpose: the visitor clicking these is by definition signed out.
    { path: Constants.RESET_PASSWORD_ROUTE, element: <ResetPassword /> },
    { path: Constants.VERIFY_EMAIL_ROUTE, element: <VerifyEmail /> },
    { path: Constants.DB_GAMES_ROUTE,              element: <Games /> },
    { path: Constants.DB_GAMES_TIC_TAC_TOE_ROUTE, element: <TicTacToe /> },
    { path: Constants.DB_GAMES_SNAKE_ROUTE,        element: <Snake /> },
    { path: Constants.DB_GAMES_MEMORY_MATCH_ROUTE, element: <MemoryMatch /> },
    { path: Constants.DB_GAMES_2048_ROUTE,         element: <Game2048 /> },
    { path: Constants.DB_GAMES_MINESWEEPER_ROUTE,  element: <Minesweeper /> },
    { path: Constants.DB_GAMES_CONNECT_FOUR_ROUTE, element: <ConnectFour /> },
    { path: Constants.DB_PASSWORD_MANAGER_ROUTE, element: <PasswordManagment />, exact: true },
    // Public: the generator is entirely self-contained — no API call, no storage, no auth —
    // so gating it only stopped people using a tool that works fine signed out, and kept a
    // genuinely useful page out of every search index.
    { path: Constants.DB_GENERATE_PASSWORD_ROUTE, element: <GeneratePassword /> },
    { path: Constants.DB_PLAYER_DEMO_ROUTE, element: <LazyPlayerDemo /> },
    { path: Constants.DB_WALLET_SHARE_ROUTE, element: <LazySharedDocument /> },

    // Legal pages. Public and linked from the footer — AdSense will not approve a
    // site without them, and a reviewer must be able to reach them signed out.
    { path: Constants.DB_ABOUT_ROUTE,   element: <AboutPage /> },
    { path: Constants.DB_PRIVACY_ROUTE, element: <PrivacyPolicy /> },
    { path: Constants.DB_TERMS_ROUTE,   element: <TermsOfService /> },
    { path: Constants.DB_CONTACT_ROUTE, element: <ContactPage /> },

    // ── Open browse surface ───────────────────────────────────────────────────
    // Reading the catalog and the IPO tracker needs no account, so links are
    // shareable and search engines can index them. The line is drawn at ACTING on
    // a record: playback, downloads, requests, votes, watchlist/like and anything
    // user-scoped stays behind PrivateRoute below, and the in-page controls for
    // those go through useRequireAuth() to prompt for sign-in.
    { path: Constants.DB_CINEMA_ROUTE, element: <Navigate to={Constants.DB_CINEMA_BROWSE_ROUTE} />, exact: true },
    { path: Constants.DB_CINEMA_BROWSE_ROUTE, element: <CinemaPageWrapper pageType="home"   key="home"   /> },
    { path: Constants.DB_CINEMA_MOVIES_ROUTE, element: <CinemaPageWrapper pageType="movies" key="movies" /> },
    { path: Constants.DB_CINEMA_SERIES_ROUTE, element: <CinemaPageWrapper pageType="series" key="series" /> },
    // Genre landing pages — same page component, genre read from :genreSlug.
    { path: Constants.DB_CINEMA_BROWSE_GENRE_ROUTE, element: <CinemaPageWrapper pageType="home"   key="home-genre"   /> },
    { path: Constants.DB_CINEMA_MOVIES_GENRE_ROUTE, element: <CinemaPageWrapper pageType="movies" key="movies-genre" /> },
    { path: Constants.DB_CINEMA_SERIES_GENRE_ROUTE, element: <CinemaPageWrapper pageType="series" key="series-genre" /> },
    { path: Constants.DB_MOVIE_DETIALS_ROUTE, element: <LazyRecordDetailPage /> },
    { path: Constants.DB_SERIES_DETIALS_ROUTE, element: <LazyRecordDetailPage /> },
    { path: Constants.DB_CINEMA_COLLECTION_ROUTE, element: <LazyCollectionPage /> },
    // Live TV. Public for the same reason the catalog is: the channel list is plain
    // metadata, playback streams from the channel's own CDN, and nothing here is
    // user-scoped, so a signed-out visitor can browse and watch.
    { path: Constants.DB_LIVE_TV_ROUTE, element: <LazyLiveTvPage /> },
    { path: Constants.DB_LIVE_PLAYER_ROUTE, element: <LazyLivePlayerPage /> },
    { path: Constants.DB_IPO_ROUTE, element: <LazyIpoListPage /> },
    { path: Constants.DB_IPO_DETAIL_ROUTE, element: <Suspense fallback={<IpoDetailSkeleton />}><LazyIpoDetailPage /></Suspense> },
  ],
  protected: [
    // Acting on a record — the files list is the download surface, the player is
    // the stream surface.
    { path: Constants.DB_RECORD_MEDIA_FILES_ROUTE, element: <LazyMediaFilesPage /> },
    { path: Constants.DB_PLAYER_ROUTE_PATTERN, element: <LazyHybridPlayerPage /> },
    { path: Constants.DB_DOWNLOAD_QUEUE_ROUTE, element: <Navigate to={Constants.DB_DOWNLOAD_CENTER_ROUTE} replace /> },
    { path: Constants.DB_DOWNLOAD_CENTER_ROUTE, element: <LazyDownloadQueuePage /> },
    { path: Constants.DB_MEDIA_DOWNLOADER_ROUTE, element: <LazyMediaDownloader /> },
    { path: Constants.DB_ADD_PASSWORD_ROUTE, element: <AddPassword /> },
    { path: Constants.DB_VIEW_PASSWORD_ROUTE, element: <ViewPassword /> },
    { path: Constants.DB_VAULT_TRASH_ROUTE, element: <VaultTrash /> },
    { path: Constants.EDIT_USER_PROFILE_ROUTE, element: <EditProfile /> },
    { path: Constants.USER_PROFILE_ROUTE, element: <Profile /> },
    { path: Constants.DB_MY_ACTIVITY_ROUTE, element: <LazyMyActivityPage /> },
    { path: Constants.DB_WALLET_ROUTE, element: <LazyWallet /> },
    { path: Constants.DB_TALLY_ROUTE, element: <LazyTally /> },
    // Before the :groupId route, or "report" is matched as a group id and the page never loads.
    { path: Constants.DB_TALLY_REPORT_ROUTE, element: <LazyTallyReport /> },
    // The three group tabs are NOT here -- they are nested under one layout route below, so the
    // group's chrome is mounted once instead of rebuilt on every tab click.
    { path: Constants.DB_IPO_MY_ROUTE, element: <LazyMyIposPage /> },
    { path: Constants.LOGOUT_ROUTE, element: <LogOut /> },
  ],
  admin: []
};

// ─── Inner app — reads mode from ThemeTokensContext ──────────────────────────
const ThemedApp = () => {
  const { mode } = useThemeMode();
  const [loading, setLoading] = useState(true);
  // Guarantee the boot loader runs at least one full animation loop (~2.6s: the
  // character build-in + one white-shimmer sweep) before we swap in the app, even
  // when init resolves faster — so the loader never flashes/cuts off mid-animation.
  const [minElapsed, setMinElapsed] = useState(false);
  const muiTheme = useMemo(() => buildMuiTheme(mode), [mode]);
  const location = useLocation();
  const navigate = useNavigate();

  // App-wide download lifecycle → /api/track/events reporter (Android-only,
  // no-op elsewhere). Mounted here (not in the download-queue page) so it
  // keeps listening regardless of which screen is on top.
  useDownloadEventReporter();

  // A tapped https://db-world.in/db-world/… link (Android App Links) routes into
  // the SPA instead of bouncing to the browser. No-op on web.
  useAppLinks(navigate);

  // Self-referencing <link rel="canonical"> per route. App-wide rather than per page:
  // the shell had no canonical at all, which is half of why Search Console reported
  // www.db-world.in as a duplicate it could not resolve.
  useCanonicalUrl();

  // A download-notification tap persists a one-shot route flag natively (see
  // MainActivity). We pull it from the plugin on mount (cold launch) and whenever the
  // app returns to the foreground (warm) — the SPA drives navigation when it's actually
  // ready, so there's no race with the WebView still booting.
  useEffect(() => {
    if (Capacitor.getPlatform() !== 'android') return undefined;
    let cancelled = false;
    let stateListener;
    const ROUTE_MAP = { downloads: Constants.DB_DOWNLOAD_QUEUE_ROUTE };
    const consumePending = async () => {
      try {
        const { route } = await DbWorldDownload.consumePendingRoute();
        if (!cancelled && route && ROUTE_MAP[route]) navigate(ROUTE_MAP[route]);
      } catch { /* older native build / web — ignore */ }
    };
    consumePending();
    (async () => {
      try {
        stateListener = await CapacitorApp.addListener('appStateChange', ({ isActive }) => {
          if (isActive) consumePending();
        });
      } catch { /* not native */ }
    })();
    return () => { cancelled = true; stateListener?.remove?.(); };
  }, [navigate]);
  // When set, the user opened a record detail in-app. The main <Routes>
  // renders against this background location so the underlying page stays
  // mounted (no refetch, scroll preserved); a second <Routes> mounts the
  // detail overlay on top — a bottom sheet on mobile, a modal on desktop.
  const background = location.state?.background;
  const isSheetViewport = useMediaQuery('(max-width:899.95px)');
  // While a detail overlay is open, shrink the page behind it for an iOS-style
  // "card stack" depth cue. The mobile sheet covers most of the screen so the page
  // can recede a long way; the desktop modal leaves a visible frame of page around
  // itself, where the same cue only works if it is slight.
  // Site chrome rules. The player is full-screen by design, and the admin console
  // brings its own layout — a public-site footer in either would be wrong. Everywhere
  // else gets it, which is also what keeps the legal links reachable from every page
  // AdSense might land on.
  const isPlayerRoute = location.pathname.includes('/player');
  const isAdminRoute  = location.pathname.startsWith(Constants.DB_ADMIN_BASE_ROUTE);
  const showFooter    = !isPlayerRoute && !isAdminRoute;

  const overlayOpen = !!background;
  const pageScaled = overlayOpen;
  const pageScale = isSheetViewport ? 0.94 : 0.985;
  const pageRadius = '16px';

  const renderRoutes = (routes) =>
    routes.map((route, i) => (
      <Route key={i} path={route.path} element={route.element} exact={route.exact} />
    ));

  useEffect(() => {
    let timeoutId;
    let resumeListener;
    let stateListener;

    const hideNativeStatusBar = async () => {
      if (!Capacitor.isNativePlatform()) return;
      try { await StatusBar.hide(); } catch { /* ignore */ }
    };

    const init = async () => {
      try {
        if (Capacitor.getPlatform() === 'android') {
          await hideNativeStatusBar();
          // On the very first launch the rationale screen (PermissionOnboardingGate) drives the
          // initial permission request; only auto-ensure once that has been shown, so the raw
          // system prompt doesn't pre-empt the explanation.
          if (localStorage.getItem(PERMISSIONS_ONBOARDED_KEY)) {
            try { await DbWorldDownload.ensurePermissions(); } catch { /* ignore */ }
          }
          try { resumeListener = await CapacitorApp.addListener('resume', hideNativeStatusBar); } catch { /* ignore */ }
          try {
            stateListener = await CapacitorApp.addListener('appStateChange', ({ isActive }) => {
              if (isActive) hideNativeStatusBar();
            });
          } catch { /* ignore */ }
        }
        timeoutId = setTimeout(() => setLoading(false), 1000);
      } catch {
        setLoading(false);
      }
    };

    init();

    return () => {
      if (timeoutId) clearTimeout(timeoutId);
      resumeListener?.remove?.();
      stateListener?.remove?.();
    };
  }, []);

  useEffect(() => {
    const t = setTimeout(() => setMinElapsed(true), 2800);
    return () => clearTimeout(t);
  }, []);

  // Fade out + remove the pre-React boot loader (lives in index.html, outside
  // #root) once the app is ready. The boot loader is the ONLY loader on cold
  // start — it plays its build-in + shimmer once, then we hand off to the app,
  // so there's no second in-app loader restarting the animation.
  useEffect(() => {
    if (loading || !minElapsed) return undefined;
    const el = document.getElementById('app-loader');
    if (!el) return undefined;
    el.classList.add('dbl-hide');
    const t = setTimeout(() => el.remove(), 500);
    return () => clearTimeout(t);
  }, [loading, minElapsed]);

  // Cold start: render nothing while the boot overlay is up (it covers the screen).
  if (loading || !minElapsed) {
    return null;
  }

  return (
    <ThemeProvider theme={muiTheme}>
      <CssBaseline />
      <NotifyProvider>
        <RequireAuthProvider>
        <CategoryProvider>
          {/* Transparent by default so the hybrid player's native video layer
              (behind the transparent WebView) shows through. Painted dark only while a
              detail overlay has scaled the page back, so the gap the recede opens up
              shows black rather than the native layer behind the WebView. */}
          <div style={{ background: overlayOpen ? '#000' : 'transparent' }}>
            <AppLockGate />
            <BackButtonHandler />
            <AppUpdateGate />
            <PushBootstrap />
            <DeviceCheckInBootstrap />
            <InstallAppPrompt />
            <PermissionOnboardingGate />
            <BiometricEnrollPrompt />
            <BiometricGate />
            {/* in-app self-update prompt (Android only) */}
            {/* Page chrome. Scales back slightly when the mobile detail sheet
                is open (depth cue); the sheet/backdrop render as siblings on
                top so they aren't affected by this transform.

                IMPORTANT: transform MUST be 'none' (not scale(1)) when idle —
                any transform here makes position:fixed descendants (the bottom
                nav, AppBar) anchor to this box instead of the viewport. */}
            <Box
              sx={{
                transform: pageScaled ? `scale(${pageScale})` : 'none',
                // Rounding and clipping are MOBILE ONLY, and that restriction is
                // load-bearing on desktop: `overflow: hidden` removes the page's own
                // scroll height, so the browser's scrollbar disappears the moment the
                // modal opens, the viewport gets ~15px wider, and the whole page reflows
                // — a visible flicker and a scrollbar that comes and goes. A transform
                // alone changes no layout, so the depth cue is free there.
                borderRadius: pageScaled && isSheetViewport ? pageRadius : 0,
                transformOrigin: 'top center',
                overflow: pageScaled && isSheetViewport ? 'hidden' : 'visible',
                transition: 'transform 0.32s cubic-bezier(0.32,0.72,0,1), border-radius 0.32s ease',
                minHeight: '100vh',
                // Column flex + `flex: 1` on the route area below is what keeps the footer AT THE
                // BOTTOM when a page renders little or nothing — while a lazy route chunk downloads,
                // or on an empty/errored page. As a plain block box the children just stacked from
                // the top, and since the Header is a `position: fixed` AppBar with no spacer in the
                // shell (each page supplies its own top padding), a zero-height route area left the
                // footer as the first in-flow element — rendering it at y=0, printed straight over
                // the header. Affects every lazy route, not one page.
                display: 'flex',
                flexDirection: 'column',
              }}
            >
            {/* A new page starts at the top; Back returns to where you were. React Router does
                neither, and the browser cannot -- see ScrollMemory for why. */}
            <ScrollMemory />
            {/* Hide app chrome on full-screen player routes so the video isn't blocked. */}
            {!isPlayerRoute && <Header />}
            {/* `minWidth: 0` alone is not enough here — see the width:100% note on the page shells
                this wraps. A flex item with auto side margins does not stretch. */}
            <Box component="main" sx={{ flex: '1 0 auto', minWidth: 0, display: 'flex', flexDirection: 'column' }}>
            <Suspense fallback={<AppLoader variant="bar" />}>
              <Routes location={background || location}>
                {renderRoutes(routeConfig.public)}
                <Route element={<PrivateRoute allowedRoles={[Constants.VIEWER_USER_ROLE, Constants.ADMIN_USER_ROLE, Constants.OWNER_USER_ROLE]} />}>
                  {renderRoutes(routeConfig.protected)}
                  {/* One group, three tabs, one mounted chrome. Written out rather than fed
                      through renderRoutes because that helper is flat, and the whole point here
                      is the nesting: the shell holds the header, balance and tab bar, and only
                      the <Outlet/> inside it changes when you switch tab. */}
                  <Route path={Constants.DB_TALLY_GROUP_ROUTE} element={<LazyTallyGroupShell />}>
                    <Route index element={<LazyTallyGroup />} />
                    <Route path="report" element={<LazyTallyGroupReport />} />
                    <Route path="history" element={<LazyTallyGroupHistory />} />
                  </Route>
                </Route>
                <Route element={<PrivateRoute allowedRoles={[Constants.ADMIN_USER_ROLE, Constants.OWNER_USER_ROLE]} />}>
                  {renderRoutes(routeConfig.admin)}
                </Route>
                <Route element={<PrivateRoute allowedRoles={[Constants.ADMIN_USER_ROLE, Constants.OWNER_USER_ROLE]} />}>
                  <Route path={Constants.DB_ADMIN_BASE_ROUTE} element={<AdminLayout />}>
                    <Route index element={<Navigate to="dashboard" replace />} />
                    {/* All module routes come from the registry — one source of truth. */}
                    {/* External tools (the sidebar's Tools section) have no route of their own. */}
                    {routedAdminModules().map((m) => {
                      const El = m.element;
                      return <Route key={m.id} path={m.path} element={<El />} />;
                    })}
                    {/* Legacy redirects — keep old links working */}
                    <Route path="activity-logs"    element={<Navigate to="../activity-center" replace />} />
                    <Route path="user-activity"    element={<Navigate to="../activity-center" replace />} />
                    <Route path="analytics"        element={<Navigate to="../activity-center" replace />} />
                    <Route path="media-requests"   element={<Navigate to="../requests?tab=media" replace />} />
                    <Route path="catalog-requests" element={<Navigate to="../requests?tab=catalog" replace />} />
                    <Route path="tmdb-sync"        element={<Navigate to="../records" replace />} />
                  </Route>
                </Route>
                <Route path="*" element={<ErrorPage />} />
              </Routes>
            </Suspense>
            </Box>
            {/* Outside the Suspense on purpose: while a lazy route chunk downloads the
                fallback replaces its children, and a footer that vanishes and reappears
                on every first navigation to a page reads as a layout glitch. */}
            {showFooter && <Footer />}
            </Box>

            {/* Detail overlay — only mounted when a record was opened IN-APP
                (location.state.background is set). Cold loads, shared URLs, and
                refreshes render the full RecordDetailPage instead via the main
                Routes above. The overlay is responsive: a bottom sheet on
                mobile (<md), a Netflix-style modal on desktop.

                NOTE: wrapped in its own Suspense with a `null` fallback so that
                when the lazy chunk loads on first open, the fallback does not
                replace the underlying page (which would lose scroll position
                and trigger a full re-fetch). */}
            {background && (
              <Suspense fallback={null}>
                <Routes>
                  {/* Public, matching the detail pages they overlay — a signed-out
                      visitor clicking a card opens the sheet/modal instead of being
                      bounced to login. The actions inside it still prompt. */}
                  <Route path={Constants.DB_MOVIE_DETIALS_ROUTE}  element={isSheetViewport ? <LazyRecordDetailSheet /> : <LazyRecordDetailModal />} />
                  <Route path={Constants.DB_SERIES_DETIALS_ROUTE} element={isSheetViewport ? <LazyRecordDetailSheet /> : <LazyRecordDetailModal />} />
                </Routes>
              </Suspense>
            )}
          </div>
        </CategoryProvider>
        </RequireAuthProvider>
      </NotifyProvider>
    </ThemeProvider>
  );
};

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ErrorBoundary>
        <ThemeTokensProvider>
          <AuthProvider>
            <Router>
              <ThemedApp />
            </Router>
          </AuthProvider>
        </ThemeTokensProvider>
      </ErrorBoundary>
      {/* Bottom-LEFT deliberately. The default bottom-right put the devtools bubble exactly
          where every page's FAB lives, so on a phone-width window it covered "Add expense"
          and there was nothing to press. Devtools are a no-op in production builds, so this
          only ever affected development -- which is where it is most confusing. */}
      <ReactQueryDevtools initialIsOpen={false} buttonPosition="bottom-left" />
    </QueryClientProvider>
  );
}

export default App;
