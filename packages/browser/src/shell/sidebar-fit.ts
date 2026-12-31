/**
 * What fits in the sidebar's rows (the design picks of 2026-12-11): the
 * address's host before its path (`address-host`), the pinned extensions,
 * the Favorites (`favorites-overflow`) and the Spaces in the
 * footer (`spaces-row`). Metal measures no text for the shell, so words are sized
 * by an average advance per letter, a little generous: the `Text` still
 * cuts what doesn't fit, so an estimate off by a letter costs a letter.
 */
import { HEIGHT, SPACE } from "../theme.ts";

/** The average advance of a letter of 13 px row text (Inter), px. */
export const ROW_ADVANCE = 7.2;

/**
 * A run of text's width at `size` px, a little generous: letters by their
 * class (narrow, wide, capitals, the rest), 10% over. Measured in the VM,
 * "Home" in 12 px semibold takes about 36 px; this says 36.
 */
export function textWidth(text: string, size: number): number {
  let em = 0;
  for (const letter of text) {
    if (/[ilIjtf.,:;'!|() ]/.test(letter)) em += 0.32;
    else if (/[mwMW@]/.test(letter)) em += 0.88;
    else if (/[A-Z0-9]/.test(letter)) em += 0.7;
    else em += 0.58;
  }
  return Math.ceil(em * size * 1.1);
}

/**
 * The host to show in `width` px: whole if it fits, else cut in its middle,
 * keeping its domain ending (the last two labels) and its port whole, so
 * `kitchen-notes.long-archive.org` reads `kitchen-…-archive.org`, never `kitchen-notes.lo…`.
 */
export function fitHost(host: string, width: number, advance = ROW_ADVANCE): string {
  const most = Math.max(4, Math.floor(width / advance));
  if (host.length <= most) return host;
  const colon = host.lastIndexOf(":");
  const port = colon > host.lastIndexOf("]") && colon > 0 ? host.slice(colon) : "";
  const name = port ? host.slice(0, -port.length) : host;
  const ending = name.split(".").slice(-2).join(".") + port;
  // At least three letters of its start; the rest of the room to the end, the ending whole where it fits.
  const keep = most - 1;
  const end = Math.min(keep - 3, Math.max(ending.length, Math.ceil(keep / 2)));
  const start = keep - end;
  return `${host.slice(0, start)}…${host.slice(host.length - end)}`;
}

/** The Favorites: rows of four slots, two rows at most (docs/decisions.md, 2026-12-30). */
export const SHELF_COLUMNS = 4;
export const SHELF_ROWS = 2;

/** Favorites in rows of four. */
export function favoriteRows<T>(pins: readonly T[]): T[][] {
  return Array.from({ length: Math.ceil(pins.length / SHELF_COLUMNS) }, (_, row) => pins.slice(row * SHELF_COLUMNS, (row + 1) * SHELF_COLUMNS));
}

/**
 * How the Favorites sit under the address: two rows at most. Past what they
 * hold, the last slot is a `+N` that opens the rest under them. The active
 * Favorite is always one of those shown.
 */
export function favoriteShelf<T extends { id: string }>(pins: readonly T[], active?: string): { rows: T[][]; overflow: T[] } {
  const slots = SHELF_COLUMNS * SHELF_ROWS;
  if (pins.length <= slots) return { rows: favoriteRows(pins), overflow: [] };
  const first = pins.slice(0, slots - 1);
  const current = pins.find((pin) => pin.id === active);
  const shown = !current || first.includes(current) ? first : [...first.slice(0, -1), current];
  return { rows: favoriteRows(shown), overflow: pins.filter((pin) => !shown.includes(pin)) };
}

/** The gap between two Favorites, px. */
export const TILE_GAP = 6;

/** The width of slot `at` in a row `width` px wide, in whole pixels: four fill it exactly. */
export function tileWidth(width: number, at: number): number {
  const edge = (slot: number): number => Math.round(((width + TILE_GAP) * slot) / SHELF_COLUMNS);
  return edge(at + 1) - edge(at) - TILE_GAP;
}

/** An extension's button in the row under the address, and the gap between two, px. */
export const EXTENSION = { width: 30, height: 28, gap: 2 } as const;

export interface ExtensionFit {
  /** The buttons a line holds. */
  line: number;
  /** Those on the first line; past what it holds, a `+N` follows them and opens the rest under it. */
  shown: number;
}

export function extensionFit(count: number, width: number): ExtensionFit {
  const line = Math.max(2, Math.floor((width + EXTENSION.gap) / (EXTENSION.width + EXTENSION.gap)));
  return { line, shown: count <= line ? count : line - 1 };
}

/** How far off the row a dragged button still has a place in it, px. */
const ROW_SLOP = 24;

/** The place among `count` buttons drawn that a point in the row (its own pixels) is on, or null off the row. */
export function extensionSlot(x: number, y: number, count: number, { line, shown }: ExtensionFit): number | null {
  const across = EXTENSION.width + EXTENSION.gap;
  const down = EXTENSION.height + EXTENSION.gap;
  const lines = 1 + Math.max(0, Math.ceil((count - shown) / line));
  if (x < -ROW_SLOP || x > line * across + ROW_SLOP || y < -ROW_SLOP || y > lines * down + ROW_SLOP) return null;
  const at = Math.min(lines - 1, Math.max(0, Math.floor(y / down)));
  const column = Math.max(0, Math.floor(x / across));
  const slot = at === 0 ? Math.min(column, shown - 1) : shown + (at - 1) * line + Math.min(column, line - 1);
  return Math.min(slot, count - 1);
}

/** Each Space has a 28 px target. The selected one also opens its menu. */
export const TRACK_ICON = 28;
export const TRACK_INSET = 3;
export const TRACK_MORE = 30;
export const TRACK_MENU = 44;

/**
 * Keep the selected Space and its menu visible. Give the name any spare
 * room after the other icons, the agents and the + or overflow control.
 * A selected agent already has one icon's width in `reserved`.
 */
export function trackFit<T extends { id: string }>(
  spaces: readonly T[],
  current: string,
  width: number,
  reserved = 0,
): { shown: T[]; hidden: number; currentWidth: number } {
  const room = width - 2 * TRACK_INSET - reserved;
  const available = room - (TRACK_MENU - TRACK_ICON);
  const allFit = (spaces.length + 1) * TRACK_ICON <= available;
  const selected = spaces.find((space) => space.id === current);
  // With a selected agent, the other Spaces can all live under +N.
  const capacity = allFit ? spaces.length : Math.max(selected ? 1 : 0, Math.floor((available - TRACK_MORE) / TRACK_ICON));
  const shown = spaces.slice(0, capacity);
  if (selected && !shown.includes(selected)) shown[shown.length - 1] = selected;
  const hidden = spaces.length - shown.length;
  const remaining = room - (shown.length - 1) * TRACK_ICON - (hidden ? TRACK_MORE : TRACK_ICON);
  const currentWidth = remaining >= 76 ? Math.min(remaining, 130) : TRACK_MENU;
  return { shown, hidden, currentWidth };
}
