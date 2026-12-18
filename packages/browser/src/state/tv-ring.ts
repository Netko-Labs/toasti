/**
 * The ring on a TV screen of Toasti's own (`state/tv.ts`): where a direction takes it. A screen is
 * rows of cells, each as wide as its span says (a key grid's Space is four keys wide, Start's
 * search row is the whole row); the ring stops at the edges, as on Dashi's own TV screens. Pure.
 */

export type Direction = "up" | "down" | "left" | "right";

/** Where the ring is: a row, and a cell in it. */
export interface RingAt {
  row: number;
  column: number;
}

/** A screen's rows: each cell's width, in the same unit for every row. */
export type RingRows = readonly (readonly number[])[];

/** `count` cells of one unit each. */
export const plainRow = (count: number): number[] => Array.from({ length: count }, () => 1);

const clamp = (value: number, most: number): number => Math.max(0, Math.min(value, most));

/** The ring where there is a cell: the nearest row with one, and a cell in it. */
export function ringIn(rows: RingRows, at: RingAt): RingAt {
  if (rows.length === 0) return { row: 0, column: 0 };
  const row = clamp(at.row, rows.length - 1);
  return { row, column: clamp(at.column, Math.max(0, (rows[row]?.length ?? 1) - 1)) };
}

/** Where cell `column` of `row` starts, from the row's left edge. */
function startOf(row: readonly number[], column: number): number {
  return row.slice(0, column).reduce((sum, span) => sum + span, 0);
}

/** The cell of `row` over `x`: the one that holds it, or the row's last. */
function cellAt(row: readonly number[], x: number): number {
  let edge = 0;
  for (let column = 0; column < row.length; column += 1) {
    edge += row[column] ?? 1;
    if (x < edge) return column;
  }
  return Math.max(0, row.length - 1);
}

/**
 * One step of the ring. Sideways it goes to the next cell of its row; up or down, to the cell of
 * the next row that lies over where this one starts (from a wide cell, to the first under it).
 * Empty rows are passed over. At an edge it stays.
 */
export function ringMove(rows: RingRows, from: RingAt, direction: Direction): RingAt {
  const at = ringIn(rows, from);
  const here = rows[at.row] ?? [];
  if (direction === "left") return { ...at, column: Math.max(0, at.column - 1) };
  if (direction === "right") return { ...at, column: Math.min(Math.max(0, here.length - 1), at.column + 1) };
  const by = direction === "up" ? -1 : 1;
  let row = at.row + by;
  while (row >= 0 && row < rows.length && (rows[row]?.length ?? 0) === 0) row += by;
  const next = rows[row];
  if (!next || next.length === 0) return at;
  return { row, column: cellAt(next, startOf(here, at.column)) };
}

/** The first of `shown` rows to draw so the ring's row shows, moved the least from `first`. */
export function ringWindow(first: number, row: number, rows: number, shown: number): number {
  const kept = clamp(first, Math.max(0, rows - shown));
  if (row < kept) return row;
  return row >= kept + shown ? row - shown + 1 : kept;
}
