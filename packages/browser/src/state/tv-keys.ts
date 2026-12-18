/**
 * The keys an address or a search is typed with on a TV (`shell/tv/TvTyping.tsx`): digits, the
 * alphabet in order (as Dashi's TV screens have it), what an address needs, and a last row of wide
 * keys. No Shift: an address and a search read the same in either case. Pure.
 */

export type TvKeyCap =
  | { id: string; kind: "text"; label: string; text: string; span: number }
  | { id: string; kind: "space" | "delete" | "go"; label: string; span: number };

const text = (characters: string): TvKeyCap[] =>
  [...characters].map((character) => ({ id: character, kind: "text", label: character, text: character, span: 1 }));

/** How many keys a row is wide. */
export const TV_KEY_COLUMNS = 10;

export const TV_KEY_ROWS: readonly (readonly TvKeyCap[])[] = [
  text("1234567890"),
  text("abcdefghij"),
  text("klmnopqrst"),
  [...text("uvwxyz"), ...text("./-:")],
  [
    { id: "dotcom", kind: "text", label: ".com", text: ".com", span: 2 },
    { id: "space", kind: "space", label: "Space", span: 4 },
    { id: "delete", kind: "delete", label: "Delete", span: 2 },
    { id: "go", kind: "go", label: "Go", span: 2 },
  ],
];

/** Each row's cells' widths, for the ring (`tv-ring.ts`). */
export const TV_KEY_SPANS: readonly (readonly number[])[] = TV_KEY_ROWS.map((row) => row.map((key) => key.span));

/** What was typed after `key`; null for Go, which types nothing. */
export function tvTyped(query: string, key: TvKeyCap): string | null {
  if (key.kind === "text") return query + key.text;
  if (key.kind === "space") return query === "" || query.endsWith(" ") ? query : `${query} `;
  if (key.kind === "delete") return dropLast(query);
  return null;
}

/** `query` without its last character (a whole one: an emoji is not halved). */
export function dropLast(query: string): string {
  return [...query].slice(0, -1).join("");
}
