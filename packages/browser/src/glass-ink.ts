/**
 * Words on the sidebar's glass, whatever is behind it (docs/research-glass.md; `glass.ts` says how
 * the glass is set). A surface is one colour, or every colour a gradient passes through
 * (`gradient.ts`, `blendSamples`): one ink has to read on all of them.
 */
import { contrast, luminance, mix } from "./colour.ts";

/** The inks (Milk and Ash, Collie and Crumb): soft by default, deepened toward black or white when the surface needs it. */
export const INK = {
  light: { ink: "#F8F8F8", mute: "#B5B5B5" },
  dark: { ink: "#151515", mute: "#5E5E5E" },
};
/** Every word keeps this against the surface; secondary text is quieter only while it still does. */
export const BODY_CONTRAST = 4.5;
export const MUTE_CONTRAST = 4.5;
/**
 * Unblurred (or blurred unconfirmed), the backdrop's own pattern seen
 * through the glass stays under this, so sharp edges don't busy the words.
 */
export const PATTERN_CONTRAST = 2;
/** The selected row's white fill under light words (`theme.ts`, `ON_INK.light.active`, 0x26). */
export const ACTIVE_LIFT = 0x26 / 255;
/** The fields' fills (`theme.ts`, `ON_INK.*.field`): an address or a Favorite sits on one. */
const FIELD = { light: { hex: "#FFFFFF", alpha: 0x14 / 255 }, dark: { hex: "#151515", alpha: 0x0f / 255 } };
/** The selected row's fill where the white lift can't keep light words: a darker backing under them. */
export const ACTIVE_BACKING = "#00000033";

export type Surface = string | readonly string[];

const all = (surface: Surface): readonly string[] => (typeof surface === "string" ? [surface] : surface);

/** The part of a surface its ink has the hardest time on: the lightest under light words, the darkest under dark ones. */
export function hardest(surface: Surface, lightInk: boolean): string {
  return all(surface).reduce((worst, hex) => (luminance(hex) > luminance(worst) === lightInk ? hex : worst));
}

/** The darkest and the lightest a tint at `opacity` (percent) can come out over any backdrop: over black, over white. */
export function worstSurfaces(hex: string, opacity: number): { lo: string; hi: string } {
  // At the alpha painted: a byte (`withAlpha`), so 88% is 224/255.
  const alpha = Math.round(Math.min(1, Math.max(0, opacity / 100)) * 255) / 255;
  return { lo: mix(hex, "#000000", alpha), hi: mix(hex, "#FFFFFF", alpha) };
}

const reads = (ink: string, surface: Surface, ratio = BODY_CONTRAST): boolean => all(surface).every((hex) => contrast(ink, hex) >= ratio);
const filled = (surface: Surface, hex: string, alpha: number): string[] => all(surface).map((under) => mix(hex, under, alpha));

/** Light words read on `hi` (on the selected row's white lift too, unless it is backed). */
const lightReads = (hi: Surface, lifted: boolean): boolean => reads("#FFFFFF", lifted ? filled(hi, "#FFFFFF", ACTIVE_LIFT) : hi);
const darkReads = (lo: Surface): boolean => reads("#000000", lo);

const floors = new Map<string, number>();

/**
 * The lowest opacity (percent, up to 100) at which a tint keeps every word
 * at 4.5:1 over any backdrop, black, white or
 * anything between, sharp or blurred: one of black and white words reads
 * over both the darkest and the lightest it can come out as. `sharp` (the
 * blur missing, or not confirmed): denser still, until the backdrop's own
 * edges show under `PATTERN_CONTRAST`. At 100 the tint is the surface, and
 * black or white keeps 4.58:1 on any colour, so there is always one (a
 * gradient's stops are moved until there is: `gradient.ts`, `readableStops`).
 */
export function glassFloor(tint: Surface, sharp: boolean): number {
  const key = `${all(tint).join().toUpperCase()}|${sharp}`;
  const known = floors.get(key);
  if (known !== undefined) return known;
  const found = lowest(all(tint), sharp);
  floors.set(key, found);
  return found;
}

function lowest(tint: readonly string[], sharp: boolean): number {
  for (let opacity = 0; opacity < 100; opacity++) {
    const worst = tint.map((hex) => worstSurfaces(hex, opacity));
    if (!lightReads(worst.map(({ hi }) => hi), false) && !darkReads(worst.map(({ lo }) => lo))) continue;
    if (sharp && worst.some(({ hi, lo }) => contrast(hi, lo) > PATTERN_CONTRAST)) continue;
    return opacity;
  }
  return 100;
}

/** `ink` moved toward `pure` until it keeps `ratio` on `surface`, or `pure` itself. */
function deepen(ink: string, pure: string, surface: Surface, ratio: number): string {
  for (let step = 0; step <= 10; step++) {
    const tried = mix(pure, ink, step / 10);
    if (reads(tried, surface, ratio)) return tried;
  }
  return pure;
}

export interface Ink {
  /** Light words (on a dark surface), or dark ones. */
  light: boolean;
  ink: string;
  mute: string;
}

/** Judged where words have it hardest: on a field's fill, and light ones on the selected row's lift (unless it is `backed`). */
function inkOn(light: boolean, surface: Surface, backed: boolean): Ink {
  const soft = light ? INK.light : INK.dark;
  const pure = light ? "#FFFFFF" : "#000000";
  const { hex, alpha } = light ? FIELD.light : FIELD.dark;
  const field = filled(surface, hex, alpha);
  return {
    light,
    ink: deepen(soft.ink, pure, light && !backed ? filled(surface, "#FFFFFF", ACTIVE_LIFT) : field, BODY_CONTRAST),
    mute: deepen(soft.mute, pure, field, MUTE_CONTRAST),
  };
}

/**
 * The ink for words on `surface`: the soft pair that reads better, deepened
 * until it keeps 4.5:1. Where even pure white
 * or black of that side can't, the other side (which then can:
 * one of black and white always keeps 4.58:1).
 */
export function inkFor(surface: Surface): Ink {
  const onLight = hardest(surface, true);
  const onDark = hardest(surface, false);
  let light = contrast(INK.light.ink, onLight) > contrast(INK.dark.ink, onDark);
  if (!reads(light ? "#FFFFFF" : "#000000", surface)) light = !light;
  return inkOn(light, surface, light && !lightReads(surface, true));
}

/** Whether the selected row's white lift would break light words on `surface`. */
export function needsBacking(surface: Surface): boolean {
  return inkFor(surface).light && !lightReads(surface, true);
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
export function inkOver(tint: Surface, opacity: number, lean: Surface): Ink & { backing: boolean } {
  const worst = all(tint).map((hex) => worstSurfaces(hex, opacity));
  const hi = worst.map((over) => over.hi);
  const lo = worst.map((over) => over.lo);
  const lightOk = lightReads(hi, false);
  const darkOk = darkReads(lo);
  const light = lightOk && darkOk ? inkFor(lean).light : lightOk ? true : darkOk ? false : inkFor(lean).light;
  const backing = light && !lightReads(hi, true);
  return { ...inkOn(light, light ? hi : lo, backing), backing };
}
