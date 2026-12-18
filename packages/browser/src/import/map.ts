/**
 * The nearest Toasti icon and colour for another browser's Space: Arc's
 * symbols and emoji, Zen's icons and emoji, and, with none, the Space's
 * name, matched by words to an icon; the colour by hue to the palette's.
 */
import { SPACE_PALETTE } from "../palette.ts";
import type { Rgb } from "./types.ts";

/** Words (and emoji) that point at an icon, in Phosphor's names (decision 2, `tasks/hifi`). */
const ICON_WORDS: [string, string[]][] = [
  ["house", ["house", "home", "🏠", "🏡", "🛋"]],
  ["briefcase", ["briefcase", "work", "job", "office", "bag", "business", "💼", "👔", "🏢"]],
  ["books", ["book", "books", "read", "reading", "study", "library", "learn", "📚", "📖", "📕", "📗", "📘", "📙"]],
  ["code", ["code", "dev", "develop", "terminal", "programming", "hammer", "wrench", "💻", "🖥", "⌨", "🛠", "🔧"]],
  ["airplane-tilt", ["airplane", "plane", "travel", "trip", "trips", "flight", "vacation", "holiday", "✈", "🛫", "🧳", "🌍", "🌎", "🌏"]],
  ["star", ["star", "favorite", "favourite", "sparkle", "⭐", "🌟", "✨"]],
  ["shopping-cart", ["cart", "shop", "shopping", "store", "buy", "🛒", "🛍"]],
  ["leaf", ["leaf", "plant", "garden", "nature", "tree", "🌱", "🌿", "🍃", "🌳", "🪴"]],
];

function words(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/chrome:\/\/.*\//, "")
    .replace(/\.svg$/, "")
    .split(/[^\p{L}\p{N}\p{Extended_Pictographic}]+/u)
    .filter(Boolean);
}

/** A Phosphor icon name for an icon (a symbol's name, an emoji, Zen's icon path) or, failing that, the Space's name; null for none. */
export function iconFor(icon: string | null, name: string): string | null {
  for (const text of [icon, name]) {
    if (!text) continue;
    const said = words(text);
    const emoji = [...text].filter((ch) => /\p{Extended_Pictographic}/u.test(ch));
    for (const [phosphor, keys] of ICON_WORDS) {
      if (said.some((w) => keys.includes(w)) || emoji.some((e) => keys.some((k) => k.startsWith(e)))) return phosphor;
    }
  }
  return null;
}

function hsl({ r, g, b }: Rgb): { h: number; s: number; l: number } {
  const [rr, gg, bb] = [r / 255, g / 255, b / 255];
  const max = Math.max(rr, gg, bb);
  const min = Math.min(rr, gg, bb);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === rr ? ((gg - bb) / d + 6) % 6 : max === gg ? (bb - rr) / d + 2 : (rr - gg) / d + 4;
  return { h: h * 60, s, l };
}

export function hexRgb(hex: string): Rgb {
  const n = Number.parseInt(hex.slice(1, 7), 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

/** The palette colour nearest by hue; a colour with little colour in it takes the greyest. Null keeps the sheet's own pick. */
/** The nine colours as the importer matches them: by their Light ink. */
const PALETTE_HEX = SPACE_PALETTE.map((entry) => ({ id: entry.id, hex: entry.light }));

export function colorFor(color: Rgb | null, palette: readonly { id: string; hex: string }[] = PALETTE_HEX): string | null {
  if (!color || palette.length === 0) return null;
  const want = hsl(color);
  const scored = palette.map((p) => ({ id: p.id, ...hsl(hexRgb(p.hex)) }));
  const greyest = scored.reduce((a, b) => (b.s < a.s ? b : a));
  const vivid = scored.filter((p) => p.s >= 0.15);
  if (want.s < 0.15 || vivid.length === 0) return greyest.id;
  const hueGap = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
  return vivid.reduce((a, b) => (hueGap(b.h, want.h) < hueGap(a.h, want.h) ? b : a)).id;
}
