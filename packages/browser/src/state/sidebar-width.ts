/**
 * How wide the sidebar is. Until the person drags its edge it is automatic:
 * 250 px, less on a narrow Mac window. A picked width is kept as picked and
 * only drawn narrower while the window has no room for it and a page.
 */
export const SIDEBAR_WIDTH = 250;
/** The first row still fits the Mac's window buttons and the page's. */
export const MIN_SIDEBAR_WIDTH = 196;
export const MAX_SIDEBAR_WIDTH = 420;
/** What a wider sidebar always leaves the page. */
const PAGE_ROOM = 420;
/** Dragged this far in from the window's edge, or less, the sidebar hides. */
const HIDE_AT = 110;

/** Settings' widths besides Automatic. */
export const NARROW_SIDEBAR = 210;
export const WIDE_SIDEBAR = 320;

/** The widest the sidebar goes in this window. */
export function widestSidebar(windowWidth: number): number {
  if (windowWidth <= 0) return MAX_SIDEBAR_WIDTH;
  return Math.max(MIN_SIDEBAR_WIDTH, Math.min(MAX_SIDEBAR_WIDTH, windowWidth - PAGE_ROOM));
}

/** A pinned Mac sidebar yields room to the page on narrow windows. */
export function pinnedSidebarWidth(windowWidth: number, mac: boolean, picked: number | null = null): number {
  if (picked !== null) return Math.min(widestSidebar(windowWidth), clampSidebarWidth(picked));
  if (!mac || windowWidth <= 0) return SIDEBAR_WIDTH;
  return Math.min(SIDEBAR_WIDTH, Math.max(MIN_SIDEBAR_WIDTH, Math.round(windowWidth * 0.23)));
}

/** A floating sidebar covers the page, so it keeps its full width. */
export const floatingSidebarWidth = (picked: number | null): number => (picked === null ? SIDEBAR_WIDTH : clampSidebarWidth(picked));

export const clampSidebarWidth = (width: number): number =>
  Math.round(Math.min(MAX_SIDEBAR_WIDTH, Math.max(MIN_SIDEBAR_WIDTH, width)));

/** Where a drag of the sidebar's edge leaves it: hidden, or this wide. */
export function draggedSidebar(width: number, windowWidth: number): "hide" | number {
  return width <= HIDE_AT ? "hide" : Math.min(widestSidebar(windowWidth), clampSidebarWidth(width));
}

/** A width kept in the settings file, or null (automatic) for anything else. */
export const parseSidebarWidth = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? clampSidebarWidth(value) : null;
