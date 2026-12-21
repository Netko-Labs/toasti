/**
 * Toasti's colours,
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

/** The sidebar covers a much larger area than a glyph. Give it its own tint,
 * independent of the shade that must carry white text on a button. */
interface AccentColor extends PaletteColor {
  /** Daytime switches and fills can use a brighter shade with a contrasting label. */
  control: string;
  tint: { light: string; dark: string };
}

export const PALETTE: readonly AccentColor[] = [
  { id: "sky", name: "Sky", light: "#005DEE", dark: "#51A6FF", control: "#006DFF", tint: { light: "#0055F0", dark: "#0052EE" } },
  { id: "peppermint", name: "Peppermint", light: "#007977", dark: "#00D9CA", control: "#008E8A", tint: { light: "#00D2C5", dark: "#007576" } },
  { id: "basil", name: "Basil", light: "#007D37", dark: "#24E573", control: "#009542", tint: { light: "#00D965", dark: "#007A32" } },
  { id: "avocado", name: "Avocado", light: "#527700", dark: "#ABE635", control: "#679000", tint: { light: "#A1DE00", dark: "#547300" } },
  { id: "tangerine", name: "Tangerine", light: "#B84900", dark: "#FFAD37", control: "#DC5800", tint: { light: "#FF8510", dark: "#C84300" } },
  { id: "marmalade", name: "Marmalade", light: "#CE3000", dark: "#FF7356", control: "#E12C00", tint: { light: "#D92A00", dark: "#C92300" } },
  { id: "jam", name: "Jam", light: "#CE0058", dark: "#FF68A6", control: "#E90062", tint: { light: "#DC0068", dark: "#CF005D" } },
  { id: "fig", name: "Fig", light: "#9700E5", dark: "#D376FF", control: "#AB10F0", tint: { light: "#AC14F9", dark: "#A100F1" } },
  { id: "crust", name: "Slate", light: "#3842D1", dark: "#9C9FFF", control: "#534EFF", tint: { light: "#4441EC", dark: "#4540E5" } },
  { id: "pepper", name: "Pepper", light: "#303030", dark: "#F1F1F1", control: "#303030", tint: { light: "#373737", dark: "#515151" } },
];

/** Matching columns in all three rows of the Space editor. A saved "crust"
 * is Tangerine on an icon and Slate on a surface, so keep the ids separate. */
export const SPACE_PALETTE: readonly PaletteColor[] = [
  { id: "sky", name: "Sky", light: "#0077FF", dark: "#20B8FF" },
  { id: "peppermint", name: "Peppermint", light: "#008F93", dark: "#00F0D2" },
  { id: "basil", name: "Basil", light: "#00963D", dark: "#23F579" },
  { id: "avocado", name: "Avocado", light: "#638F00", dark: "#B4F913" },
  { id: "crust", name: "Tangerine", light: "#D16000", dark: "#FF9B0A" },
  { id: "marmalade", name: "Marmalade", light: "#F43C00", dark: "#FF5639" },
  { id: "jam", name: "Jam", light: "#EC0066", dark: "#FF3989" },
  { id: "fig", name: "Fig", light: "#AD00E7", dark: "#D650FF" },
  { id: "slate", name: "Slate", light: "#4D5FFF", dark: "#8896FF" },
  { id: "pepper", name: "Pepper", light: "#57647D", dark: "#B7CAEA" },
];

/** Retrieve a built-in colour by its stable id. */
export function swatch(id: string): AccentColor;
export function swatch(id: string, palette: readonly PaletteColor[]): PaletteColor;
export function swatch(id: string, palette: readonly PaletteColor[] = PALETTE): PaletteColor {
  const entry = palette.find((color) => color.id === id);
  if (!entry) throw new Error(`Missing Toasti colour ${id}`);
  return entry;
}

/** The agents' colour: their icons and pills, never a Space's. */
export const BLUEBERRY: PaletteColor = { id: "blueberry", name: "Blueberry", light: "#6128F3", dark: "#AB90FF" };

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
