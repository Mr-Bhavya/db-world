import React, { useEffect, useRef, useState } from 'react';
import { Box, Container, IconButton, Tooltip } from '@mui/material';
import { alpha } from '@mui/material/styles';
import { AnimatePresence, motion } from 'framer-motion';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import { useT } from '@shared/theme/ThemeContext';
import { PAGE_MEASURE_SX, PAGE_PX } from '@shared/layout/pageMeasure';
import { SYSTEM_INSETS_CHANGED_EVENT } from '@platform/android/systemBarAppearance';

const readStatusInset = () => {
  if (typeof window === 'undefined') return 0;
  const value = getComputedStyle(document.documentElement)
    .getPropertyValue('--db-safe-area-inset-top');
  return Number.parseFloat(value) || 0;
};

/**
 * Sticky horizontal pill nav with IntersectionObserver-driven scrollspy.
 * Sections is an array of { id, label }. Clicking a pill smooth-scrolls to
 * the matching section element on the page.
 *
 * scrollRoot lets the observer use a custom scroll container — needed when
 * the page is rendered inside a Dialog (the dialog's scroll container, not
 * the viewport, is what actually scrolls).
 *
 * onDismiss, when given, adds a back/close control that appears only once the
 * bar has stuck to the top. This is how Prime Video and Hotstar handle it: the
 * hero's own close scrolls away with the artwork, and the sticky header takes
 * over the job — so there is always exactly one visible way out, and the two
 * never sit on top of each other.
 *
 * `title` rides along with it: once the hero has gone, this bar is the only thing on
 * screen that says WHICH record you are reading, and a page of cast and reviews looks
 * much like any other. Tablet and up only — on a phone the pill row already fills the
 * width, and squeezing a title in would cost more than it tells you.
 */
export default function PillNav({
  sections, scrollRoot = null, stickyOffset = 0, onDismiss = null, title = null,
}) {
  const T = useT();
  const [active, setActive] = useState(sections[0]?.id);
  const [stuck, setStuck] = useState(false);
  const [statusInset, setStatusInset] = useState(readStatusInset);
  const effectiveStickyOffset = stickyOffset + statusInset;
  const barRef = useRef(null);
  const sentinelRef = useRef(null);

  useEffect(() => {
    const update = () => setStatusInset(readStatusInset());
    window.addEventListener(SYSTEM_INSETS_CHANGED_EVENT, update);
    return () => window.removeEventListener(SYSTEM_INSETS_CHANGED_EVENT, update);
  }, []);

  // A zero-height marker directly above the bar: once it leaves the top of the
  // scroller, the bar is pinned. Cheaper and less jittery than reading
  // scrollTop on every frame, and it works the same in the page, the dialog and
  // the sheet because it observes whichever root it's given.
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return undefined;
    const io = new IntersectionObserver(
      ([entry]) => setStuck(!entry.isIntersecting),
      { root: scrollRoot, rootMargin: `-${effectiveStickyOffset + 1}px 0px 0px 0px`, threshold: 0 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [scrollRoot, effectiveStickyOffset]);

  useEffect(() => {
    if (!sections.length) return;

    const observer = new IntersectionObserver(
      (entries) => {
        // Pick the entry that is most prominently in view.
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio);
        if (visible[0]) setActive(visible[0].target.id);
      },
      {
        root: scrollRoot,
        // Bias toward the top half — so a section feels "active" once its top
        // is reasonably near the sticky pill bar, not only when fully visible.
        rootMargin: `-${effectiveStickyOffset + 60}px 0px -45% 0px`,
        threshold: [0, 0.25, 0.5, 0.75, 1],
      },
    );

    sections.forEach((s) => {
      const el = document.getElementById(s.id);
      if (el) observer.observe(el);
    });
    return () => observer.disconnect();
  }, [sections, scrollRoot, effectiveStickyOffset]);

  // Center the active pill within the horizontally-scrolling bar.
  // NOTE: must scroll the bar HORIZONTALLY ourselves — never scrollIntoView.
  // The bar is position:sticky, so scrollIntoView uses the pill's in-flow
  // (top-of-content) position and yanks the whole page back to the top, which
  // is what made clicking a tab "scroll then snap back to the start".
  useEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    const activeEl = bar.querySelector(`[data-id="${active}"]`);
    if (!activeEl) return;
    const left = activeEl.offsetLeft - (bar.clientWidth - activeEl.clientWidth) / 2;
    bar.scrollTo({ left: Math.max(0, left), behavior: 'smooth' });
  }, [active]);

  const handleClick = (id) => {
    setActive(id);
    const el = document.getElementById(id);
    if (!el) return;
    // Scroll the KNOWN container explicitly rather than relying on
    // scrollIntoView's nearest-scrollable-ancestor guess, which is unreliable
    // inside a Dialog/sheet. scrollRoot is the dialog/sheet scroller (or null
    // for the full-page/window case). Defer a frame so a just-expanded mobile
    // sheet has switched from locked (overflow:hidden) to scrollable first.
    requestAnimationFrame(() => {
      const root = scrollRoot;
      if (root && typeof root.scrollTo === 'function') {
        const rootRect = root.getBoundingClientRect();
        const elRect   = el.getBoundingClientRect();
        const top = root.scrollTop + (elRect.top - rootRect.top) - effectiveStickyOffset - 56;
        root.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
      } else {
        const y = window.scrollY + el.getBoundingClientRect().top - effectiveStickyOffset - 64;
        window.scrollTo({ top: Math.max(0, y), behavior: 'smooth' });
      }
    });
  };

  return (
    <>
      {/* Stuck-detector. Sits in normal flow just above the bar. */}
      <Box ref={sentinelRef} aria-hidden sx={{ height: 1, mt: '-1px' }} />

    <Box sx={{
      position: 'sticky',
      top: `calc(${stickyOffset}px + var(--db-safe-area-inset-top, env(safe-area-inset-top, 0px)))`,
      zIndex: 10,
      // Lower opacity + saturation boost so content reads as blurring THROUGH the
      // bar as it scrolls behind, rather than sliding under a flat panel.
      //
      // Tinted from the same elevated surface RecordDetailContent paints, not
      // T.bg: in dark mode T.bg is pure AMOLED black while the body sits on
      // #141414, so tinting from T.bg made the bar a visibly darker band.
      bgcolor: alpha(T.bg === '#000000' ? '#141414' : T.bg, 0.72),
      // Only while stuck. A backdrop-filter re-samples and re-blurs whatever is behind the
      // element on every frame it is composited, which on a long page means every frame of
      // every scroll — and this is a full-width bar. In normal flow there is nothing behind
      // it but the page's own background, so the filter costs that per-frame work and buys
      // literally nothing. Dropping it there is invisible and gives the phone back the part
      // of the scroll before the bar starts floating.
      backdropFilter: stuck ? 'blur(22px) saturate(180%)' : 'none',
      WebkitBackdropFilter: stuck ? 'blur(22px) saturate(180%)' : 'none',
      // Edge and shadow ONLY while stuck. In normal flow the bar has nothing to separate
      // itself from — the border was just a line drawn across the page under the pills.
      // It earns its keep the moment the bar starts floating over scrolled content, which
      // is exactly what `stuck` already tells us.
      borderBottom: `1px solid ${stuck ? alpha(T.text, 0.08) : 'transparent'}`,
      boxShadow: stuck ? `0 2px 16px ${alpha(T.text, 0.06)}` : 'none',
      transition: 'border-color .2s ease, box-shadow .2s ease',
      '&::before': {
        content: '""',
        position: 'absolute',
        left: 0,
        right: 0,
        top: 'calc(-1 * var(--db-safe-area-inset-top, env(safe-area-inset-top, 0px)))',
        bottom: 0,
        zIndex: -1,
        pointerEvents: 'none',
        bgcolor: alpha(T.bg === '#000000' ? '#141414' : T.bg, 0.72),
        backdropFilter: stuck ? 'blur(22px) saturate(180%)' : 'blur(12px) saturate(125%)',
        WebkitBackdropFilter: stuck ? 'blur(22px) saturate(180%)' : 'blur(12px) saturate(125%)',
      },
    }}>
      {/* The shared measure, or the pills drift out of alignment with the sections they
          scroll to. Only the phone inset differs: the pills are a horizontal scroller and
          want the extra 8px of run. */}
      <Container maxWidth={false} sx={{
        ...PAGE_MEASURE_SX,
        px: { ...PAGE_PX, xs: 1 },
        display: 'flex', alignItems: 'center', gap: 1,
      }}>
        {/* Takes over from the hero's close once that has scrolled away. */}
        <AnimatePresence initial={false}>
          {onDismiss && stuck && (
            <Box
              component={motion.div}
              initial={{ width: 0, opacity: 0, marginRight: 0 }}
              animate={{ width: 'auto', opacity: 1 }}
              exit={{ width: 0, opacity: 0, marginRight: 0 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              sx={{ flexShrink: 0, overflow: 'hidden' }}
            >
              <Tooltip title="Back" placement="bottom">
                <IconButton
                  size="small"
                  onClick={onDismiss}
                  aria-label="Back"
                  sx={{
                    width: 44, height: 44,
                    color: T.text,
                    bgcolor: alpha(T.text, 0.08),
                    border: `1px solid ${alpha(T.text, 0.12)}`,
                    '&:hover': { bgcolor: alpha(T.text, 0.16) },
                  }}
                >
                  <ArrowBackIcon sx={{ fontSize: 18 }} />
                </IconButton>
              </Tooltip>
            </Box>
          )}
        </AnimatePresence>

        {/* Appears with the back control and retires with it, so the two read as one
            header rather than a button that arrives on its own. */}
        <AnimatePresence initial={false}>
          {title && stuck && (
            <Box
              component={motion.div}
              initial={{ opacity: 0, x: -8 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -8 }}
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              sx={{
                display: { xs: 'none', sm: 'block' },
                flexShrink: 1, minWidth: 0,
                maxWidth: { sm: 200, md: 300, xl: 420 },
                mr: 0.5,
                color: T.text, fontWeight: 800, letterSpacing: -0.2,
                fontSize: { sm: '0.92rem', xl: '1.05rem' },
                whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
              }}
            >
              {title}
            </Box>
          )}
        </AnimatePresence>

        <Box
          ref={barRef}
          component="nav"
          aria-label="Record detail sections"
          sx={{
            display: 'flex', gap: 0.75, py: 1.25, minWidth: 0, flex: 1,
            overflowX: 'auto',
            scrollbarWidth: 'none',
            '&::-webkit-scrollbar': { display: 'none' },
          }}
        >
          {sections.map((s) => {
            const isActive = active === s.id;
            return (
              <Box
                key={s.id}
                data-id={s.id}
                component={motion.button}
                aria-current={isActive ? 'location' : undefined}
                whileTap={{ scale: 0.96 }}
                onClick={() => handleClick(s.id)}
                sx={{
                  position: 'relative',
                  px: { xs: 1.75, sm: 2.25 },
                  py: { xs: 0.75, sm: 0.85 },
                  minHeight: 44,
                  borderRadius: 999,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                  fontSize: { xs: '0.78rem', sm: '0.86rem', xl: '0.95rem' },
                  fontWeight: 700,
                  letterSpacing: 0.2,
                  // Active pill is a solid light chip with dark text — the
                  // streaming-service convention, and it reads as selected at a
                  // glance where a teal fill competed with the teal CTAs.
                  color: isActive ? '#111' : T.textMuted,
                  bgcolor: 'transparent',
                  border: `1px solid ${isActive ? 'transparent' : alpha(T.text, 0.1)}`,
                  flexShrink: 0,
                  transition: 'color .2s, border-color .2s',
                  '&:hover': {
                    color: isActive ? '#111' : T.text,
                    borderColor: isActive ? 'transparent' : alpha(T.text, 0.22),
                  },
                }}
              >
                {isActive && (
                  <Box
                    component={motion.span}
                    layoutId="pill-nav-bg"
                    sx={{
                      position: 'absolute', inset: 0,
                      bgcolor: '#fff',
                      borderRadius: 999,
                      boxShadow: `0 4px 16px ${alpha('#000', 0.4)}`,
                      zIndex: 0,
                    }}
                    transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                  />
                )}
                <Box component="span" sx={{ position: 'relative', zIndex: 1 }}>
                  {s.label}
                </Box>
              </Box>
            );
          })}
        </Box>
      </Container>
    </Box>
    </>
  );
}
