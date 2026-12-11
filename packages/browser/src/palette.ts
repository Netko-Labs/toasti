/**
 * A Space's colours: Dashi's palettes as the Spaces sheet draws them (the
 * experience canvas's `Spaces` board; the owner's picks,
 * https://claude.ai/artifact/BwJNfbXbchrUGRr8pudnDj): the ingredients and
 * the tints, or a custom colour. Shiso is the agents' and never a Space's;
 * mizu stays a site's or a Space's tint, never the accent.
 *
 * Each colour has its fill (a letter tile's ground, white letters on it at
 * 4.5:1 or better) and a dot for the Spaces row, lighter in Dark so it keeps
 * 3:1 on graphite up to the brightest fill under it (`GLASS_FILL_CAP`, the
 * active Space's pill on glass).
 */
import { contrast, mix } from "./glass.ts";
import { GLASS_FILL_CAP } from "./theme.ts";

export interface PaletteColor {
  id: string;
  name: string;
  hex: string;
}

export const INGREDIENTS: readonly PaletteColor[] = [
  { id: "kombu", name: "Kombu", hex: "#2F7D5B" },
  { id: "ume", name: "Ume", hex: "#A8435A" },
  { id: "broth", name: "Broth", hex: "#8A5A0E" },
];

export const TINT_COLORS: readonly PaletteColor[] = [
  { id: "mizu", name: "Mizu", hex: "#3D7AB0" },
  { id: "wakame", name: "Wakame", hex: "#23707F" },
  { id: "matcha", name: "Matcha", hex: "#5C7322" },
  { id: "kabocha", name: "Kabocha", hex: "#A85A17" },
  { id: "miso", name: "Miso", hex: "#8E5E2C" },
  { id: "nori", name: "Nori", hex: "#4A6478" },
  { id: "shiitake", name: "Shiitake", hex: "#7E5E45" },
  { id: "goma", name: "Goma", hex: "#706C66" },
];

export const PALETTE: readonly PaletteColor[] = [...INGREDIENTS, ...TINT_COLORS];

/** The agents' colour: their tiles and pills, never a Space's. */
export const SHISO = "#6E56CF";

/** The canvas's own night twins; the rest are lightened toward white. */
const NIGHT: Record<string, string> = { kombu: "#7FCBA8", mizu: "#8CC4F2", kabocha: "#F2B36B" };

const HEX = /^#[0-9a-f]{6}$/i;

/** Whether `color` names a palette colour or is a custom `#RRGGBB`. */
export function isSpaceColor(color: unknown): color is string {
  return typeof color === "string" && (PALETTE.some((entry) => entry.id === color) || HEX.test(color));
}

/** The colour's name: the palette's, or its hex. */
export function colorName(color: string): string {
  return PALETTE.find((entry) => entry.id === color)?.name ?? color.toUpperCase();
}

/**
 * A letter tile's fill: the palette colour, or a custom one deepened
 * toward black until white letters keep 4.5:1 on it.
 */
export function tileColor(color: string): string {
  const hex = PALETTE.find((entry) => entry.id === color)?.hex ?? (HEX.test(color) ? color.toUpperCase() : "#706C66");
  for (let step = 0; step <= 10; step++) {
    const tried = mix("#000000", hex, step / 10);
    if (contrast("#FFFFFF", tried) >= 4.5) return tried;
  }
  return "#000000";
}

/**
 * The dot in the Spaces row: the fill by day, a lighter twin by night that
 * keeps 3:1 on every graphite fill it sits on, the brightest
 * (`GLASS_FILL_CAP`, the active pill on glass) included.
 */
export function dotColor(color: string, dark: boolean): string {
  const fill = tileColor(color);
  if (!dark) return fill;
  const night = NIGHT[color];
  if (night && contrast(night, GLASS_FILL_CAP) >= 3) return night;
  for (let step = 1; step <= 20; step++) {
    const tried = mix("#FFFFFF", night ?? fill, step / 20);
    if (contrast(tried, GLASS_FILL_CAP) >= 3) return tried;
  }
  return "#FFFFFF";
}
