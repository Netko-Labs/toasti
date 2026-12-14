/**
 * What fits in the sidebar's rows (the design picks of 2026-12-11): the
 * address's host before its path (`address-host`), the Favorites on their
 * shelf (`favorites-overflow`, `hit-targets`) and the Spaces as fixed tiles
 * (`spaces-row`). Metal measures no text for the shell, so words are sized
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

/** The Favorites shelf: rows of four slots, two rows at most (docs/decisions.md, 2026-12-14). */
export const SHELF_COLUMNS = 4;
export const SHELF_ROWS = 2;

/**
 * How the Favorites sit on their shelf: rows of four slots, two rows at
 * most. A playing Favorite takes two slots (its site and its speaker, two
 * targets: `hit-targets`); past what the shelf holds, the last slot is a
 * `+N` that opens the rest under it. The active Favorite stays on the shelf.
 */
export function favoriteShelf<T extends { id: string }>(
  pins: readonly T[],
  playing: ReadonlySet<string>,
  active?: string,
): { rows: T[][]; overflow: T[] } {
  const units = (pin: T): number => (playing.has(pin.id) ? 2 : 1);
  const slots = SHELF_COLUMNS * SHELF_ROWS;
  const lay = (list: readonly T[], room: number): { rows: T[][]; placed: T[] } => {
    const rows: T[][] = [];
    const placed: T[] = [];
    let row: T[] = [];
    let used = 0;
    for (const pin of list) {
      const need = units(pin);
      if (used + need > SHELF_COLUMNS) {
        rows.push(row);
        row = [];
        used = 0;
      }
      if (rows.length * SHELF_COLUMNS + used + need > room) continue;
      row.push(pin);
      placed.push(pin);
      used += need;
    }
    if (row.length > 0) rows.push(row);
    return { rows, placed };
  };
  const all = lay(pins, slots);
  if (all.placed.length === pins.length) return { rows: all.rows, overflow: [] };
  // One slot for `+N`; the active one first, so it stays.
  const current = pins.find((pin) => pin.id === active);
  const order = current ? [current, ...pins.filter((pin) => pin !== current)] : [...pins];
  const fit = lay(order, slots - 1);
  const kept = new Set(fit.placed.map((pin) => pin.id));
  const shown = pins.filter((pin) => kept.has(pin.id));
  const rows = lay(shown, slots - 1).rows;
  return { rows, overflow: pins.filter((pin) => !kept.has(pin.id)) };
}

/** A Space that isn't the current one: a fixed tile, its name on hover or focus. */
export const SPACE_TILE = HEIGHT.small;
/** The current Space's name is cut past this. */
export const SPACE_LABEL_MAX = 80;

/** The current Space's pill: its dot, its name (at most 80 px), its speaker. */
export function currentPillWidth(name: string, playing: boolean): number {
  const label = Math.min(SPACE_LABEL_MAX, textWidth(name, 12));
  return SPACE.sm + 8 + SPACE.xs + label + (playing ? SPACE.xs + 14 : 0) + SPACE.sm;
}

/**
 * Which of your Spaces the row shows in `width` px (after the agents'
 * part, `reserved`): the current one always, the others in order as fixed
 * tiles, and how many go behind a `+N` that opens the Spaces sheet.
 */
export function spacesFit<T extends { id: string }>(
  spaces: readonly T[],
  current: string,
  currentWidth: number,
  width: number,
  reserved = 0,
): { shown: T[]; hidden: number } {
  // Each tile after the first thing in the row comes with the gap before it; `reserved` has its own.
  const step = SPACE_TILE + SPACE.xs;
  const others = spaces.filter((space) => space.id !== current);
  const room = width - reserved - (spaces.length > others.length ? currentWidth : -SPACE.xs);
  let fit = Math.max(0, Math.floor(room / step));
  if (fit < others.length) fit = Math.max(0, Math.floor((room - step) / step));
  const kept = new Set(others.slice(0, fit).map((space) => space.id));
  return {
    shown: spaces.filter((space) => space.id === current || kept.has(space.id)),
    hidden: others.length - kept.size,
  };
}
