/**
 * The cinema navbar's own dimensions, in one place.
 *
 * These were duplicated as literals across three files and had already drifted: the
 * mobile Toolbar and its spacer are 52px, while both heroes reserved
 * `calc(56px + env(safe-area-inset-top, 0px))` for the same band. So the hero pushed
 * itself down by 4px more than the bar occupies — plus the whole safe-area inset, which
 * the AppBar never consumed — and the difference showed as a gap between the header and
 * the top of the card deck.
 *
 * Edge-to-edge Android now reports real insets through NativeAppearance, so the AppBar,
 * spacer and hero all reserve the SAME toolbar plus safe-area band. Artwork may draw
 * beneath the bar, but text and controls do not.
 */

/** Mobile (`xs`) toolbar height. Must equal the Toolbar's minHeight AND its spacer. */
export const MOBILE_TOOLBAR_H = 52;

/**
 * What a hero must reserve at the top to clear the fixed navbar on mobile.
 *
 * A hero runs its artwork UNDER the bar and reserves the band itself, which is why the
 * navbar drops its spacer when one is present (`bleedUnderTop`). The two numbers are
 * therefore use the same inset expression and must stay that way.
 */
export const HERO_TOP_INSET =
  `calc(${MOBILE_TOOLBAR_H}px + var(--db-safe-area-inset-top, env(safe-area-inset-top, 0px)))`;
