/**
 * Where a popup goes: one pure function for every one of them (a page's menu, a `<select>`'s list,
 * the pickers, the tab, sidebar, address, Library and folder menus, and later a submenu beside its
 * row). A popup opens on its preferred side of its anchor (under a point or a field, or beside a
 * row), flips to the other side when only that fits, and otherwise takes the roomier side and
 * scrolls; across, it flips to the anchor's other edge, then slides inside the window, and is never
 * wider than the window. Recomputed whenever the window or the content changes size.
 */

/** A box in window pixels. A point is a box of no size. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Size {
  width: number;
  height: number;
}

/** Where a popup is drawn: its box, and whether its content is taller than it (it scrolls). */
export interface Placement {
  left: number;
  top: number;
  width: number;
  height: number;
  scrolls: boolean;
  /** It opened above its anchor (or before it, beside a row). */
  flipped: boolean;
}

/** The room a popup keeps from the window's edges. */
export const EDGE = 8;

export interface PlaceOptions {
  /** Under the anchor (a point, a field), or beside it (a submenu by its row). */
  side?: "below" | "beside";
  /** Between the anchor and the popup. */
  gap?: number;
  /** Kept from the window's edges. */
  edge?: number;
  /** The least height worth showing before it scrolls (about three rows). */
  least?: number;
}

/**
 * Places `content` (its natural size) at `anchor` in a window of `bounds`. Pure: the same anchor,
 * content and window always place the same way.
 */
export function placePopup(anchor: Box, content: Size, bounds: Size, options: PlaceOptions = {}): Placement {
  const { side = "below", gap = 0, edge = EDGE, least = 96 } = options;
  const roomX = Math.max(0, bounds.width - 2 * edge);
  const roomY = Math.max(0, bounds.height - 2 * edge);
  const width = Math.min(content.width, roomX);
  if (side === "below") {
    const main = along(anchor.y, anchor.height, content.height, bounds.height, gap, edge, least);
    // A point's menu flips to the left of the pointer; a field's list lines up with the field's right edge.
    const after = anchor.x;
    const before = anchor.width > 0 ? anchor.x + anchor.width - width : anchor.x - width;
    const left = across(after, before, width, bounds.width, edge);
    return { left, top: main.start, width, height: main.length, scrolls: main.length < content.height, flipped: main.flipped };
  }
  const main = along(anchor.x, anchor.width, width, bounds.width, gap, edge, 0);
  const height = Math.min(content.height, roomY);
  const top = slide(anchor.y, height, bounds.height, edge);
  return { left: main.start, top, width: main.length, height, scrolls: height < content.height, flipped: main.flipped };
}

/** Along the side it opens on: after the anchor, before it when only that fits, else the roomier side, cut to fit. */
function along(
  start: number,
  size: number,
  length: number,
  room: number,
  gap: number,
  edge: number,
  least: number,
): { start: number; length: number; flipped: boolean } {
  const after = room - edge - (start + size + gap);
  const before = start - gap - edge;
  // Slid inside even when it fits: an anchor can be outside the window (it shrank under an open menu).
  if (length <= after) return { start: slide(start + size + gap, length, room, edge), length, flipped: false };
  if (length <= before) return { start: slide(start - gap - length, length, room, edge), length, flipped: true };
  const flipped = before > after;
  // Too little room on either side: as much as the window has, slid inside it.
  const space = Math.max(flipped ? before : after, Math.min(least, length));
  const cut = Math.min(length, space, Math.max(0, room - 2 * edge));
  const at = flipped ? start - gap - cut : start + size + gap;
  return { start: slide(at, cut, room, edge), length: cut, flipped };
}

/** Across: at its preferred edge, at the other when that overflows, then slid inside the window. */
function across(after: number, before: number, width: number, room: number, edge: number): number {
  const fits = (left: number) => left >= edge && left + width <= room - edge;
  if (fits(after)) return after;
  if (fits(before)) return before;
  return slide(after, width, room, edge);
}

/** Moved just enough to stay inside the window (its start wins when it is bigger than the window). */
function slide(start: number, length: number, room: number, edge: number): number {
  return Math.max(edge, Math.min(start, room - edge - length));
}

/** A point, as an anchor. */
export const point = (x: number, y: number): Box => ({ x, y, width: 0, height: 0 });
