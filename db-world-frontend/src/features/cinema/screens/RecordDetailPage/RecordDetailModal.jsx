import React, { useCallback, useRef, useState } from 'react';
import { Box, IconButton, useMediaQuery } from '@mui/material';
import { alpha } from '@mui/material/styles';
import { motion, AnimatePresence } from 'framer-motion';
import { useLocation, useNavigate } from 'react-router-dom';
import CloseIcon from '@mui/icons-material/Close';
import { HERO_CONTROL_SIZE, HERO_CONTROL_TOP } from './HeroTrailer';
import NativeStatusBarScrim from '@platform/android/NativeStatusBarScrim';
import { useT } from '@shared/theme/ThemeContext';
import RecordDetailContent from './RecordDetailContent';
import SheetDialog from '@shared/components/SheetDialog';

// Expand transition: when opened from a card or hover popup (originRect supplied by
// HoverPopup.goDetail / openRecord), the modal starts at that element's exact position
// and scale, springs out to fill the screen, and on close RETURNS to it — one object
// moving, rather than a panel that grows from somewhere and then dies in the middle.
//
// The return leg is what was missing: opening morphed out of the card and closing faded
// in place, so the two halves of the same gesture didn't match. For entry points with no
// origin (deep link, keyboard) it falls back to a symmetric scale in/out.
const NFXExpand = React.forwardRef(function NFXExpand(
  { in: inProp, children, onExited, originRect, reducedMotion },
  ref
) {
  const vw = typeof window !== 'undefined' ? window.innerWidth  : 1440;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 900;
  // Cap matches the Paper maxWidth below (1360 on TV) so the grow start-scale
  // stays accurate on very large screens.
  const modalW = Math.min(vw * 0.92, vw >= 1920 ? 1360 : 1150);

  // The modal shell at the origin element's footprint, used for BOTH ends of the
  // journey so the morph is reversible.
  const atOrigin = originRect
    ? {
        opacity: originRect.width < 120 ? 0 : 1,
        scale: Math.min(originRect.width / modalW, 0.92),
        x: Math.round((originRect.left + originRect.width  / 2) - vw / 2),
        y: Math.round((originRect.top  + originRect.height / 2) - vh / 2),
      }
    : { opacity: 0, scale: 0.9, x: 0, y: 0 };

  const spring = reducedMotion
    ? { duration: 0.16 }
    // Slightly softer and better damped than before: at 290/26 the shell overshot
    // enough to show a sliver of backdrop past its own edge on a wide screen.
    : { type: 'spring', stiffness: 260, damping: 30, mass: 0.9 };

  return (
    <AnimatePresence onExitComplete={onExited}>
      {inProp && (
        <motion.div
          ref={ref}
          initial={atOrigin}
          animate={{ opacity: 1, scale: 1, x: 0, y: 0 }}
          exit={{
            ...atOrigin,
            // Leaving is quicker than arriving. A close that takes as long as an open
            // feels like the app is arguing with you.
            transition: reducedMotion ? { duration: 0.12 } : { duration: 0.26, ease: [0.4, 0, 0.2, 1] },
          }}
          transition={spring}
          style={{ transformOrigin: 'center center' }}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
});

export default function RecordDetailModal() {
  const navigate = useNavigate();
  const location = useLocation();
  const T = useT();
  const isTV = useMediaQuery('(min-width:1920px)');
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  const maxW = isTV ? 1360 : 1150;
  const [open, setOpen] = useState(true);
  const [scrollEl, setScrollEl] = useState(null);
  const closingRef = useRef(false);

  const setScrollerRef = useCallback((node) => {
    setScrollEl(node);
  }, []);

  const originRect = location.state?.originRect ?? null;

  const handleClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    setOpen(false);
  }, []);

  const handleExited = useCallback(() => {
    const background = location.state?.background;
    if (background) {
      // `restoreScrollKey` names the history entry this is returning to, so the reader lands
      // back at the row they opened rather than at the top of the page. Every dismissal that is
      // not the Back button comes through here -- ✕, the backdrop, Escape, the swipe -- and a
      // replace is otherwise indistinguishable from opening something new.
      navigate(background.pathname + (background.search ?? ''), {
        replace: true,
        state: { restoreScrollKey: background.key },
      });
    } else {
      navigate(-1);
    }
  }, [navigate, location.state]);

  return (
    <SheetDialog
      // This overlay owns its own history: it is opened by a route with `state.background` and
      // closed by unwinding that entry. Letting SheetDialog push a second entry for it means Back
      // pops one of the two and leaves the other, which breaks the close AND loses the scroll
      // position of the page underneath.
      disableBack
      open={open}
      onClose={handleClose}
      maxWidth={false}
      scroll="paper"
      TransitionComponent={NFXExpand}
      TransitionProps={{ onExited: handleExited, originRect, reducedMotion }}
      PaperProps={{
        ref: setScrollerRef,
        sx: {
          width: '92vw',
          maxWidth: maxW,
          maxHeight: '92vh',
          borderRadius: 3,
          overflow: 'auto',
          bgcolor: 'transparent',
          boxShadow: '0 32px 90px rgba(0,0,0,0.7)',
          // Slim, theme-aware scrollbar that sits inside the rounded Paper.
          // The 3px transparent border + padding-box clip insets the thumb so
          // it reads as a pill rather than flush against the rounded edge.
          scrollbarWidth: 'thin',
          scrollbarColor: `${alpha(T.text, 0.28)} transparent`,
          '&::-webkit-scrollbar': { width: 10 },
          '&::-webkit-scrollbar-track': { background: 'transparent' },
          '&::-webkit-scrollbar-thumb': {
            backgroundColor: alpha(T.text, 0.24),
            borderRadius: 999,
            border: '3px solid transparent',
            backgroundClip: 'padding-box',
          },
          '&::-webkit-scrollbar-thumb:hover': {
            backgroundColor: alpha(T.text, 0.42),
            backgroundClip: 'padding-box',
          },
        },
      }}
      slotProps={{
        backdrop: {
          sx: {
            // Blurred rather than merely dark. A flat 82% black reads as a lid dropped
            // over the page; blurring what is behind puts the modal in front of it
            // instead, and lets the dim come down to 68% so the page is still legibly
            // THERE — which is the point of a modal over a browse page.
            bgcolor: alpha('#000', 0.68),
            backdropFilter: 'blur(10px) saturate(120%)',
            WebkitBackdropFilter: 'blur(10px) saturate(120%)',
          },
        },
      }}
    >
      <NativeStatusBarScrim tint="#101012" zIndex={1400} />
      <Box sx={{ position: 'relative' }}>
        {/* Scrolls away with the hero rather than staying pinned: a pinned
            button collided with the sticky pill nav, which occupies the same
            corner the moment the bar sticks. PillNav grows its own back control
            when that happens, so there is always one way out and never two
            stacked on each other. */}
        <IconButton
          onClick={handleClose}
          size="small"
          aria-label="Close detail"
          sx={{
            position: 'absolute',
            top: HERO_CONTROL_TOP,
            left: { xs: 12, md: 18 },
            zIndex: 20,
            bgcolor: alpha('#000', 0.6), color: '#fff',
            border: `1px solid ${alpha('#fff', 0.18)}`,
            backdropFilter: 'blur(8px)',
            width: HERO_CONTROL_SIZE, height: HERO_CONTROL_SIZE,
            '&:hover': { bgcolor: alpha('#000', 0.82) },
          }}
        >
          <CloseIcon sx={{ fontSize: 18 }} />
        </IconButton>

        <RecordDetailContent
          inModal
          scrollRoot={scrollEl}
          onClose={handleClose}
          stickyOffset={0}
          preview={location.state?.cardRecord ?? null}
        />
      </Box>
    </SheetDialog>
  );
}