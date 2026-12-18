import { over } from "../colour.ts";
import { inkFor, luminance } from "../glass.ts";
import { BLUEBERRY, spaceInk } from "../palette.ts";
import type { Space } from "../state/types.ts";
import { DARK, DARK_HIGH_CONTRAST, LIGHT, type Theme } from "../theme.ts";

/** A solid selection keeps the glyph legible over both the track and the moving backdrop. */
export function spaceSelection(theme: Theme): string {
  if (theme.active === DARK_HIGH_CONTRAST.active) return theme.active;
  return luminance(theme.ink) > 0.5 ? DARK.active : LIGHT.active;
}

/** A custom tint can reverse the surface's lightness independently of the window. */
export function spaceMarkColor(
  theme: Theme,
  space: Pick<Space, "color" | "agent">,
  fill?: string,
): string {
  if (fill === DARK_HIGH_CONTRAST.active && fill === theme.active) return theme.activeInk;
  const base = theme.glassGround ?? theme.toolbar;
  const ground = fill ? over(fill, base) : base;
  const translucent = theme.glass && (!fill || fill.length === 9);
  const dark = translucent ? luminance(theme.ink) > 0.5 : inkFor(ground).light;
  const color = space.agent ? (dark ? BLUEBERRY.dark : BLUEBERRY.light) : space.color;
  return spaceInk(color, dark, ground, translucent);
}
