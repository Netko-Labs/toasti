/**
 * A Space's colours: Toasti's own nine (`tasks/hifi`'s `COLORS`, the
 * colours page), each with its Light and its Dark twin. A Space's colour
 * shows only on its own icon (docs/decisions.md, "Colour only where it
 * counts"). Blueberry is the agents' and never a Space's.
 *
 * Saved Spaces from before (Dashi's names) load as the nearest of these
 * (`spaceColor`); a custom `#RRGGBB` is still read.
 */
import { contrast, mix } from "./colour.ts";

export interface PaletteColor {
  id: string;
  name: string;
  /** By day (white on it keeps 4.5:1). */
  light: string;
  /** After dark (keeps 4.5:1 on Collie night). */
  dark: string;
}

export const PALETTE: readonly PaletteColor[] = [
  { id: "sky", name: "Sky", light: "#2D5F9C", dark: "#8DB5E3" },
  { id: "peppermint", name: "Peppermint", light: "#16716A", dark: "#79CDC0" },
  { id: "avocado", name: "Avocado", light: "#546C1F", dark: "#B4C97C" },
  { id: "basil", name: "Basil", light: "#2E6B47", dark: "#8ACC9E" },
  { id: "marmalade", name: "Marmalade", light: "#AC4518", dark: "#F6A375" },
  { id: "jam", name: "Jam", light: "#A8304D", dark: "#EE93A7" },
  { id: "fig", name: "Fig", light: "#7E3F72", dark: "#D2A1C9" },
  { id: "crust", name: "Crust", light: "#7D5233", dark: "#D8B292" },
  { id: "pepper", name: "Pepper", light: "#5D5954", dark: "#BAB4AC" },
];

/** Retrieve a built-in colour by its stable id. */
export function swatch(id: string) {
  const entry = PALETTE.find((color) => color.id === id);
  if (!entry) throw new Error(`Missing Toasti colour ${id}`);
  return entry;
}

/** The agents' colour: their icons and pills, never a Space's. */
export const BLUEBERRY: PaletteColor = { id: "blueberry", name: "Blueberry", light: "#5149B8", dark: "#A9A3F2" };

/** The old (Dashi) colour names, read as Toasti's nearest. */
const RENAMED: Record<string, string> = {
  kombu: "basil",
  ume: "jam",
  broth: "crust",
  mizu: "sky",
  wakame: "peppermint",
  matcha: "avocado",
  kabocha: "marmalade",
  miso: "crust",
  nori: "pepper",
  shiitake: "crust",
  goma: "pepper",
  honey: "basil",
};

const HEX = /^#[0-9a-f]{6}$/i;

/** A saved colour as one of today's: a palette id, a renamed one's, or a custom `#RRGGBB`; null when none. */
export function spaceColor(color: unknown): string | null {
  if (typeof color !== "string") return null;
  if (PALETTE.some((entry) => entry.id === color)) return color;
  if (Object.hasOwn(RENAMED, color)) return RENAMED[color] as string;
  return HEX.test(color) ? color.toUpperCase() : null;
}

/** Whether `color` names a palette colour or is a custom `#RRGGBB`. */
export function isSpaceColor(color: unknown): color is string {
  return typeof color === "string" && (PALETTE.some((entry) => entry.id === color) || HEX.test(color));
}

/** The colour's name: the palette's, or its hex. */
export function colorName(color: string): string {
  return PALETTE.find((entry) => entry.id === color)?.name ?? color.toUpperCase();
}

/**
 * A Space's colour on a surface: its Light or Dark twin, or a custom one
 * moved toward black (by day) or white (after dark) until it keeps 3:1 on
 * `ground`, so its icon reads.
 */
export function spaceInk(color: string, dark: boolean, ground = dark ? "#1B1918" : "#F3EEE8"): string {
  const entry = PALETTE.find((candidate) => candidate.id === color);
  if (entry) return dark ? entry.dark : entry.light;
  const hex = HEX.test(color) ? color.toUpperCase() : swatch("pepper")[dark ? "dark" : "light"];
  const pure = dark ? "#FFFFFF" : "#000000";
  for (let step = 0; step <= 10; step++) {
    const tried = mix(pure, hex, step / 10);
    if (contrast(tried, ground) >= 3) return tried;
  }
  return pure;
}
