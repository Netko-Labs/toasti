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
  { id: "sky", name: "Sky", light: "#2566AD", dark: "#86B6EC" },
  { id: "peppermint", name: "Peppermint", light: "#16706E", dark: "#6FCFC9" },
  { id: "avocado", name: "Avocado", light: "#4A6E20", dark: "#A9CF7E" },
  { id: "basil", name: "Basil", light: "#2B6B43", dark: "#7FD39A" },
  { id: "marmalade", name: "Marmalade", light: "#A84B0C", dark: "#F4A26A" },
  { id: "jam", name: "Jam", light: "#B02F4E", dark: "#F08DA3" },
  { id: "fig", name: "Fig", light: "#86407F", dark: "#D29BCB" },
  { id: "crust", name: "Crust", light: "#7A4F2A", dark: "#D8B08A" },
  { id: "pepper", name: "Pepper", light: "#575B61", dark: "#B4B8BE" },
];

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
export function spaceInk(color: string, dark: boolean, ground = dark ? "#15191E" : "#F4F3F0"): string {
  const entry = PALETTE.find((candidate) => candidate.id === color);
  if (entry) return dark ? entry.dark : entry.light;
  const hex = HEX.test(color) ? color.toUpperCase() : dark ? "#B4B8BE" : "#575B61";
  const pure = dark ? "#FFFFFF" : "#000000";
  for (let step = 0; step <= 10; step++) {
    const tried = mix(pure, hex, step / 10);
    if (contrast(tried, ground) >= 3) return tried;
  }
  return pure;
}
