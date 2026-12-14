/**
 * The sidebar's glass, as the person sets it (the "Sidebar glass" panel,
 * https://claude.ai/artifact/1i2JxRpcfxWrVFRWWk6gRz, `GlassTint`): frosted or
 * not, a tint, its opacity and how much blur. Auto is a Flour frost in
 * Light and a Night frost in Dark (Toasti's own tints, docs/decisions.md).
 *
 * It applies to the window's background (the sidebar and the gutter), the
 * floating sidebar and the command bar. Frosted, the compositor draws the
 * level's glass and the shell lays the tint over it at its opacity: on a
 * Dashi that can (dashi-chrome-v1 version 5, mirin's `materialTint: false`,
 * `useWindowGlass().untinted`) the level's glass without its own tint, so
 * the person's tint is the whole tint; on an older one over Dashi's. Not
 * frosted (or where no compositor draws glass), those views are solid: the
 * neutral tints as their own color, a colored tint mixed 35% into the
 * theme's base.
 *
 * The compositor blurs only what is behind the window, never what the
 * window draws itself. So the surfaces that float over the page inside the
 * window (the sidebar floating out, the command bar, the glass panel) can't
 * be glass: a pane there would show the page through a thin tint, sharp.
 * They are an opaque frost instead (`floatingLook`): the color the tint
 * comes out as over the blurred backdrop (the compositor's `tone`, or the
 * theme's neutral), so they read as the pinned sidebar's frost, solid, and
 * their words keep their contrast whatever the page shows. Until mirin
 * blurs what it draws under a view, that is the most they can be.
 *
 * Words on it take dark or light ink by contrast against the color the
 * surface comes out as (`surfaceColor`: the tint at its opacity over the
 * blurred backdrop: the compositor's `tone` of it while the glass is
 * untinted, else a neutral standing in for it), not by the theme, and
 * the ink is deepened until body text keeps 4.5:1 and secondary text 3:1
 * (`inkFor`). Zen keeps its window's alpha at 0.35 or more and picks text
 * by the higher contrast; the idea only (Zen is MPL, no code taken).
 */
import type { Material } from "@mirinjs/metal";

export type GlassTint = "auto" | "flour" | "night" | "sky" | "peppermint" | "jam" | "crust";

/** The levels the Blur control picks: Light, Medium, Strong. */
export type GlassBlur = "thin" | "regular" | "thick";

export interface GlassSettings {
  /** Frosted glass, or solid. */
  on: boolean;
  tint: GlassTint;
  /** Percent, 35 to 95; null takes the tint's default for the theme (`defaultOpacity`). */
  opacity: number | null;
  blur: GlassBlur;
}

export const DEFAULT_GLASS: GlassSettings = { on: true, tint: "auto", opacity: null, blur: "regular" };

export const TINTS: readonly { id: GlassTint; name: string; hex: string | null }[] = [
  { id: "auto", name: "Auto", hex: null },
  { id: "flour", name: "Flour", hex: "#FAF9F6" },
  { id: "night", name: "Night", hex: "#171B20" },
  { id: "sky", name: "Sky", hex: "#2566AD" },
  { id: "peppermint", name: "Peppermint", hex: "#16706E" },
  { id: "jam", name: "Jam", hex: "#B02F4E" },
  { id: "crust", name: "Crust", hex: "#7A4F2A" },
];

/** The tints' old (Dashi) names, read as Toasti's. */
const RENAMED_TINTS: Record<string, GlassTint> = {
  white: "flour",
  graphite: "night",
  mizu: "sky",
  kombu: "peppermint",
  ume: "jam",
  broth: "crust",
};

export const BLURS: readonly { id: GlassBlur; name: string }[] = [
  { id: "thin", name: "Light" },
  { id: "regular", name: "Medium" },
  { id: "thick", name: "Strong" },
];

/** The opacity slider's ends: below 35% the backdrop would decide the words' contrast. */
export const MIN_OPACITY = 35;
export const MAX_OPACITY = 95;

/** What stands in for the blurred backdrop when the ink is chosen. */
const BACKDROP = { light: "#E8E6E1", dark: "#1E232A" };
/** How much of a colored tint a solid surface takes. */
const SOLID_MIX = 0.35;
/** The command bar and the panel sit on more of the tint than the sidebar. */
const RAISED_EXTRA = 18;
const RAISED_MAX = 92;

/** The inks (Milk and Ash, Collie and Crumb): soft by default, deepened toward black or white when the surface needs it. */
export const INK = {
  light: { ink: "#EEF1F5", mute: "#A4ADB8" },
  dark: { ink: "#1B2129", mute: "#5D6570" },
};
/** Body text and secondary text keep these against the surface. */
export const BODY_CONTRAST = 4.5;
export const MUTE_CONTRAST = 3;

const neutral = (tint: GlassTint): boolean => tint === "auto" || tint === "flour" || tint === "night";

export function tintHex(tint: GlassTint, dark: boolean): string {
  const hex = TINTS.find((entry) => entry.id === tint)?.hex;
  return hex ?? (dark ? "#171B20" : "#FAF9F6");
}

export function tintName(tint: GlassTint): string {
  return tint === "auto" ? "Auto: follows Light and Dark" : (TINTS.find((entry) => entry.id === tint)?.name ?? "");
}

/** Neutral frosts are denser than colored ones. */
export function defaultOpacity(tint: GlassTint, dark: boolean): number {
  if (!neutral(tint)) return 40;
  return dark ? 62 : 58;
}

export function clampOpacity(value: number): number {
  return Math.round(Math.min(MAX_OPACITY, Math.max(MIN_OPACITY, value)));
}

/** The opacity in use, percent. */
export function glassOpacity(glass: GlassSettings, dark: boolean): number {
  return clampOpacity(glass.opacity ?? defaultOpacity(glass.tint, dark));
}

function channels(hex: string): [number, number, number] {
  return [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16)) as [number, number, number];
}

function toHex(values: number[]): string {
  return `#${values
    .map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase()}`;
}

/** `a` over `b` at weight `w` (0 to 1), as `#RRGGBB`. */
export function mix(a: string, b: string, w: number): string {
  const x = channels(a);
  const y = channels(b);
  return toHex(x.map((v, i) => v * w + (y[i] as number) * (1 - w)));
}

/** `#RRGGBB` at an opacity (0 to 1), as `#RRGGBBAA`. */
export function withAlpha(hex: string, alpha: number): string {
  return `${hex.slice(0, 7).toUpperCase()}${Math.round(Math.min(1, Math.max(0, alpha)) * 255)
    .toString(16)
    .padStart(2, "0")
    .toUpperCase()}`;
}

/** WCAG relative luminance. */
export function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio, 1 to 21. */
export function contrast(a: string, b: string): number {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** The solid color for the glass when it is off, or where no compositor draws it. */
export function solidColor(glass: GlassSettings, dark: boolean): string {
  const hex = tintHex(glass.tint, dark);
  return neutral(glass.tint) ? hex : mix(hex, dark ? BACKDROP.dark : BACKDROP.light, SOLID_MIX);
}

/** What stands for the blurred backdrop: the compositor's `tone` of it when given, else the theme's neutral. */
export function backdropFor(dark: boolean, tone: string | null = null): string {
  return tone !== null && /^#[0-9a-f]{6}$/i.test(tone) ? tone : dark ? BACKDROP.dark : BACKDROP.light;
}

/**
 * The color a surface comes out as: the tint at `opacity` (percent) over
 * the backdrop (`backdropFor`) while frosted, the solid color otherwise.
 */
export function surfaceColor(
  glass: GlassSettings,
  dark: boolean,
  frosted: boolean,
  opacity = glassOpacity(glass, dark),
  backdrop = backdropFor(dark),
): string {
  if (!frosted) return solidColor(glass, dark);
  return mix(tintHex(glass.tint, dark), backdrop, opacity / 100);
}

/** The opacity of a raised surface's tint (the command bar, the glass panel), percent. */
export function raisedOpacity(glass: GlassSettings, dark: boolean): number {
  return Math.min(RAISED_MAX, glassOpacity(glass, dark) + RAISED_EXTRA);
}

/** `ink` moved toward `pure` until it keeps `ratio` on `surface`, or `pure` itself. */
function deepen(ink: string, pure: string, surface: string, ratio: number): string {
  for (let step = 0; step <= 10; step++) {
    const tried = mix(pure, ink, step / 10);
    if (contrast(tried, surface) >= ratio) return tried;
  }
  return pure;
}

export interface Ink {
  /** Light words (on a dark surface), or dark ones. */
  light: boolean;
  ink: string;
  mute: string;
}

/**
 * The ink for words on `surface`: the soft pair that reads better, deepened
 * until body text keeps 4.5:1 and secondary text 3:1. Where even pure white
 * or black of that side can't keep 4.5:1, the other side (which then can:
 * one of black and white always keeps 4.58:1).
 */
export function inkFor(surface: string): Ink {
  let light = contrast(INK.light.ink, surface) > contrast(INK.dark.ink, surface);
  if (contrast(light ? "#FFFFFF" : "#000000", surface) < BODY_CONTRAST) light = !light;
  const soft = light ? INK.light : INK.dark;
  const pure = light ? "#FFFFFF" : "#000000";
  return {
    light,
    ink: deepen(soft.ink, pure, surface, BODY_CONTRAST),
    mute: deepen(soft.mute, pure, surface, MUTE_CONTRAST),
  };
}

/** How one surface wears the glass: its material, its tint over that, its solid twin, its ink. */
export interface GlassLook {
  /** The compositor's level, when frosted and the host takes glass. */
  material: Material | undefined;
  /** `false` when the compositor draws the level without its own tint (mirin's `materialTint`). */
  materialTint: false | undefined;
  /** The translucent tint laid over the material while the compositor draws it. */
  tint: string | null;
  /** What the view paints where there is no glass. */
  solid: string;
  ink: Ink;
}

/** What the window's host and compositor say of its glass (mirin's `useWindowGlass()`). */
export interface HostGlass {
  available: boolean;
  drawing: boolean;
  /** The compositor leaves its tint out of an untinted pane: the person's tint is the whole tint. */
  untinted?: boolean;
  /** The blurred backdrop's mean color, `#rrggbb`, or null until the compositor says. */
  tone?: string | null;
}

/**
 * The look of the sidebar's surfaces (`raised` false: the window's
 * background and the floating sidebar) or the raised ones (the command bar,
 * the glass panel), given whether the host takes glass (`available`), the
 * compositor draws it now (`drawing`) and leaves its own tint out
 * (`untinted`). Untinted, the ink is read over the backdrop's `tone`, as
 * Dashi's floor read its own words over it.
 */
export function glassLook(glass: GlassSettings, dark: boolean, host: HostGlass, raised = false): GlassLook {
  const asked = glass.on && host.available;
  const frosted = asked && host.drawing;
  const untinted = asked && host.untinted === true;
  const opacity = raised ? raisedOpacity(glass, dark) : glassOpacity(glass, dark);
  const solid = solidColor(glass, dark);
  const backdrop = backdropFor(dark, untinted ? (host.tone ?? null) : null);
  return {
    material: asked ? (raised ? "thick" : glass.blur) : undefined,
    materialTint: untinted ? false : undefined,
    tint: frosted ? withAlpha(tintHex(glass.tint, dark), opacity / 100) : null,
    solid,
    ink: inkFor(surfaceColor(glass, dark, frosted, opacity, backdrop)),
  };
}

/**
 * The look of a surface that floats over the window's own content (`raised`
 * false: the floating sidebar; true: the command bar, the glass panel): no
 * pane (nothing could blur the page under it), and an opaque fill in the
 * color the frost comes out as where the glass is drawn (the tint at its
 * opacity over the backdrop's `tone`, or the theme's neutral), else the
 * solid color. The person's tint, opacity and Frosted switch still decide it.
 */
export function floatingLook(glass: GlassSettings, dark: boolean, host: HostGlass, raised = false): GlassLook {
  const frosted = glass.on && host.available && host.drawing;
  const untinted = frosted && host.untinted === true;
  const opacity = raised ? raisedOpacity(glass, dark) : glassOpacity(glass, dark);
  const backdrop = backdropFor(dark, untinted ? (host.tone ?? null) : null);
  const solid = surfaceColor(glass, dark, frosted, opacity, backdrop);
  return { material: undefined, materialTint: undefined, tint: null, solid, ink: inkFor(solid) };
}

/** Glass settings read from outside (the settings file): what is valid of them, the defaults for the rest. */
export function parseGlass(value: unknown): GlassSettings {
  if (typeof value !== "object" || value === null) return DEFAULT_GLASS;
  const read = new Map<string, unknown>(Object.entries(value));
  const on = read.get("on");
  const opacity = read.get("opacity");
  return {
    on: typeof on === "boolean" ? on : DEFAULT_GLASS.on,
    tint: readTint(read.get("tint")),
    opacity: typeof opacity === "number" && Number.isFinite(opacity) ? clampOpacity(opacity) : null,
    blur: BLURS.find((entry) => entry.id === read.get("blur"))?.id ?? DEFAULT_GLASS.blur,
  };
}

/** A saved tint: today's id, or an old name's new one; Auto otherwise. */
function readTint(value: unknown): GlassTint {
  if (typeof value !== "string") return DEFAULT_GLASS.tint;
  return TINTS.find((entry) => entry.id === value)?.id ?? RENAMED_TINTS[value] ?? DEFAULT_GLASS.tint;
}
