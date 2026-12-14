import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Box, Typography, Button } from '@mui/material';
import { alpha } from '@mui/material/styles';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import TrendingUpIcon from '@mui/icons-material/TrendingUp';
import RocketLaunchRoundedIcon from '@mui/icons-material/RocketLaunchRounded';
import BookmarkAddedOutlinedIcon from '@mui/icons-material/BookmarkAddedOutlined';
import { useT } from '@shared/theme';
import Constants from '@shared/constants';
import {
  IPO_LIST_FILTER_TOP,
  IPO_LIST_HEADER_HEIGHT,
  IPO_LIST_HEADER_TOP,
  IPO_LIST_PAGE_SX,
} from '../ipoLayout';
import { useIpos } from '../hooks/useIpo';
import { formatIstTime, groupIposByStage, matchesIpoQuery } from '../utils/format';
import IpoHero from '../components/IpoHero';
import IpoFilterBar from '../components/IpoFilterBar';
import IpoCard from '../components/IpoCard';
import IpoCardSkeleton from '../components/IpoCardSkeleton';
import WhyUseThis from '../components/WhyUseThis';
import IpoLearn from '../components/IpoLearn';
import AdSlot from '@shared/ads/AdSlot';

const SKELETON_COUNT = 8;
const STICKY_GLASS_FILTER = 'blur(18px) saturate(160%)'; // ds-allow-hardcode: measured list glass blur

/**
 * Sticky heading for one grouped section. Sticks to just under the fixed app bar so you always know
 * which stage the cards under your cursor belong to while scrolling a long list, the whole point of
 * grouping is lost if the label scrolls away from the cards it describes.
 */
function SectionHeading({ label, count, stickyTop }) {
  const T = useT();
  return (
    <Box sx={{
      position: 'sticky',
      top: stickyTop,
      zIndex: 2,
      display: 'flex', alignItems: 'center', gap: 1,
      py: 1, mb: 1.25,
      // Matches the page background rather than using a transparent blur: cards scrolling under a
      // translucent heading on AMOLED black turn it into mud.
      bgcolor: T.bg,
    }}>
      <Typography sx={{
        fontSize: { xs: 13, sm: 14 }, fontWeight: 800, color: T.textPrimary, letterSpacing: -0.1,
      }}>
        {label}
      </Typography>
      <Typography sx={{
        fontSize: 11, fontWeight: 800, color: T.textMuted,
        px: 0.75, py: 0.15, borderRadius: 999, bgcolor: T.glassHover,
      }}>
        {count}
      </Typography>
      <Box sx={{ flex: 1, height: '1px', bgcolor: T.border }} />
    </Box>
  );
}

const DEFAULT_TYPE = 'mainboard';
const DEFAULT_SORT = 'date';

export default function IpoListPage() {
  const T = useT();
  const navigate = useNavigate();
  const reduce = useReducedMotion();
  const filterRef = useRef(null);
  const [showStickyHeader, setShowStickyHeader] = useState(false);
  const [filterHeight, setFilterHeight] = useState(0);

  // Filter/sort live in the URL query string (not local state) so that leaving for an IPO's
  // detail page and coming back, via the detail page's history "back", lands on the SAME
  // filtered/sorted list, instead of resetting to defaults on remount. Also makes a filtered
  // view shareable/bookmarkable and survive a refresh. Absent params fall back to the defaults.
  const [searchParams, setSearchParams] = useSearchParams();
  const type = searchParams.get('type') || DEFAULT_TYPE;
  const status = searchParams.get('status') || '';
  const sort = searchParams.get('sort') || DEFAULT_SORT;

  const { data, isLoading, isError, refetch, isFetching } = useIpos({ status, type, sort });
  const lastUpdated = formatIstTime(data?.lastUpdated);

  useEffect(() => {
    const update = () => setShowStickyHeader(window.scrollY > IPO_LIST_HEADER_HEIGHT + 12);
    update();
    window.addEventListener('scroll', update, { passive: true });
    return () => window.removeEventListener('scroll', update);
  }, []);

  useEffect(() => {
    const node = filterRef.current;
    if (!node) return undefined;
    const update = () => setFilterHeight(Math.ceil(node.getBoundingClientRect().height));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  // Search is local state, not a URL param: it's a transient "find this one" gesture rather than a
  // view worth sharing or restoring, and every keystroke in the query string would bury the back
  // button under history entries.
  const [query, setQuery] = useState('');
  // The `?? []` lives INSIDE the memo: as a separate `const` it minted a fresh array reference on
  // every render whenever the query was still in flight, which defeats the memo entirely.
  const ipos = useMemo(
    () => (data?.ipos ?? []).filter((ipo) => matchesIpoQuery(ipo, query)),
    [data?.ipos, query],
  );

  // Group into urgency-ordered sections ONLY when no explicit status filter is applied. With a
  // status chosen the user has already said what they want to look at, so a single "Open now"
  // heading over the whole grid would be noise; without one, the sections are what turn a flat
  // wall of cards into something scannable.
  const sections = useMemo(() => (status ? null : groupIposByStage(ipos)), [status, ipos]);

  const hasActiveFilter = !!status || type !== 'all' || !!query;

  // Scroll restoration is not this page's job any more. It used to keep its own copy --
  // saved by IpoCard, flagged by IpoDetailPage, replayed here 80ms after the list rendered
  // -- and that copy fought the app-wide one in `ScrollMemory`, which restored the reader's
  // position only for this to overwrite it with zero a moment later. See ScrollMemory for
  // why there is exactly one of these now.

  // Column count follows the available width instead of four guessed breakpoints: `auto-fill`
  // fits as many ~300px tracks as there's room for, so 360px gets 1, a tablet gets 2, and the
  // capped 1500px container tops out at 4 of roughly 348px each. The old fixed `xl: repeat(4)`
  // had no container cap behind it, so an ultrawide window stretched four cards across the
  // entire viewport and every one of them read as a dense wall.
  //
  // `min(100%, 300px)` rather than a bare `300px` is what keeps it safe at the small end: a
  // grid track's automatic minimum is the min-content size of its contents, so a long
  // unbreakable string in a card could otherwise force the track, and the page, wider than a
  // 360px viewport. Clamping the minimum to the container width can never overflow it.
  const gridTemplateColumns = 'repeat(auto-fill, minmax(min(100%, 300px), 1fr))'; // ds-allow-hardcode

  // Only non-default values are written to the URL, so it stays clean (no `?type=mainboard&status=`
  // noise) at the default view. `replace: true` means a filter tweak shouldn't push a history entry you
  // then have to "back" through.
  const handleFilterChange = ({ status: nextStatus, type: nextType, sort: nextSort }) => {
    const next = {};
    if (nextType && nextType !== DEFAULT_TYPE) next.type = nextType;
    if (nextStatus) next.status = nextStatus;
    if (nextSort && nextSort !== DEFAULT_SORT) next.sort = nextSort;
    setSearchParams(next, { replace: true });
  };

  return (
    <Box sx={{ ...IPO_LIST_PAGE_SX, pb: 3, color: T.textPrimary }}>
      <Box
        aria-hidden
        sx={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          height: 'var(--db-safe-area-inset-top, env(safe-area-inset-top, 0px))',
          zIndex: 6,
          pointerEvents: 'none',
          background: `linear-gradient(to bottom, ${T.bg}, ${alpha(T.bg, 0.64)})`,
        }}
      />
      <IpoHero lastUpdated={lastUpdated} />

      <AnimatePresence initial={false}>
        {showStickyHeader && (
          <Box
            component={motion.div}
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, y: -8 }}
            transition={{ duration: reduce ? 0.12 : 0.18, ease: 'easeOut' }}
            sx={{
              position: 'fixed',
              top: IPO_LIST_HEADER_TOP,
              left: 0,
              right: 0,
              zIndex: 6,
              height: IPO_LIST_HEADER_HEIGHT,
              pointerEvents: 'none',
              '&::after': {
                content: '""',
                position: 'absolute',
                inset: 0,
                bottom: -18,
                zIndex: -1,
                pointerEvents: 'none',
                background: `linear-gradient(to bottom, ${alpha(T.bg, 0.78)} 0%, ${alpha(T.bg, 0.38)} 65%, ${alpha(T.bg, 0)} 100%)`,
              },
            }}
          >
            <Box sx={{
              ...IPO_LIST_PAGE_SX,
              pt: 0,
              pb: 0,
              height: IPO_LIST_HEADER_HEIGHT,
              display: 'flex',
              alignItems: 'center',
              gap: 1,
            }}>
              <Box sx={{
                minWidth: 0,
                flex: 1,
                height: IPO_LIST_HEADER_HEIGHT,
                px: 1.75,
                display: 'flex',
                alignItems: 'center',
                gap: 0.9,
                borderRadius: 999,
                color: T.textPrimary,
                bgcolor: alpha(T.bg, 0.78),
                border: `1px solid ${alpha(T.textPrimary, 0.14)}`,
                backdropFilter: STICKY_GLASS_FILTER,
                WebkitBackdropFilter: STICKY_GLASS_FILTER,
                pointerEvents: 'auto',
              }}>
                <RocketLaunchRoundedIcon sx={{ fontSize: 19, color: T.teal, flexShrink: 0 }} />
                <Typography noWrap sx={{ fontSize: 15, fontWeight: 800 }}>
                  IPO Radar
                </Typography>
                {!isLoading && (
                  <Typography sx={{
                    ml: 'auto', fontSize: 11, fontWeight: 800,
                    color: T.textMuted, whiteSpace: 'nowrap',
                  }}>
                    {ipos.length} {ipos.length === 1 ? 'IPO' : 'IPOs'}
                  </Typography>
                )}
              </Box>
              <Button
                onClick={() => navigate(Constants.DB_IPO_MY_ROUTE)}
                aria-label="Open My IPOs"
                sx={{
                  minWidth: 44,
                  width: { xs: 44, sm: 'auto' },
                  height: IPO_LIST_HEADER_HEIGHT,
                  px: { xs: 0, sm: 1.5 },
                  borderRadius: 999,
                  textTransform: 'none',
                  fontWeight: 800,
                  color: T.textPrimary,
                  bgcolor: alpha(T.bg, 0.78),
                  border: `1px solid ${alpha(T.textPrimary, 0.14)}`,
                  backdropFilter: STICKY_GLASS_FILTER,
                  WebkitBackdropFilter: STICKY_GLASS_FILTER,
                  pointerEvents: 'auto',
                  '&:hover': { bgcolor: T.glassHover, color: T.teal },
                }}
              >
                <BookmarkAddedOutlinedIcon sx={{ fontSize: 19 }} />
                <Box component="span" sx={{ display: { xs: 'none', sm: 'inline' }, ml: 0.75 }}>
                  My IPOs
                </Box>
              </Button>
            </Box>
          </Box>
        )}
      </AnimatePresence>

      <Box
        ref={filterRef}
        sx={{
          position: 'sticky',
          top: IPO_LIST_FILTER_TOP,
          zIndex: 5,
          display: 'flow-root',
          mb: { xs: 2, sm: 2.5 },
          p: 0.5,
          mx: -0.5,
          borderRadius: 3.5,
          bgcolor: T.bg,
          border: `1px solid ${alpha(T.textPrimary, 0.1)}`,
          boxShadow: `0 8px 22px ${alpha(T.bg, 0.72)}`, // ds-allow-hardcode: measured sticky elevation
          isolation: 'isolate',
          '&::after': {
            content: '""',
            position: 'absolute',
            left: 0,
            right: 0,
            top: '100%',
            height: 14,
            zIndex: -1,
            pointerEvents: 'none',
            background: `linear-gradient(to bottom, ${alpha(T.bg, 0.88)}, ${alpha(T.bg, 0)})`,
          },
          '& > *': { mb: '0 !important' },
        }}
      >
        <IpoFilterBar
          type={type}
          status={status}
          sort={sort}
          onChange={handleFilterChange}
          count={isLoading ? null : ipos.length}
          query={query}
          onQueryChange={setQuery}
        />
      </Box>

      {isError && data && (
        <Typography role="alert" sx={{ color: T.error, mb: 2 }}>
          Unable to refresh IPOs. Showing previously loaded data.
          <Button onClick={() => refetch()} disabled={isFetching}>Retry</Button>
        </Typography>
      )}

      {isLoading ? (
        <Box sx={{ display: 'grid', gap: { xs: 1.5, sm: 2 }, gridTemplateColumns }}>
          {Array.from({ length: SKELETON_COUNT }).map((_, i) => (
            <IpoCardSkeleton key={i} />
          ))}
        </Box>
      ) : isError && !data ? (
        <Box role="alert" sx={{ textAlign: 'center', py: 6 }}>
          <Typography sx={{ color: T.textPrimary, mb: 1 }}>Unable to load IPOs.</Typography>
          <Button onClick={() => refetch()} disabled={isFetching}>Retry</Button>
        </Box>
      ) : ipos.length === 0 ? (
        <motion.div
          initial={{ opacity: 0, scale: 0.97 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.28, ease: 'easeOut' }}
        >
          <Box sx={{
            display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
            textAlign: 'center', gap: 1.5, py: { xs: 6, sm: 9 },
            borderRadius: 4, border: `1px dashed ${T.border}`, bgcolor: T.glass,
          }}>
            <Box sx={{
              width: 60, height: 60, borderRadius: '50%', display: 'flex',
              alignItems: 'center', justifyContent: 'center', bgcolor: T.glassHover,
            }}>
              <TrendingUpIcon sx={{ fontSize: 30, color: T.textMuted }} />
            </Box>
            <Typography sx={{ fontSize: 17, fontWeight: 800, color: T.textPrimary }}>No IPOs found</Typography>
            <Typography sx={{ fontSize: 13.5, color: T.textMuted, maxWidth: 340, lineHeight: 1.6 }}>
              {hasActiveFilter
                ? 'No IPOs match these filters right now.'
                : 'Nothing to show yet. Check back soon.'}
            </Typography>
            {hasActiveFilter && (
              <Button
                variant="outlined"
                size="small"
                onClick={() => { setQuery(''); setSearchParams({}, { replace: true }); }}
                sx={{
                  mt: 0.5, textTransform: 'none', fontWeight: 700, fontSize: 12.5,
                  borderColor: T.border, color: T.textPrimary, bgcolor: T.glass,
                  '&:hover': { borderColor: T.teal, bgcolor: T.tealBg, color: T.teal },
                }}
              >
                Clear filters
              </Button>
            )}
          </Box>
        </motion.div>
      ) : sections ? (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: { xs: 3, sm: 3.5 } }}>
          {sections.map((section) => (
            <Box key={section.key}>
              <SectionHeading
                label={section.label}
                count={section.ipos.length}
                stickyTop={`calc(${IPO_LIST_FILTER_TOP} + ${filterHeight}px + 8px)`}
              />
              <Box sx={{ display: 'grid', gap: { xs: 1.5, sm: 2 }, gridTemplateColumns }}>
                {section.ipos.map((ipo, i) => (
                  <IpoCard key={ipo.id} ipo={ipo} index={i} />
                ))}
              </Box>
            </Box>
          ))}
        </Box>
      ) : (
        <Box sx={{ display: 'grid', gap: { xs: 1.5, sm: 2 }, gridTemplateColumns }}>
          {ipos.map((ipo, i) => (
            <IpoCard key={ipo.id} ipo={ipo} index={i} />
          ))}
        </Box>
      )}

      {/* Below the grid, above the explainer blocks, in view only after the visitor
          has actually read the list, which is where AdSense wants a display unit.

          `ready` is load-bearing, not decoration: this slot sits OUTSIDE the
          conditional above, so before the gate existed it also rendered over the
          skeleton grid and over the "No IPOs found" card. An ad on an empty-state
          card is precisely the screen-without-content AdSense rejected the site for. */}
      <AdSlot slot="ipoList" ready={!isLoading && ipos.length > 0} minHeight={120} />

      <WhyUseThis />
      <IpoLearn />
    </Box>
  );
}
