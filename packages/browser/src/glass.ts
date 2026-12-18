/**
 * The sidebar's glass, as the person sets it (the "Sidebar colour" panel,
 * `shell/GlassPanel.tsx`): frosted or not, any colour, its opacity and how
 * much blur. Auto is a Flour frost in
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
 * Words on the pinned sidebar's glass must read whatever is behind the
 * window (docs/research-glass.md): the backdrop may be unknown, black,
 * white, a photo or a sharp pattern. So the ink is chosen against the
 * darkest and the lightest the tint can come out as (`inkOver`), and the
 * tint is drawn at least at its colour's floor (`glassFloor`): the lowest
 * opacity at which black or white words keep 4.5:1 over both, denser where
 * the blur isn't confirmed. The person's colour stays as picked; only the
 * opacity's low end rises. Zen picks its text against the tint alone and
 * keeps its window's alpha at 0.35 or more; the idea only (Zen is MPL, no
 * code taken).
 */
import type { Material } from "@mirinjs/metal";
import { contrast, luminance, mix, withAlpha } from "./colour.ts";
import { PALETTE } from "./palette.ts";

export { contrast, luminance, mix, withAlpha };

/**
 * The glass's colour as kept: `auto` (Flour by day, Night after dark), one
 * of Toasti's colours by its id (`palette.ts`, its deep twin), or any
 * `#RRGGBB` the person picked.
 */
export type GlassTint = string;

/** The levels the Blur control picks: Light, Medium, Strong. */
export type GlassBlur = "thin" | "regular" | "thick";

export interface GlassSettings {
  /** Frosted glass, or solid. */
  on: boolean;
  tint: GlassTint;
  /** Percent, 35 to 95, as the person set it; null takes the tint's default for the theme (`defaultOpacity`). */
  opacity: number | null;
  blur: GlassBlur;
}

export const DEFAULT_GLASS: GlassSettings = { on: true, tint: "auto", opacity: null, blur: "regular" };

/** Auto matches the warm paper and charcoal of the shell. Saved neutral swatches keep their original colour. */
const AUTO_TINT = { light: "#F7F2EC", dark: "#24211F" };
const FLOUR = "#FAF9F6";
const NIGHT = "#171B20";

/** The colour panel's dots: Match light and dark, then Toasti's nine colours (their deep twins). */
export const TINTS: readonly { id: GlassTint; name: string; hex: string | null }[] = [
  { id: "auto", name: "Match light and dark", hex: null },
  ...PALETTE.map((entry) => ({ id: entry.id, name: entry.name, hex: entry.light })),
];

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

export const BLURS: readonly { id: GlassBlur; name: string }[] = [
  { id: "thin", name: "Light" },
  { id: "regular", name: "Medium" },
  { id: "thick", name: "Strong" },
];

/** The opacity slider's ends, before a colour's own floor (`glassFloor`). */
export const MIN_OPACITY = 35;
export const MAX_OPACITY = 95;

/** What stands in for the blurred backdrop when the ink is leaned (never for the worst case). */
export const BACKDROP = { light: "#EAE3DC", dark: "#252220" };
/** How much of a colored tint a solid surface takes. */
const SOLID_MIX = 0.35;
/** The command bar and the panel sit on more of the tint than the sidebar. */
const RAISED_EXTRA = 18;
const RAISED_MAX = 92;

/** The inks (Milk and Ash, Collie and Crumb): soft by default, deepened toward black or white when the surface needs it. */
export const INK = {
  light: { ink: "#F6F1EA", mute: "#B8B0A8" },
  dark: { ink: "#282421", mute: "#645C55" },
};
/** Body text and secondary text keep these against the surface. */
export const BODY_CONTRAST = 4.5;
export const MUTE_CONTRAST = 3;
/**
 * Unblurred (or blurred unconfirmed), the backdrop's own pattern seen
 * through the glass stays under this, so sharp edges don't busy the words.
 */
export const PATTERN_CONTRAST = 2;
/** The selected row's white fill under light words (`theme.ts`, `ON_INK.light.active`, 0x26). */
export const ACTIVE_LIFT = 0x26 / 255;
/** The selected row's fill where the white lift can't keep light words: a darker backing under them. */
export const ACTIVE_BACKING = "#00000033";

const neutral = (tint: GlassTint): boolean => tint === "auto" || tint === FLOUR || tint === NIGHT;

export function tintHex(tint: GlassTint, dark: boolean): string {
  const auto = dark ? AUTO_TINT.dark : AUTO_TINT.light;
  if (tint === "auto") return auto;
  const entry = PALETTE.find((candidate) => candidate.id === tint);
  if (entry) return entry.light;
  return HEX.test(tint) ? tint.toUpperCase() : auto;
}

export function tintName(tint: GlassTint): string {
  if (tint === "auto") return "Match light and dark";
  if (tint === FLOUR) return "Flour";
  if (tint === NIGHT) return "Night";
  return PALETTE.find((entry) => entry.id === tint)?.name ?? tint.toUpperCase();
}

/** Neutral frosts are denser than colored ones. */
export function defaultOpacity(tint: GlassTint, dark: boolean): number {
  if (!neutral(tint)) return 40;
  return dark ? 62 : 58;
}

export function clampOpacity(value: number): number {
  return Math.round(Math.min(MAX_OPACITY, Math.max(MIN_OPACITY, value)));
}

/** The opacity the person set (or the tint's default), percent: what solid twins and floating surfaces use. */
export function pickedOpacity(glass: GlassSettings, dark: boolean): number {
  return clampOpacity(glass.opacity ?? defaultOpacity(glass.tint, dark));
}

/** The darkest and the lightest a tint at `opacity` (percent) can come out over any backdrop: over black, over white. */
export function worstSurfaces(hex: string, opacity: number): { lo: string; hi: string } {
  // At the alpha painted: a byte (`withAlpha`), so 88% is 224/255.
  const alpha = Math.round(Math.min(1, Math.max(0, opacity / 100)) * 255) / 255;
  return { lo: mix(hex, "#000000", alpha), hi: mix(hex, "#FFFFFF", alpha) };
}

/** Light words read on `hi` (on the selected row's white lift too, unless it is backed). */
function lightReads(hi: string, lifted: boolean): boolean {
  return contrast("#FFFFFF", lifted ? mix("#FFFFFF", hi, ACTIVE_LIFT) : hi) >= BODY_CONTRAST;
}

function darkReads(lo: string): boolean {
  return contrast("#000000", lo) >= BODY_CONTRAST;
}

const floors = new Map<string, number>();

/**
 * The lowest opacity (percent, up to 100) at which a tint keeps body text
 * at 4.5:1 (secondary at 3:1 follows) over any backdrop, black, white or
 * anything between, sharp or blurred: one of black and white words reads
 * over both the darkest and the lightest it can come out as. `sharp` (the
 * blur missing, or not confirmed): denser still, until the backdrop's own
 * edges show under `PATTERN_CONTRAST`. At 100 the tint is the surface, and
 * black or white keeps 4.58:1 on any colour, so there is always one.
 */
export function glassFloor(hex: string, sharp: boolean): number {
  const key = `${hex.toUpperCase()}|${sharp}`;
  const known = floors.get(key);
  if (known !== undefined) return known;
  let found = 100;
  for (let opacity = 0; opacity <= 100; opacity++) {
    const { lo, hi } = worstSurfaces(hex, opacity);
    if (!lightReads(hi, false) && !darkReads(lo)) continue;
    if (sharp && contrast(hi, lo) > PATTERN_CONTRAST) continue;
    found = opacity;
    break;
  }
  floors.set(key, found);
  return found;
}

/** The slider's ends for a tint: its floor (never under 35) to 95 (or the floor, where that is higher). */
export function opacityRange(glass: GlassSettings, dark: boolean, sharp: boolean): { min: number; max: number } {
  const floor = glassFloor(tintHex(glass.tint, dark), sharp);
  return { min: Math.max(MIN_OPACITY, floor), max: Math.max(MAX_OPACITY, floor) };
}

/** The opacity the frost is drawn at, percent: the person's, raised to the colour's floor. */
export function frostOpacity(glass: GlassSettings, dark: boolean, sharp: boolean): number {
  return Math.max(pickedOpacity(glass, dark), glassFloor(tintHex(glass.tint, dark), sharp));
}

/** The solid color for the glass when it is off, or where no compositor draws it. */
export function solidColor(glass: GlassSettings, dark: boolean): string {
  const hex = tintHex(glass.tint, dark);
  return neutral(glass.tint) ? hex : mix(hex, dark ? BACKDROP.dark : BACKDROP.light, SOLID_MIX);
}

/** What stands for the blurred backdrop: the compositor's `tone` of it when given, else the theme's neutral. */
export function backdropFor(dark: boolean, tone: string | null = null): string {
  return tone !== null && HEX.test(tone) ? tone : dark ? BACKDROP.dark : BACKDROP.light;
}

/**
 * The color a surface comes out as: the tint at `opacity` (percent) over
 * the backdrop (`backdropFor`) while frosted, the solid color otherwise.
 */
export function surfaceColor(
  glass: GlassSettings,
  dark: boolean,
  frosted: boolean,
  opacity = pickedOpacity(glass, dark),
  backdrop = backdropFor(dark),
): string {
  if (!frosted) return solidColor(glass, dark);
  return mix(tintHex(glass.tint, dark), backdrop, opacity / 100);
}

/** The opacity of a raised surface's tint (the command bar, the menus), percent. */
export function raisedOpacity(glass: GlassSettings, dark: boolean): number {
  return Math.min(RAISED_MAX, pickedOpacity(glass, dark) + RAISED_EXTRA);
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

/**
 * The ink for words on glass whose backdrop isn't known: the tint at
 * `opacity` comes out anywhere from over black (`lo`) to over white (`hi`),
 * and the words must read on both. The side that does (both, above the
 * floor: then the one that reads better on `lean`, the colour it most
 * likely comes out as), deepened against its own worst case. Light words'
 * worst place is the selected row's white lift over white; where that lift
 * would break them, the row takes a darker backing instead (`backing`).
 */
export function inkOver(hex: string, opacity: number, lean: string): Ink & { backing: boolean } {
  const { lo, hi } = worstSurfaces(hex, opacity);
  const lightOk = lightReads(hi, false);
  const darkOk = darkReads(lo);
  const light = lightOk && darkOk ? inkFor(lean).light : lightOk ? true : darkOk ? false : inkFor(lean).light;
  const backing = light && !lightReads(hi, true);
  const worst = light ? (backing ? hi : mix("#FFFFFF", hi, ACTIVE_LIFT)) : lo;
  const soft = light ? INK.light : INK.dark;
  const pure = light ? "#FFFFFF" : "#000000";
  return {
    light,
    ink: deepen(soft.ink, pure, worst, BODY_CONTRAST),
    mute: deepen(soft.mute, pure, worst, MUTE_CONTRAST),
    backing,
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
  /** The selected row takes a darker backing (`ACTIVE_BACKING`) instead of its white lift. */
  backing?: boolean;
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
 * Whether the backdrop may show sharp under the glass: the blur is
 * confirmed only by a compositor that says the blurred backdrop's `tone`
 * (sumi's `glass_tone`: "blurred and lifted, before the tint"). One that
 * draws glass and never says it may be an older one that doesn't blur.
 */
export function sharpBackdrop(host: HostGlass): boolean {
  return !(host.drawing && typeof host.tone === "string" && HEX.test(host.tone));
}

/**
 * The look of the sidebar's surfaces (`raised` false: the window's
 * background and the floating sidebar) or the raised ones (the command bar,
 * the glass panel), given whether the host takes glass (`available`), the
 * compositor draws it now (`drawing`) and leaves its own tint out
 * (`untinted`). Frosted, the tint is drawn at least at its colour's floor
 * (`glassFloor`) and the ink holds over any backdrop (`inkOver`), leaning
 * to the backdrop's `tone` where the compositor says it.
 */
export function glassLook(glass: GlassSettings, dark: boolean, host: HostGlass, raised = false): GlassLook {
  const asked = glass.on && host.available;
  const frosted = asked && host.drawing;
  const untinted = asked && host.untinted === true;
  const hex = tintHex(glass.tint, dark);
  const sharp = sharpBackdrop(host);
  const opacity = Math.max(raised ? raisedOpacity(glass, dark) : 0, frostOpacity(glass, dark, sharp));
  const solid = solidColor(glass, dark);
  const backdrop = backdropFor(dark, untinted ? (host.tone ?? null) : null);
  const look = {
    material: asked ? (raised ? ("thick" as const) : glass.blur) : undefined,
    materialTint: untinted ? (false as const) : undefined,
    tint: frosted ? withAlpha(hex, opacity / 100) : null,
    solid,
  };
  if (!frosted) return { ...look, ink: inkFor(solid) };
  const { backing, ...ink } = inkOver(hex, opacity, mix(hex, backdrop, opacity / 100));
  return backing ? { ...look, ink, backing } : { ...look, ink };
}

/**
 * The look of a surface that floats over the window's own content (`raised`
 * false: the floating sidebar; true: the command bar, the menus): no
 * pane (nothing could blur the page under it), and an opaque fill in the
 * color the frost comes out as where the glass is drawn (the tint at the
 * person's opacity over the backdrop's `tone`, or the theme's neutral),
 * else the solid color. Opaque, its words read whatever is behind, so it
 * keeps the person's opacity, not the floor.
 */
export function floatingLook(glass: GlassSettings, dark: boolean, host: HostGlass, raised = false): GlassLook {
  const frosted = glass.on && host.available && host.drawing;
  const untinted = frosted && host.untinted === true;
  const opacity = raised ? raisedOpacity(glass, dark) : pickedOpacity(glass, dark);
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

/** A saved tint: `auto`, a palette id, a `#RRGGBB`, or an earlier name's colour; Auto otherwise. */
export function readTint(value: unknown): GlassTint {
  if (typeof value !== "string") return DEFAULT_GLASS.tint;
  if (value === "auto" || PALETTE.some((entry) => entry.id === value)) return value;
  if (Object.hasOwn(RENAMED_TINTS, value)) return RENAMED_TINTS[value] as GlassTint;
  return HEX.test(value) ? value.toUpperCase() : DEFAULT_GLASS.tint;
}
