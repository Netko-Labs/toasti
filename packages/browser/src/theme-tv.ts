/**
 * Toasti's scale on a TV (docs/decisions.md, "Toasti on a TV"): a screen across the room. Every
 * measure of the TV's screens is here, in points of a 960 × 540 stage: a point is two pixels on a
 * 1080p TV and four on a 4K one (`tvUnit`), so the layout is the same on both. The colours, the
 * type and the shapes are Toasti's own (`theme.ts`): pills and circles, Bricolage for titles,
 * bare icons, and the focus ring's colour for the ring a remote moves.
 */
import type { Size } from "./shell/size.ts";

/** The stage the screens are laid out on, and the edge a TV may cut off (overscan). */
export const TV_STAGE = { width: 960, height: 540 } as const;
export const TV_SAFE = { x: 48, y: 27 } as const;
/** The stage's width inside the safe edges. */
export const TV_WIDE = TV_STAGE.width - 2 * TV_SAFE.x;

/** The pixels in a point for a window this size. */
export const tvUnit = (window: Size): number => Math.max(1, Math.min(window.width / TV_STAGE.width, window.height / TV_STAGE.height));

/** Type, in points: nothing under 13 (26 px on a 1080p TV), and what is read at 15 or more, as Dashi's TV screens have it. */
export const TV_TYPE = { hint: 13, label: 15, body: 16, key: 18, field: 20, heading: 14, title: 30 } as const;
export const TV_SPACE = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 } as const;
/** The ring: its line, and the gap between it and what it is round. */
export const TV_RING = { line: 2.5, gap: 2 } as const;
/** What a ringed thing takes on each side for its ring, so nothing moves when the ring arrives. */
export const TV_RING_ROOM = TV_RING.line + TV_RING.gap;

/** Start: the greeting, the search pill, the favorites' round plates and the open tabs' cards. */
export const TV_START_SIZE = {
  mascot: 46,
  search: 46,
  searchIcon: 20,
  plate: 56,
  plateMark: 30,
  plateName: 150,
  tab: 60,
  tabMark: 24,
  /** The gap between a row's tiles, the ring's room aside. */
  gap: 6,
} as const;

/** Typing: the field, the suggestions over the keys, the keys. */
export const TV_KEY_SIZE = { field: 48, suggestion: 38, suggestionMark: 18, key: 38, column: 60, gap: 3, caret: 2 } as const;

/** The menu over a page: round buttons in a bar at the bottom. */
export const TV_MENU_SIZE = { button: 50, icon: 22, cell: 84, bar: 20, mark: 18 } as const;

/** The tabs: cards, four across. */
export const TV_TAB_SIZE = { card: 84, gap: 6, rows: 4 } as const;

/** On a page: the strip at the top edge a pointer reaches for the menu, and its pill. */
export const TV_PILL_SIZE = { edge: 6, height: 38, icon: 18, top: 8, lingerMs: 900 } as const;
