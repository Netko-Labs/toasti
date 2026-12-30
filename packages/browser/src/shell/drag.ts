/**
 * Where a dragged tab would land, from where the sidebar's rows and the
 * Spaces' pills were last painted (their `onLayout`, in window pixels, as
 * the pointer is).
 */
import type { DragState } from "../state/types.ts";

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Painted bounds in window coordinates. Only the visible part of the tab list accepts drops. */
export interface Geometry {
  spaces: Map<string, Box>;
  rows: Map<string, Box & { folder?: string }>;
  folders: Map<string, Box>;
  /** The extensions' buttons: a popup opens level with its own. */
  extensions: Map<string, Box>;
  viewport?: Box;
  /** The page area, where a dropped tab opens in split view. */
  page?: Box;
}

export function newGeometry(): Geometry {
  return { spaces: new Map(), rows: new Map(), folders: new Map(), extensions: new Map() };
}

/** How far the pointer moves before a press on a tab becomes a drag. */
export const DRAG_SLOP = 4;

/** How far outside the rows (sideways) a drop still lands among them. */
const SIDE_SLOP = 24;

const inside = (box: Box, x: number, y: number, slop = 0): boolean =>
  x >= box.x - slop && x <= box.x + box.width + slop && y >= box.y - slop && y <= box.y + box.height + slop;

/** The one of `boxes` a window point is on. */
export function boxAt(boxes: ReadonlyMap<string, Box>, x: number, y: number): string | null {
  for (const [id, box] of boxes) if (inside(box, x, y)) return id;
  return null;
}

/**
 * Onto another Space's pill, a folder header, or before a place in the
 * Space's list counted without the dragged tab (`{ index }`, as
 * `reorderTab` takes it), or onto the page to open it in split view
 * (`{ split: true }`, when `canSplit`), or nowhere (`null`). `order` is the
 * Space's tabs in order; rows not shown (in a closed folder) are skipped.
 */
export function dropTarget(
  geometry: Geometry,
  x: number,
  y: number,
  tab: string,
  order: readonly string[],
  current: string,
  canSplit = false,
): DragState["over"] {
  for (const [space, box] of geometry.spaces) {
    if (space !== current && inside(box, x, y, 4)) return { space };
  }
  const view = geometry.viewport;
  if (!view || (y >= view.y && y < view.y + view.height)) {
    // Headers take priority over the insertion zone around adjacent rows,
    // including when there are no visible tabs in the folder.
    for (const [folder, box] of geometry.folders) {
      if (inside(box, x, y)) return { folder };
    }
    const among = amongRows(geometry, x, y, tab, order);
    if (among !== null) return among;
  }
  return canSplit && geometry.page && inside(geometry.page, x, y) ? { split: true } : null;
}

function amongRows(geometry: Geometry, x: number, y: number, tab: string, order: readonly string[]): DragState["over"] {
  const rest = order.filter((id) => id !== tab);
  const shown = rest.flatMap((id) => {
    const box = geometry.rows.get(id);
    return box ? [{ id, box }] : [];
  });
  if (shown.length === 0) return null;
  const left = Math.min(...shown.map(({ box }) => box.x));
  const right = Math.max(...shown.map(({ box }) => box.x + box.width));
  const top = Math.min(...shown.map(({ box }) => box.y));
  const bottom = Math.max(...shown.map(({ box }) => box.y + box.height));
  if (x < left - SIDE_SLOP || x > right + SIDE_SLOP || y < top - 36 || y > bottom + 36) return null;
  const next = shown.findIndex(({ box }) => y < box.y + box.height / 2);
  const before = shown[next];
  const previous = next < 0 ? shown.at(-1) : shown[next - 1];
  // The lower half of the last child belongs to its folder. Inferring the
  // section from the next visible row would put the tab in the next group.
  const last = previous?.box;
  if (last?.folder && last.folder !== before?.box.folder && inside(last, x, y)) {
    return { folder: last.folder };
  }
  if (before) return { index: rest.indexOf(before.id) };
  return previous ? { index: rest.indexOf(previous.id) + 1 } : null;
}

/** Whether the pointer has gone far enough from where it went down to start a drag. */
export function pastSlop(from: { x: number; y: number }, x: number, y: number): boolean {
  return Math.hypot(x - from.x, y - from.y) > DRAG_SLOP;
}

/** A two-finger swipe across the sidebar, as it builds up: lines moved sideways, and when. */
export interface Swipe {
  dx: number;
  at: number;
  /** When it last switched Space: one swipe, one Space. */
  fired: number;
}

export const NO_SWIPE: Swipe = { dx: 0, at: 0, fired: 0 };

/** Lines sideways that make a swipe. */
const SWIPE_LINES = 4;
/** A pause this long (ms) starts a new swipe. */
const SWIPE_GAP = 250;
/** After switching, the rest of that swipe's motion is ignored (ms). */
const SWIPE_REST = 600;

/**
 * One wheel event over the sidebar: the swipe so far and, once it goes far
 * enough sideways, the Space to go to (`1` the next: fingers to the left,
 * as a page scrolls on). Mostly vertical motion is the list scrolling.
 */
export function swiped(swipe: Swipe, dx: number, dy: number, now: number): { swipe: Swipe; by: 1 | -1 | null } {
  if (Math.abs(dy) >= Math.abs(dx)) return { swipe: { ...swipe, dx: 0, at: now }, by: null };
  const sofar = now - swipe.at > SWIPE_GAP ? 0 : swipe.dx;
  const total = sofar + dx;
  if (now - swipe.fired < SWIPE_REST) return { swipe: { ...swipe, dx: 0, at: now }, by: null };
  if (Math.abs(total) < SWIPE_LINES) return { swipe: { ...swipe, dx: total, at: now }, by: null };
  return { swipe: { dx: 0, at: now, fired: now }, by: total < 0 ? 1 : -1 };
}
