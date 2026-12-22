/**
 * The sidebar's glass, as the person sets it (the "Sidebar colour" panel,
 * `shell/GlassPanel.tsx`): frosted or not, any colour, its opacity and how
 * much blur. Auto follows the neutral light and dark surfaces.
 *
 * The window and floating sidebar share the active Space's tint. What the
 * Space switcher opens and the command bar take an opaque shade of it
 * (`shell/launcher.ts`); other menus and dialogs are neutral. Frosted, the compositor draws the
 * level's glass and the shell lays the tint over it at its opacity: on a
 * Dashi that can (dashi-chrome-v1 version 5, mirin's `materialTint: false`,
 * `useWindowGlass().untinted`) the level's glass without its own tint, so
 * the person's tint is the whole tint; on an older one over Dashi's. Not
 * frosted (or where no compositor draws glass), those views are solid, in
 * the same colours.
 *
 * The compositor blurs what is behind the window. The floating sidebar
 * covers a page inside it, so it uses an opaque approximation of the frost
 * instead (`floatingLook`). This keeps the text legible over any page.
 *
 * Words on the pinned sidebar's glass must read whatever is behind the
 * window (docs/research-glass.md): the backdrop may be unknown, black,
 * white, a photo or a sharp pattern. So the ink is chosen against the
 * darkest and the lightest the tint can come out as (`inkOver`), and the
 * tint is drawn at least at its colour's floor (`glassFloor`): the lowest
 * opacity at which black or white words keep 4.5:1 over both, denser where
 * the blur isn't confirmed. The person's colour stays as picked; only the
 * opacity's low end rises. A gradient (a theme's, or two or three colours of
 * the person's) is judged on every shade it passes through, and its stops
 * move where no one ink reads on all of them (`gradient.ts`). Zen picks its
 * text against the tint alone and keeps its window's alpha at 0.35 or more;
 * the idea only (Zen is MPL, no code taken).
 */
import type { Material } from "@mirinjs/metal";
import { contrast, luminance, mix, withAlpha } from "./colour.ts";
import { glassFloor, hardest, type Ink, inkFor, inkOver, needsBacking, type Surface } from "./glass-ink.ts";
import { DEFAULT_ANGLE, type GlassSettings, isHex, MAX_OPACITY, MIN_OPACITY, pickedOpacity, stopTints, tintHex } from "./glass-settings.ts";
import { blendSamples, footShade, readableStops } from "./gradient.ts";
import { themeOf } from "./themes.ts";

export { contrast, luminance, mix, withAlpha };
export * from "./glass-ink.ts";
export * from "./glass-settings.ts";

/** What stands in for the blurred backdrop when the ink is leaned (never for the worst case). */
export const BACKDROP = { light: "#EBEBEB", dark: "#202020" };

/** What the glass is painted with. */
export interface GlassPaint {
  /** One colour, or a gradient's two or three. */
  stops: string[];
  angle: number;
  grain: number;
}

/** The colours as picked, before any is moved for its words. */
export function pickedPaint(glass: GlassSettings, dark: boolean): GlassPaint {
  const theme = themeOf(glass.tint);
  return {
    stops: stopTints(glass, dark).map((tint) => tintHex(tint, dark)),
    angle: glass.angle ?? theme?.angle ?? DEFAULT_ANGLE,
    grain: glass.grain ?? theme?.grain ?? 0,
  };
}

/** Whether a colour is drawn lighter or darker than picked, so one ink reads on all of them. */
export function isShifted({ stops }: GlassPaint): boolean {
  return readableStops(stops).some((hex, index) => hex !== stops[index]);
}

/** The colours as drawn, and every shade between them: what the words are judged on. */
function paintOf(glass: GlassSettings, dark: boolean): GlassPaint & { samples: string[] } {
  const picked = pickedPaint(glass, dark);
  const stops = readableStops(picked.stops);
  return { ...picked, stops, samples: blendSamples(stops) };
}

/** The slider's ends for a tint: its floor (never under 35) to 95 (or the floor, where that is higher). */
export function opacityRange(glass: GlassSettings, dark: boolean, sharp: boolean): { min: number; max: number } {
  const floor = glassFloor(paintOf(glass, dark).samples, sharp);
  return { min: Math.max(MIN_OPACITY, floor), max: Math.max(MAX_OPACITY, floor) };
}

/** The opacity the frost is drawn at, percent: the person's, raised to the colour's floor. */
export function frostOpacity(glass: GlassSettings, dark: boolean, sharp: boolean): number {
  return Math.max(pickedOpacity(glass, dark), glassFloor(paintOf(glass, dark).samples, sharp));
}

/** The solid color for the glass when it is off, or where no compositor draws it: a gradient's, where its words have it hardest. */
export function solidColor(glass: GlassSettings, dark: boolean): string {
  return groundOf(paintOf(glass, dark).samples);
}

const groundOf = (surface: Surface, ink = inkFor(surface)): string => hardest(surface, ink.light);

/** What stands for the blurred backdrop: the compositor's `tone` of it when given, else the theme's neutral. */
export function backdropFor(dark: boolean, tone: string | null = null): string {
  return tone !== null && isHex(tone) ? tone : dark ? BACKDROP.dark : BACKDROP.light;
}

/** How one surface wears the glass: its material, its tint over that, its solid twin, its ink. */
export interface GlassLook {
  /** The compositor's level, when frosted and the host takes glass. */
  material: Material | undefined;
  /** `false` when the compositor draws the level without its own tint (mirin's `materialTint`). */
  materialTint: false | undefined;
  /** The translucent tint laid over the material while the compositor draws it (a gradient's hardest shade for its words). */
  tint: string | null;
  /** What is painted instead of the one flat colour: a gradient, or grain. */
  paint?: GlassPaint & { opacity: number };
  /** What the view paints where there is no glass. */
  solid: string;
  /** The shade at the sidebar's foot, under the Space switcher (`solid` where not said). */
  foot?: string;
  ink: Ink;
  /** The selected row takes a darker backing (`ACTIVE_BACKING`) instead of its white lift. */
  backing?: boolean;
}

/** What the window's host and compositor say of its glass (mirin's `useWindowGlass()`). */
export interface HostGlass {
  /** The macOS host can draw an AppKit Liquid Glass veil. */
  liquid?: boolean;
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
  return !(host.drawing && typeof host.tone === "string" && isHex(host.tone));
}

/**
 * The pinned sidebar and window background, given whether the host takes glass (`available`), the
 * compositor draws it now (`drawing`) and leaves its own tint out
 * (`untinted`). Frosted, the tint is drawn at least at its colour's floor
 * (`glassFloor`) and the ink holds over any backdrop (`inkOver`), leaning
 * to the backdrop's `tone` where the compositor says it.
 */
export function glassLook(glass: GlassSettings, dark: boolean, host: HostGlass): GlassLook {
  const asked = glass.on && host.available;
  const frosted = asked && host.drawing;
  const untinted = asked && host.untinted === true;
  const paint = paintOf(glass, dark);
  const opacity = frostOpacity(glass, dark, sharpBackdrop(host));
  const backdrop = backdropFor(dark, untinted ? (host.tone ?? null) : null);
  const material: Material = host.liquid && glass.macStyle !== "frosted" ? "veil" : glass.blur;
  const lean = paint.samples.map((hex) => mix(hex, backdrop, opacity / 100));
  const { backing, ...ink } = frosted ? inkOver(paint.samples, opacity, lean) : { ...inkFor(paint.samples), backing: needsBacking(paint.samples) };
  const ground = groundOf(paint.samples, ink);
  return {
    material: asked ? material : undefined,
    materialTint: untinted ? (false as const) : undefined,
    tint: frosted ? withAlpha(ground, opacity / 100) : null,
    solid: ground,
    foot: footShade(paint.stops, paint.angle),
    ...painted(paint, paint.stops, frosted ? opacity / 100 : 1),
    ink,
    ...(backing ? { backing } : {}),
  };
}

const painted = ({ angle, grain }: GlassPaint, stops: string[], opacity: number): Pick<GlassLook, "paint"> =>
  stops.length > 1 || grain > 0 ? { paint: { stops, angle, grain, opacity } } : {};

/**
 * The floating sidebar shows a solid approximation of the requested glass.
 * Its backdrop is known, so the chosen opacity can be used directly.
 */
export function floatingLook(glass: GlassSettings, dark: boolean, host: HostGlass): GlassLook {
  const frosted = glass.on && host.available && host.drawing;
  const untinted = frosted && host.untinted === true;
  const paint = paintOf(glass, dark);
  const backdrop = backdropFor(dark, untinted ? (host.tone ?? null) : null);
  // Mixed with the backdrop a gradient's stops can part again, so they are made to read once more.
  const mixed = frosted ? readableStops(paint.stops.map((hex) => mix(hex, backdrop, pickedOpacity(glass, dark) / 100))) : paint.stops;
  const samples = blendSamples(mixed);
  const ink = inkFor(samples);
  return {
    material: undefined,
    materialTint: undefined,
    tint: null,
    solid: groundOf(samples, ink),
    foot: footShade(mixed, paint.angle),
    ...painted(paint, mixed, 1),
    ink,
    ...(needsBacking(samples) ? { backing: true } : {}),
  };
}
