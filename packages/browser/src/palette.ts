/**
 * Toasti's own nine colours (`tasks/hifi`'s `COLORS`, the colours page),
 * each with its Light and its Dark twin; Spaces wear `SPACE_PALETTE`'s.
 * A Space's colour shows only on its own icon (docs/decisions.md, "Colour only where it
 * counts"). Blueberry is the agents' and never a Space's.
 *
 * Saved Spaces from before (Dashi's names) load as the nearest of these
 * (`spaceColor`); a custom `#RRGGBB` is still read.
 */
import { contrast, luminance, mix } from "./colour.ts";

export interface PaletteColor {
  id: string;
  name: string;
  /** Daytime shade. App accents support white text, Space shades are for glyphs. */
  light: string;
  /** Nighttime shade for dark surfaces. */
  dark: string;
}

export const PALETTE: readonly PaletteColor[] = [
  { id: "sky", name: "Sky", light: "#2D5F9C", dark: "#8DB5E3" },
  { id: "peppermint", name: "Peppermint", light: "#16716A", dark: "#79CDC0" },
  { id: "avocado", name: "Avocado", light: "#546C1F", dark: "#B4C97C" },
  { id: "basil", name: "Basil", light: "#2E6B47", dark: "#8ACC9E" },
  { id: "marmalade", name: "Marmalade", light: "#C03418", dark: "#FF9277" },
  { id: "jam", name: "Jam", light: "#A8304D", dark: "#EE93A7" },
  { id: "fig", name: "Fig", light: "#7E3F72", dark: "#D2A1C9" },
  { id: "crust", name: "Slate", light: "#485572", dark: "#B2C4E9" },
  { id: "pepper", name: "Pepper", light: "#454545", dark: "#EEEEEE" },
];

/** Space icons have a separate palette so the app accent never dictates their colours.
 * Follow the hue wheel from blue to plum, with neutral Pepper at the end. */
export const SPACE_PALETTE: readonly PaletteColor[] = [
  { id: "sky", name: "Sky", light: "#007AF2", dark: "#37ABFF" },
  { id: "peppermint", name: "Peppermint", light: "#008F8B", dark: "#13E3CF" },
  { id: "basil", name: "Basil", light: "#00953B", dark: "#40E875" },
  { id: "avocado", name: "Avocado", light: "#6B8B00", dark: "#B4EC36" },
  { id: "crust", name: "Crust", light: "#CA6500", dark: "#FFAD50" },
  { id: "marmalade", name: "Marmalade", light: "#EF4013", dark: "#FF6846" },
  { id: "jam", name: "Jam", light: "#E41670", dark: "#FF599A" },
  { id: "fig", name: "Fig", light: "#A42EE8", dark: "#D072FF" },
  { id: "pepper", name: "Pepper", light: "#68738A", dark: "#C1CDE4" },
];

/** Retrieve a built-in colour by its stable id. */
export function swatch(id: string, palette: readonly PaletteColor[] = PALETTE): PaletteColor {
  const entry = palette.find((color) => color.id === id);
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
  if (SPACE_PALETTE.some((entry) => entry.id === color)) return color;
  if (Object.hasOwn(RENAMED, color)) return RENAMED[color] as string;
  return HEX.test(color) ? color.toUpperCase() : null;
}

/** Whether `color` names a palette colour or is a custom `#RRGGBB`. */
export function isSpaceColor(color: unknown): color is string {
  return typeof color === "string" && (SPACE_PALETTE.some((entry) => entry.id === color) || HEX.test(color));
}

/** The colour's name: the palette's, or its hex. */
export function colorName(color: string): string {
  return SPACE_PALETTE.find((entry) => entry.id === color)?.name ?? color.toUpperCase();
}

/**
 * Keep the glyph on the same side of the glass as the text. A black glyph
 * might pass against a dark pane over white, then vanish over black.
 * For opaque surfaces, preserve any custom colour that already reads.
 */
export function legible(hex: string, ground: string, lightInk?: boolean, minimum = 3): string {
  const white = lightInk ?? (contrast("#FFFFFF", ground) > contrast("#000000", ground));
  const pole = white ? "#FFFFFF" : "#000000";
  const level = luminance(ground);
  for (let step = 0; step < 10; step++) {
    const candidate = step === 0 ? hex : mix(pole, hex, step / 10);
    if (lightInk !== undefined && (luminance(candidate) > level) !== white) continue;
    if (contrast(candidate, ground) >= minimum) return candidate;
  }
  return pole;
}

/** A valid accent id or a complete custom colour. */
export function accentColor(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  return HEX.test(value) ? value.toUpperCase() : PALETTE.find((entry) => entry.id === value)?.id;
}

/** The icon colour on a solid ground or the least favourable edge of a glass tint. */
export function spaceInk(color: string, dark: boolean, ground = dark ? "#151515" : "#F3F3F3", glass = false): string {
  const entry = SPACE_PALETTE.find((candidate) => candidate.id === color);
  const mode = dark ? "dark" : "light";
  const hex = entry?.[mode] ?? (HEX.test(color) ? color.toUpperCase() : swatch("pepper", SPACE_PALETTE)[mode]);
  return legible(hex, ground, glass ? dark : undefined);
}
