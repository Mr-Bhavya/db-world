// Navbar — Cinema with floating pill bottom nav (mobile) + themed desktop bar
import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { alpha } from '@mui/material/styles';
import Constants from '@shared/constants';
import { notify } from '@shared/notify';
import SearchOverlay from '../screens/search';
import { fetchPageCategories, fetchUnreadCount, fetchNotifications } from '../api/cinemaApi';
import DB_WORLD_TEAL_SVG from '@assets/images/db-circle-icon.webp';

import {
  AppBar,
  Toolbar,
  IconButton,
  Button,
  ButtonBase,
  Box,
  Badge,
  useTheme,
  useMediaQuery,
  styled,
} from '@mui/material';
import {
  Search as SearchIcon,
  ExpandMore as ExpandMoreIcon,
  Movie as MovieIcon,
  Tv as TvIcon,
  Home as HomeIcon,
  NotificationsOutlined as BellIcon,
  ArrowBack as BackIcon,
  FileDownload as DownloadIcon,
  GridViewRounded as GenreIcon,
} from '@mui/icons-material';
import { AnimatePresence } from 'framer-motion';
import { Capacitor } from '@capacitor/core';
import { useQuery } from '@tanstack/react-query';
import GenreMenu from './GenreMenu';
import { genrePath, pagePath } from '../utils/genreNav';
import { useCategory } from './CategoryContext';
import NotificationPanel from '@shared/notifications/NotificationPanel';
import { useActiveDownloadCount } from '../download-queue/useActiveDownloadCount';
import useDeviceTier from '../hooks/useDeviceTier';
import { MOBILE_TOOLBAR_H } from './navMetrics';
import useSystemBarSurface from '@platform/android/useSystemBarSurface';
import { SYSTEM_BAR_LAYER } from '@platform/android/systemBarAppearance';

// Download nav icon with a live badge showing how many downloads are running/queued.
function DownloadNavIcon() {
  const count = useActiveDownloadCount();
  return (
    <Badge
      badgeContent={count}
      color="primary"
      overlap="circular"
      sx={{ '& .MuiBadge-badge': { fontSize: '0.55rem', height: 15, minWidth: 15, p: '0 4px' } }}
    >
      <DownloadIcon />
    </Badge>
  );
}

// ─── Styled components ────────────────────────────────────────────────────────

const StyledAppBar = styled(AppBar, {
  shouldForwardProp: (p) => !['scrolled', 'coverColor'].includes(p),
})(({ scrolled, coverColor, theme }) => ({
  background: scrolled
    ? alpha(theme.palette.background.paper ?? '#141414', 0.97)
    : coverColor
      ? 'transparent'
      : `linear-gradient(180deg, ${alpha(theme.palette.common.black, 0.75)} 0%, transparent 100%)`,
  // NO backdrop-filter. The scrolled background is 0.97 alpha — visually opaque — so a
  // blur behind it could never be seen, but it still forced the compositor to re-sample
  // the full width of the page behind the bar on every scroll frame. That was the bulk
  // of the scroll cost on Android, paid for an effect nobody can see.
  boxShadow: scrolled ? `0 1px 0 ${alpha(theme.palette.common.white, 0.06)}` : 'none',
  borderBottom: 'none',
  transition: Capacitor.getPlatform() === 'android' ? 'none' : 'background 0.4s ease',
  backgroundImage: 'none',
}));

/** Desktop text-only nav link */
const NavLink = styled(Button, {
  shouldForwardProp: (p) => p !== 'active',
})(({ active, theme }) => ({
  color: active
    ? theme.palette.text.primary
    : alpha(theme.palette.text.primary ?? '#fff', 0.68),
  textTransform: 'none',
  fontWeight: active ? 700 : 400,
  fontSize: '0.875rem',
  letterSpacing: '0.01em',
  borderRadius: 0,
  padding: '4px 10px',
  minWidth: 'auto',
  lineHeight: 1.4,
  background: 'none',
  border: 'none',
  boxShadow: 'none',
  position: 'relative',
  transition: 'color 0.15s ease',
  '&:hover': {
    color: theme.palette.text.primary,
    background: 'none',
    boxShadow: 'none',
  },
  '&::after': {
    content: '""',
    position: 'absolute',
    bottom: -1,
    left: '50%',
    transform: 'translateX(-50%)',
    width: active ? '5px' : 0,
    height: active ? '5px' : 0,
    borderRadius: '50%',
    backgroundColor: theme.palette.primary.main,
    transition: 'width 0.2s ease, height 0.2s ease',
  },
}));

/**
 * Outer wrapper: full-width fixed bar that uses flexbox to centre the pill.
 * Using a flex-wrapper + auto margins avoids transform: translateX(-50%) which
 * can create a ghost horizontal-scroll on some browsers/devices.
 */
const FloatingNavWrapper = styled(Box)(() => ({
  position: 'fixed',
  bottom: 16,
  left: 0,
  right: 0,
  zIndex: 1200,
  display: 'flex',
  justifyContent: 'center',
  alignItems: 'center',
  padding: '0 12px',         // minimum edge gap on narrow screens
  pointerEvents: 'none',     // clicks fall through the wrapper to the page
}));

/** The pill itself — not positioned, just sized + styled */
const FloatingBottomNav = styled(Box)(({ theme }) => ({
  display: 'inline-flex',
  alignItems: 'center',
  pointerEvents: 'auto',
  maxWidth: 'calc(100vw - 24px)',  // never wider than the screen
  overflow: 'hidden',
  background: alpha(theme.palette.common.black, 0.92),
  backdropFilter: 'blur(28px)',
  WebkitBackdropFilter: 'blur(28px)',
  borderRadius: 50,
  border: `1px solid ${alpha(theme.palette.common.white, 0.09)}`,
  boxShadow: `0 8px 32px ${alpha(theme.palette.common.black, 0.6)}, inset 0 1px 0 ${alpha(theme.palette.common.white, 0.05)}`,
  height: 60,
  padding: '4px 6px',
}));

/** Single item inside the floating pill */
const FloatingNavItem = styled(ButtonBase, {
  shouldForwardProp: p => p !== 'active',
})(({ active, theme }) => ({
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 3,
  padding: '0 14px',
  height: '100%',
  borderRadius: 40,
  // flex: allow items to shrink when system font is very large
  flex: '1 1 auto',
  minWidth: 44,
  overflow: 'hidden',
  color: active
    ? theme.palette.common.white
    : alpha(theme.palette.common.white, 0.42),
  background: active
    ? alpha(theme.palette.primary.main, 0.22)
    : 'transparent',
  transition: 'color 0.18s ease, background 0.18s ease',
  '&:hover': {
    color: alpha(theme.palette.common.white, 0.82),
    background: alpha(theme.palette.common.white, 0.07),
  },
}));

// ─── TV Drawer (≥ 1920px + coarse pointer) ───────────────────────────────────

function TvDrawer({ activeId, unreadCount, onSearch, onGenres, onBell, onNavigate, isAndroid }) {
  const [expanded, setExpanded] = React.useState(false);
  const theme = useTheme();

  const tvItems = [
    { id: 0, title: 'Home',          route: Constants.DB_CINEMA_BROWSE_ROUTE,  icon: <HomeIcon /> },
    { id: 1, title: 'Movies',        route: Constants.DB_CINEMA_MOVIES_ROUTE,  icon: <MovieIcon /> },
    { id: 2, title: 'TV Shows',      route: Constants.DB_CINEMA_SERIES_ROUTE,  icon: <TvIcon /> },
    { id: 3, title: 'Search',        route: null,                               icon: <SearchIcon /> },
    { id: 4, title: 'Genres',        route: null,                               icon: <GenreIcon /> },
    { id: 5, title: 'Notifications', route: null,                               icon: (
        <Badge badgeContent={unreadCount > 0 ? unreadCount : null} color="error" max={99}
          sx={{ '& .MuiBadge-badge': { fontSize: '0.6rem', height: 16, minWidth: 16, p: '0 4px' } }}>
          <BellIcon />
        </Badge>
      )
    },
    ...(isAndroid ? [{ id: 6, title: 'Downloads', route: Constants.DB_DOWNLOAD_QUEUE_ROUTE, icon: <DownloadNavIcon /> }] : []),
  ];

  const handleItemClick = (item, e) => {
    if (item.id === 3) { onSearch?.(); }
    else if (item.id === 4) { onGenres?.(e); }
    else if (item.id === 5) { onBell?.(e); }
    else if (item.route) { onNavigate?.(item.route); }
  };

  return (
    <Box
      onFocus={() => setExpanded(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setExpanded(false);
      }}
      sx={{
        position: 'fixed',
        top: 0,
        left: 0,
        bottom: 0,
        width: expanded ? 220 : 72,
        zIndex: 1300,
        background: alpha(theme.palette.common.black, 0.82),
        backdropFilter: 'blur(16px)',
        WebkitBackdropFilter: 'blur(16px)',
        borderRight: `1px solid ${alpha(theme.palette.common.white, 0.08)}`,
        pt: 6,
        pb: 4,
        display: 'flex',
        flexDirection: 'column',
        gap: 0.5,
        overflow: 'hidden',
        transition: 'width 0.25s ease',
      }}
    >
      {tvItems.map((item) => {
        const isActive = item.id === activeId;
        return (
          <ButtonBase
            key={item.id}
            tabIndex={0}
            focusRipple
            onClick={(e) => handleItemClick(item, e)}
            sx={{
              display: 'flex',
              alignItems: 'center',
              gap: 2,
              px: 2,
              py: 1.5,
              minHeight: 52,
              borderRadius: 1,
              mx: 1,
              color: isActive
                ? theme.palette.common.white
                : alpha(theme.palette.common.white, 0.55),
              background: isActive
                ? alpha(theme.palette.primary.main, 0.18)
                : 'transparent',
              borderLeft: isActive
                ? `3px solid ${theme.palette.primary.main}`
                : '3px solid transparent',
              transition: 'color 0.18s ease, background 0.18s ease',
              '&:hover': {
                color: theme.palette.common.white,
                background: alpha(theme.palette.common.white, 0.08),
              },
              '&.Mui-focusVisible': {
                outline: `4px solid ${theme.palette.primary.main}`,
                outlineOffset: -4,
              },
              justifyContent: 'flex-start',
              overflow: 'hidden',
              whiteSpace: 'nowrap',
            }}
          >
            <Box sx={{ display: 'flex', flexShrink: 0, fontSize: '1.4rem', lineHeight: 1 }}>
              {item.icon}
            </Box>
            <Box
              component="span"
              sx={{
                fontSize: '0.95rem',
                fontWeight: isActive ? 700 : 400,
                letterSpacing: '0.01em',
                opacity: expanded ? 1 : 0,
                transition: 'opacity 0.2s ease',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {item.title}
            </Box>
          </ButtonBase>
        );
      })}
    </Box>
  );
}

// ─── Component ────────────────────────────────────────────────────────────────

function Navbar({ coverColor, bleedUnderTop = false }) {
  const theme    = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('sm')); // < 600px only
  const tier     = useDeviceTier();
  const isTv     = tier === 'tv';
  const navigate = useNavigate();
  const location = useLocation();

  const isAndroid = Capacitor.getPlatform() === 'android';

  const {
    selectedCategory,
    selectedNav,
    selectCategory,
    clearCategory,
    selectNav,
  } = useCategory();

  const scrollTimerRef = useRef(null);

  const [isScrolled,        setIsScrolled]        = useState(false);
  const [searchActive,      setSearchActive]      = useState(false);
  const [genreAnchorEl,     setGenreAnchorEl]     = useState(null);
  const [unreadCount,       setUnreadCount]       = useState(0);
  const [bellAnchorEl,      setBellAnchorEl]      = useState(null);

  // All page navigation items (used by desktop nav + routing sync)
  const navItems = useMemo(() => [
    { id: 0, title: 'Home',       route: Constants.DB_CINEMA_BROWSE_ROUTE,  icon: <HomeIcon /> },
    { id: 1, title: 'Movies',     route: Constants.DB_CINEMA_MOVIES_ROUTE,  icon: <MovieIcon /> },
    { id: 2, title: 'TV Shows',   route: Constants.DB_CINEMA_SERIES_ROUTE,  icon: <TvIcon /> },
    { id: 3, title: 'Categories', route: null,                               icon: null },
    ...(isAndroid ? [{ id: 4, title: 'Downloads', route: Constants.DB_DOWNLOAD_QUEUE_ROUTE, icon: <DownloadNavIcon /> }] : []),
  ], [isAndroid]);

  // Mobile bottom pill items: Home / Movies / Shows / Search / Downloads
  const bottomNavItems = useMemo(() => [
    { id: 0,  title: 'Home',      route: Constants.DB_CINEMA_BROWSE_ROUTE,  icon: <HomeIcon /> },
    { id: 1,  title: 'Movies',    route: Constants.DB_CINEMA_MOVIES_ROUTE,  icon: <MovieIcon /> },
    { id: 2,  title: 'Shows',     route: Constants.DB_CINEMA_SERIES_ROUTE,  icon: <TvIcon /> },
    { id: 99, title: 'Search',    route: null,                               icon: <SearchIcon /> },
    ...(isAndroid ? [{ id: 4, title: 'Downloads', route: Constants.DB_DOWNLOAD_QUEUE_ROUTE, icon: <DownloadNavIcon /> }] : []),
  ], [isAndroid]);

  // Which cinema section the URL is on. Also decides which genre list the menu
  // shows and which section its links point at, so the menu and the page can
  // never disagree. Read straight off the path (not off selectedNav) so it is
  // already correct on the very first render.
  const pageKey = useMemo(() => {
    const path = location.pathname;
    if (path.includes(Constants.DB_CINEMA_MOVIES_ROUTE)) return 'movies';
    if (path.includes(Constants.DB_CINEMA_SERIES_ROUTE)) return 'series';
    return 'home';
  }, [location.pathname]);

  // Sync selectedNav with current URL
  useEffect(() => {
    const idx = pageKey === 'movies' ? 1 : pageKey === 'series' ? 2 : 0;
    selectNav(navItems[idx]);
  }, [pageKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Scroll detection
  // While the bar is solid (or carries its top-down scrim) the status bar must show that same
  // colour; a transparent bar over the cover leaves the screen's own surface in charge.
  const barFill = isTv ? null : isScrolled
    ? alpha(theme.palette.background.paper ?? '#141414', 0.97)
    : (isMobile && coverColor) ? null : alpha(theme.palette.common.black, 0.75);
  useSystemBarSurface(barFill, SYSTEM_BAR_LAYER.HEADER);

  useEffect(() => {
    // Two thresholds, not one. A single `scrollY > 10` sits right where a finger rests at
    // the top of the page: a few px of drift flipped `scrolled` on and off repeatedly, and
    // each flip restarted a 0.4s background transition — the header flicker.
    const onScroll = () => {
      if (scrollTimerRef.current) cancelAnimationFrame(scrollTimerRef.current);
      scrollTimerRef.current = requestAnimationFrame(() => {
        const y = window.scrollY;
        setIsScrolled((was) => (was ? y > 4 : y > 28));
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      if (scrollTimerRef.current) cancelAnimationFrame(scrollTimerRef.current);
      window.removeEventListener('scroll', onScroll);
    };
  }, []);

  // Genre list for THIS section (Movies and TV Shows expose different genres).
  // Same query key CinemaPage uses, so the two share one cached fetch.
  const { data: categoryData } = useQuery({
    queryKey: ['cinema-categories', pageKey],
    queryFn: () => fetchPageCategories(pageKey),
    staleTime: 10 * 60 * 1000,
    gcTime: 30 * 60 * 1000,
  });
  const categoryList = useMemo(
    () => (Array.isArray(categoryData) ? categoryData : []),
    [categoryData]
  );

  // Load unread notification count once on mount.
  // Also surface a one-shot snackbar for REQUEST_FULFILLED notifications — admins
  // mark a media request fulfilled on the admin side and the user sees a toast
  // the next time they load the app. sessionStorage dedupes so the same toast
  // does not fire on every navbar remount within a session.
  useEffect(() => {
    fetchUnreadCount()
      .then(count => {
        const c = Number(count) || 0;
        setUnreadCount(c);
        if (c > 0) {
          fetchNotifications(30)
            .then(list => {
              if (!Array.isArray(list)) return;
              let seen = [];
              try {
                seen = JSON.parse(sessionStorage.getItem('dbw.fulfilledSeen') || '[]');
              } catch { seen = []; }
              const fresh = list.filter(n =>
                !n.read
                && ['REQUEST_FULFILLED', 'REQUEST_DISMISSED', 'CATALOG_INGESTED', 'CATALOG_FULFILLED_BY_SEARCH'].includes(n.type)
                && !seen.includes(n.id)
              );
              if (fresh.length === 0) return;

              fresh.forEach(n => {
                const isCatalogIn = n.type === 'CATALOG_INGESTED';
                const isCatalogBySearch = n.type === 'CATALOG_FULFILLED_BY_SEARCH';
                const isFulfilled = n.type === 'REQUEST_FULFILLED';
                const isDismissed = n.type === 'REQUEST_DISMISSED';

                let message;
                if (isCatalogIn) {
                  message = `"${n.recordTitle}" has been added to the catalog. We'll notify you again when media files arrive.`;
                } else if (isCatalogBySearch) {
                  message = `"${n.recordTitle}" is now available — use search to download the file.`;
                } else if (isFulfilled) {
                  message = `"${n.recordTitle}" is now available — your request was fulfilled.`;
                } else {
                  message = n.message
                    ? `Your request for "${n.recordTitle}" was dismissed: ${n.message}`
                    : `Your request for "${n.recordTitle}" was dismissed by an admin.`;
                }

                // Dismissed catalog requests don't have a record yet (recordId is 0 sentinel).
                const canRoute = !(isDismissed && (!n.recordId || n.recordId === 0));

                notify[isDismissed ? 'warning' : 'success'](message, {
                  duration: isDismissed ? 8000 : 6000,
                  action: canRoute
                    ? {
                        label: 'View',
                        onClick: () => {
                          const isSeries = ['TV_SERIES', 'SERIES', 'TV'].includes((n.recordType ?? '').toUpperCase());
                          const slug = (n.recordTitle ?? '').trim().replace(/\s+/g, '-').toLowerCase();
                          const param = n.recordId ? `${n.recordId}-${slug}` : encodeURIComponent(n.recordTitle ?? '');
                          const route = (isSeries
                            ? Constants.DB_SERIES_DETIALS_ROUTE
                            : Constants.DB_MOVIE_DETIALS_ROUTE
                          ).replace(':title', param);
                          navigate(route);
                        },
                      }
                    : undefined,
                });
              });

              try {
                sessionStorage.setItem(
                  'dbw.fulfilledSeen',
                  JSON.stringify([...seen, ...fresh.map(n => n.id)])
                );
              } catch { /* storage full or disabled */ }
            })
            .catch(() => {});
        }
      })
      .catch(() => {});
  //  and navigate are stable refs from their providers; empty dep is intentional
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ─── Handlers ────────────────────────────────────────────────────────────────

  const handleNavSelect = useCallback((item, e) => {
    if (item.id === 3) {
      setGenreAnchorEl(e?.currentTarget ?? null);
    } else if (item.id === 99) {
      setSearchActive(true);
    } else {
      selectNav(item);
      setGenreAnchorEl(null);
      if (item.route) navigate(item.route);
      clearCategory();
    }
  }, [selectNav, navigate, clearCategory]);

  const handleBackToHome = useCallback((e) => {
    handleNavSelect(navItems[0], e);
  }, [handleNavSelect, navItems]);

  // The menu entries are real links, so the route change is already under way by
  // the time this runs — CinemaPage re-derives the genre from the URL, and puts
  // the new page at the top. Setting the context here only keeps the nav label
  // from flickering for one frame.
  const handleGenrePick = useCallback((genre) => {
    if (genre) selectCategory(genre); else clearCategory();
  }, [selectCategory, clearCategory]);

  const genreHref = useCallback((genre) => genrePath(pageKey, genre), [pageKey]);
  const allGenresLabel = pageKey === 'movies' ? 'All Movies'
    : pageKey === 'series' ? 'All TV Shows'
      : 'All Genres';

  const handleBellClick = (e) => setBellAnchorEl(e.currentTarget);
  const handleBellClose = () => setBellAnchorEl(null);
  const handleUnreadClear = useCallback(() => setUnreadCount(0), []);

  // ─── Derived state ───────────────────────────────────────────────────────────

  const isMediaPage = selectedNav && (selectedNav.id === 1 || selectedNav.id === 2);

  const iconBtn = (onClick, children, extraSx = {}) => (
    <IconButton
      size="medium"
      onClick={onClick}
      sx={{
        color: alpha(theme.palette.common.white, 0.9),
        '&:hover': { color: theme.palette.common.white, bgcolor: alpha(theme.palette.common.white, 0.06) },
        ...extraSx,
      }}
    >
      {children}
    </IconButton>
  );

  // ─── JSX ─────────────────────────────────────────────────────────────────────

  if (isTv) {
    return (
      <>
        <TvDrawer
          activeId={selectedNav?.id ?? 0}
          unreadCount={unreadCount}
          onSearch={() => setSearchActive(true)}
          onGenres={(e) => setGenreAnchorEl(e?.currentTarget ?? document.body)}
          onBell={(e) => setBellAnchorEl(e?.currentTarget ?? document.body)}
          onNavigate={(route) => { navigate(route); }}
          isAndroid={isAndroid}
        />
        {/* Spacer so page content isn't hidden under the 72px drawer */}
        <Box sx={{ ml: '72px' }} />

        <GenreMenu
          anchorEl={genreAnchorEl}
          categories={categoryList}
          selectedId={selectedCategory?.id ?? null}
          allLabel={allGenresLabel}
          allHref={pagePath(pageKey)}
          hrefFor={genreHref}
          onPick={handleGenrePick}
          onClose={() => setGenreAnchorEl(null)}
        />
        <NotificationPanel
          anchorEl={bellAnchorEl}
          onClose={handleBellClose}
          onUnreadClear={handleUnreadClear}
          hasUnread={unreadCount > 0}
        />
        <AnimatePresence>
          {searchActive && <SearchOverlay onClose={() => setSearchActive(false)} />}
        </AnimatePresence>
      </>
    );
  }

  return (
    <>
      {/* ── AppBar ── */}
      <StyledAppBar
        position="fixed"
        scrolled={isScrolled}
        coverColor={isMobile ? (coverColor ?? null) : null}
      >
        <Toolbar sx={{ minHeight: { xs: `${MOBILE_TOOLBAR_H}px`, md: '68px' }, px: { xs: 1.5, md: 4 } }}>

          {/* LEFT */}
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexGrow: 1, minWidth: 0 }}>
            {isMobile ? (
              isMediaPage ? (
                <>
                  <IconButton size="small" onClick={handleBackToHome}
                    sx={{ color: '#fff', p: 0.5 }}>
                    <BackIcon sx={{ fontSize: '1.3rem' }} />
                  </IconButton>
                  <Box component="span" sx={{ fontWeight: 700, fontSize: '1.2rem', color: '#fff', letterSpacing: '-0.01em', lineHeight: 1 }}>
                    {selectedNav?.title}
                  </Box>
                </>
              ) : (
                <>
                  <Link to={Constants.DB_WORLD_HOME_ROUTE} style={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}>
                    <img src={DB_WORLD_TEAL_SVG} alt="Logo" style={{ height: 26 }} />
                  </Link>
                  <Box component="span" sx={{ fontWeight: 700, fontSize: '1.2rem', color: '#fff', letterSpacing: '-0.01em', lineHeight: 1 }}>
                    {selectedNav?.title ?? 'Home'}
                  </Box>
                </>
              )
            ) : (
              // Desktop: logo + nav links
              <>
                <Link to={Constants.DB_WORLD_HOME_ROUTE} style={{ textDecoration: 'none', display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                  <img src={DB_WORLD_TEAL_SVG} alt="Logo" style={{ height: 30 }} />
                  <Box component="span" sx={{ fontWeight: 800, fontSize: '1.15rem', color: theme.palette.primary.main, letterSpacing: '-0.02em', lineHeight: 1 }}>
                    DB Cinema
                  </Box>
                </Link>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, ml: 1 }}>
                  {navItems.map(item => (
                    <NavLink
                      key={item.id}
                      active={item.id === 3 ? Boolean(selectedCategory) : selectedNav?.id === item.id}
                      onClick={(e) => handleNavSelect(item, e)}
                      endIcon={item.id === 3
                        ? <ExpandMoreIcon sx={{ fontSize: '1rem !important', ml: -0.5 }} />
                        : undefined}
                    >
                      {item.id === 3 && selectedCategory ? selectedCategory.name : item.title}
                    </NavLink>
                  ))}
                </Box>
              </>
            )}
          </Box>

          {/* RIGHT */}
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.3, flexShrink: 0 }}>
            {/* Bell — shown on all screen sizes */}
            {iconBtn(handleBellClick, (
              <Badge
                badgeContent={unreadCount > 0 ? unreadCount : null}
                color="error"
                max={99}
                sx={{ '& .MuiBadge-badge': { fontSize: '0.6rem', height: 16, minWidth: 16, p: '0 4px' } }}
              >
                <BellIcon sx={{ fontSize: '1.3rem' }} />
              </Badge>
            ))}

            {/* Genres — mobile only; on desktop the "Categories" nav link opens the
                same menu, and two triggers for one panel just read as a duplicate.
                A grid glyph, not sliders: this browses categories, it doesn't
                open filter controls. The dot marks an active genre, since the
                colour change alone is easy to miss over bright hero art. */}
            {isMobile && iconBtn(
              (e) => setGenreAnchorEl(e.currentTarget),
              <Badge
                variant="dot"
                color="primary"
                invisible={!selectedCategory}
                sx={{ '& .MuiBadge-badge': { right: 1, top: 2, boxShadow: '0 0 0 2px rgba(0,0,0,0.5)' } }}
              >
                <GenreIcon sx={{ fontSize: '1.25rem' }} />
              </Badge>,
              selectedCategory ? { color: theme.palette.primary.main } : {},
            )}

            {/* Search — desktop only */}
            {!isMobile && (
              iconBtn(() => setSearchActive(true), <SearchIcon sx={{ fontSize: '1.35rem' }} />)
            )}
          </Box>
        </Toolbar>
      </StyledAppBar>

      {/* ── Genre menu ── */}
      <GenreMenu
        anchorEl={genreAnchorEl}
        categories={categoryList}
        selectedId={selectedCategory?.id ?? null}
        allLabel={allGenresLabel}
        allHref={pagePath(pageKey)}
        hrefFor={genreHref}
        onPick={handleGenrePick}
        onClose={() => setGenreAnchorEl(null)}
      />

      {/* ── Notification panel ── */}
      <NotificationPanel
        anchorEl={bellAnchorEl}
        onClose={handleBellClose}
        onUnreadClear={handleUnreadClear}
        hasUnread={unreadCount > 0}
      />

      {/* ── Search Overlay ── */}
      <AnimatePresence>
        {searchActive && <SearchOverlay onClose={() => setSearchActive(false)} />}
      </AnimatePresence>

      {/* ── Spacer ──
            desktop → always 0; the hero bleeds under the transparent AppBar.
            mobile  → 0 when a hero is on the page (it reserves the toolbar band
                      itself and runs its artwork underneath, Hotstar-style),
                      otherwise the toolbar height so content clears the bar.
      ── */}
      {/* Skipped when a hero is present: it reserves this band itself, with the same
          constant. See navMetrics. */}
      <Box sx={{ height: { xs: bleedUnderTop ? '0px' : `${MOBILE_TOOLBAR_H}px`, md: '0px' } }} />

      {/* ── Floating pill bottom navigation (mobile only) ── */}
      {isMobile && (
        <FloatingNavWrapper>
          <FloatingBottomNav>
            {bottomNavItems.map(item => {
              const isActive = item.id === 99
                ? searchActive
                : selectedNav?.id === item.id;
              return (
                <FloatingNavItem
                  key={item.id}
                  active={isActive}
                  onClick={(e) => handleNavSelect(item, e)}
                >
                  <Box sx={{ display: 'flex', fontSize: '1.3rem', lineHeight: 1, flexShrink: 0 }}>
                    {item.icon}
                  </Box>
                  {/* Use px (not rem) so system font-size can't blow up the pill */}
                  <Box component="span" sx={{
                    fontSize: '9px',
                    fontWeight: isActive ? 700 : 400,
                    letterSpacing: '0.03em',
                    lineHeight: 1,
                    color: 'inherit',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    maxWidth: '100%',
                  }}>
                    {item.title}
                  </Box>
                </FloatingNavItem>
              );
            })}
          </FloatingBottomNav>
        </FloatingNavWrapper>
      )}

    </>
  );
}

export default Navbar;
