/**
 * What the person sets for the sidebar's glass (the "Sidebar colour" panel, `shell/GlassPanel.tsx`),
 * and how it is read back from the settings file. `glass.ts` says how it is drawn.
 */
import { PALETTE } from "./palette.ts";
import { themeOf } from "./themes.ts";

/**
 * The glass's colour as kept: `auto` (white by day, near-black after dark), one
 * of Toasti's colours by its id (`palette.ts`, its sidebar tint), a theme's
 * gradient by its id (`themes.ts`), or any `#RRGGBB` the person picked.
 */
export type GlassTint = string;

/** The levels the Blur control picks: Light, Medium, Strong. */
export type GlassBlur = "thin" | "regular" | "thick";

export interface GlassSettings {
  /** Frosted glass, or solid. */
  on: boolean;
  tint: GlassTint;
  /** One or two more colours after `tint`, for a gradient of the person's own. */
  blend?: GlassTint[];
  /** The gradient's direction, degrees as CSS counts them (180: top to bottom); a theme's own without it. */
  angle?: number;
  /** Film grain over the colour, percent; a theme's own without it. */
  grain?: number;
  /** Percent, 35 to 95, as the person set it; null takes the tint's default for the theme (`defaultOpacity`). */
  opacity: number | null;
  blur: GlassBlur;
  /** macOS only. Older profiles use Liquid Glass on supported systems. */
  macStyle?: "liquid" | "frosted";
}

export const DEFAULT_GLASS: GlassSettings = { on: true, tint: "auto", opacity: null, blur: "regular" };

/** Auto matches the neutral greys of the shell. Saved neutral swatches keep their original colour. */
const AUTO_TINT = { light: "#F7F7F7", dark: "#151515" };
const FLOUR = "#FAF9F6";
const NIGHT = "#171B20";

/** The ten coloured dots. Match light and dark has its own split button. */
export function tintChoices(dark: boolean): { id: GlassTint; name: string; hex: string }[] {
  return PALETTE.map(({ id, name, tint }) => ({ id, name, hex: dark ? tint.dark : tint.light }));
}

/** Tints kept under earlier names (Toasti's first seven, then Dashi's), read as today's. */
const RENAMED_TINTS: Record<string, GlassTint> = {
  flour: FLOUR,
  night: NIGHT,
  white: FLOUR,
  graphite: NIGHT,
  mizu: "sky",
  kombu: "peppermint",
  ume: "jam",
  broth: "crust",
};

const HEX = /^#[0-9a-f]{6}$/i;
export const isHex = (text: string): boolean => HEX.test(text);

export const BLURS: readonly { id: GlassBlur; name: string }[] = [
  { id: "thin", name: "Light" },
  { id: "regular", name: "Medium" },
  { id: "thick", name: "Strong" },
];

/** The opacity slider's ends, before a colour's own floor (`glassFloor`). */
export const MIN_OPACITY = 35;
export const MAX_OPACITY = 95;

const neutral = (tint: GlassTint): boolean => tint === "auto" || tint === FLOUR || tint === NIGHT;

export function tintHex(tint: GlassTint, dark: boolean): string {
  const auto = dark ? AUTO_TINT.dark : AUTO_TINT.light;
  if (tint === "auto") return auto;
  const entry = PALETTE.find((candidate) => candidate.id === tint);
  if (entry) return dark ? entry.tint.dark : entry.tint.light;
  const [first] = themeOf(tint)?.[dark ? "dark" : "light"] ?? [];
  if (first) return first;
  return HEX.test(tint) ? tint.toUpperCase() : auto;
}

export function tintName(tint: GlassTint): string {
  if (tint === "auto") return "Match light and dark";
  if (tint === FLOUR) return "Flour";
  if (tint === NIGHT) return "Night";
  return PALETTE.find((entry) => entry.id === tint)?.name ?? themeOf(tint)?.name ?? tint.toUpperCase();
}

export const DEFAULT_ANGLE = 180;

/** The glass's colours as it keeps them: a theme's as plain colours, for the theme drawn. */
export function stopTints(glass: GlassSettings, dark: boolean): GlassTint[] {
  const theme = themeOf(glass.tint);
  return theme ? [...theme[dark ? "dark" : "light"]] : [glass.tint, ...(glass.blend ?? [])];
}

/** The change that gives the glass these colours. A theme's direction and grain stay, now the person's own. */
export function repaint(glass: GlassSettings, stops: readonly GlassTint[]): Partial<GlassSettings> {
  const theme = themeOf(glass.tint);
  const [tint = DEFAULT_GLASS.tint, ...blend] = stops;
  return {
    tint,
    blend: blend.length > 0 ? blend : undefined,
    ...(theme ? { angle: glass.angle ?? theme.angle, grain: glass.grain ?? theme.grain } : {}),
  };
}

/**
 * Dense enough that a colour stays the colour picked: at 40% over a dark
 * desktop orange came out brown and white came out grey. Dark neutrals show
 * a little more, and stop where secondary text would need the ink of a title.
 */
export function defaultOpacity(tint: GlassTint, dark: boolean): number {
  return dark && neutral(tint) ? 85 : 92;
}

export function clampOpacity(value: number): number {
  return Math.round(Math.min(MAX_OPACITY, Math.max(MIN_OPACITY, value)));
}

/** The opacity the person set (or the tint's default), percent: what solid twins and floating surfaces use. */
export function pickedOpacity(glass: GlassSettings, dark: boolean): number {
  return clampOpacity(glass.opacity ?? defaultOpacity(glass.tint, dark));
}

/** Glass settings read from outside (the settings file): what is valid of them, the defaults for the rest. */
export function parseGlass(value: unknown): GlassSettings {
  if (typeof value !== "object" || value === null) return DEFAULT_GLASS;
  const read = new Map<string, unknown>(Object.entries(value));
  const on = read.get("on");
  const opacity = read.get("opacity");
  const macStyle = read.get("macStyle");
  return {
    on: typeof on === "boolean" ? on : DEFAULT_GLASS.on,
    ...(macStyle === "liquid" || macStyle === "frosted" ? { macStyle } : {}),
    tint: readTint(read.get("tint")),
    ...readBlend(read),
    opacity: typeof opacity === "number" && Number.isFinite(opacity) ? clampOpacity(opacity) : null,
    blur: BLURS.find((entry) => entry.id === read.get("blur"))?.id ?? DEFAULT_GLASS.blur,
  };
}

/** A saved tint: `auto`, a palette id, a `#RRGGBB`, or an earlier name's colour; Auto otherwise. */
export function readTint(value: unknown): GlassTint {
  if (typeof value !== "string") return DEFAULT_GLASS.tint;
  if (value === "auto" || PALETTE.some((entry) => entry.id === value) || themeOf(value)) return value;
  if (Object.hasOwn(RENAMED_TINTS, value)) return RENAMED_TINTS[value] as GlassTint;
  return HEX.test(value) ? value.toUpperCase() : DEFAULT_GLASS.tint;
}

/** The most colours a gradient mixes, `tint` included. */
export const MOST_STOPS = 3;

function readBlend(read: Map<string, unknown>): Pick<GlassSettings, "blend" | "angle" | "grain"> {
  const list = read.get("blend");
  const angle = read.get("angle");
  const grain = read.get("grain");
  const blend = Array.isArray(list) && !themeOf(readTint(read.get("tint")))
    ? list.map(readTint).filter((tint) => tint !== "auto" && !themeOf(tint)).slice(0, MOST_STOPS - 1)
    : [];
  return {
    ...(blend.length > 0 ? { blend } : {}),
    ...(typeof angle === "number" && Number.isFinite(angle) ? { angle: wholeAngle(angle) } : {}),
    ...(typeof grain === "number" && Number.isFinite(grain) ? { grain: clampGrain(grain) } : {}),
  };
}

export const wholeAngle = (angle: number): number => ((Math.round(angle) % 360) + 360) % 360;
export const clampGrain = (grain: number): number => Math.round(Math.min(100, Math.max(0, grain)));
