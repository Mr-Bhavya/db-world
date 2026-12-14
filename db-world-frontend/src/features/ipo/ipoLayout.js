/**
 * The IPO app's page shell.
 *
 * <p>The measure itself lives in {@link module:shared/layout/pageMeasure} and is shared with the
 * record detail page, so a 27" monitor is treated the same in both. What is specific to these
 * pages is only the clearance for the fixed app bar.
 *
 * <p>History, because the numbers moved twice: the detail page was capped at 1100 and the list at
 * 1500, with My IPOs uncapped, so navigating between the three changed the measure. 1100 squeezed
 * the Overview's two-column grid to about 515px a side -- the financials table in one of them --
 * while the one genuinely long-form block on the page still ran past 140 characters a line. A flat
 * 1500 fixed that page and still left a television half empty, hence the rising ceiling.
 */
import { PAGE_MEASURE_SX, PROSE_MAX_W } from '@shared/layout/pageMeasure';
import { HEADER_HEIGHT } from '@shared/components/layout/Header';

export { PROSE_MAX_W };

const SAFE_AREA_TOP = 'var(--db-safe-area-inset-top, env(safe-area-inset-top, 0px))';
export const IPO_PAGE_TOP = SAFE_AREA_TOP;

export const IPO_LIST_HEADER_HEIGHT = 44;
export const IPO_LIST_HEADER_TOP = `max(8px, ${SAFE_AREA_TOP})`;
export const IPO_LIST_FILTER_TOP =
  `calc(${IPO_LIST_HEADER_TOP} + ${IPO_LIST_HEADER_HEIGHT}px + 8px)`;

/** Fixed app-bar clearance, including the Android edge-to-edge status-bar inset. */
export const IPO_APP_BAR_TOP = {
  xs: `calc(${HEADER_HEIGHT.xs}px + ${SAFE_AREA_TOP})`,
  md: `calc(${HEADER_HEIGHT.md}px + ${SAFE_AREA_TOP})`,
  xl: `calc(${HEADER_HEIGHT.xl}px + ${SAFE_AREA_TOP})`,
};

/** The Telegram-style IPO detail toolbar's occupied height. */
export const IPO_DETAIL_HEADER_HEIGHT = 44;

/** IPO detail owns the top chrome, so its floating pills begin below only the system status bar. */
export const IPO_DETAIL_SURFACE_TOP = `max(8px, ${SAFE_AREA_TOP})`;

/** Sticky tab strip clearance: Android inset, then the IPO detail toolbar. */
export const IPO_DETAIL_TABS_TOP =
  `calc(${IPO_DETAIL_SURFACE_TOP} + ${IPO_DETAIL_HEADER_HEIGHT}px + 8px)`;

/**
 * The page shell: clears the fixed app bar, then the shared measure.
 *
 * <p>Spread it and override what a page needs: `{ ...PAGE_SX, pb: 3 }`.
 */
export const PAGE_SX = {
  pt: {
    xs: `calc(${HEADER_HEIGHT.xs}px + 24px)`,
    md: `calc(${HEADER_HEIGHT.md}px + 24px)`,
    xl: `calc(${HEADER_HEIGHT.xl}px + 24px)`,
  },
  pb: 4,
  ...PAGE_MEASURE_SX,
};

/** Detail shell without the common app-bar clearance hidden on this route. */
export const IPO_DETAIL_PAGE_SX = {
  ...PAGE_SX,
  pt: 0,
};

/** IPO list shell after removing the shared app header. */
export const IPO_LIST_PAGE_SX = {
  ...PAGE_SX,
  pt: 2,
};
