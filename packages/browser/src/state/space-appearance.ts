import { clampGrain, clampOpacity, DEFAULT_GLASS, type GlassSettings, parseGlass, readTint, wholeAngle } from "../glass.ts";
import { accentColor } from "../palette.ts";
import { themeOf } from "../themes.ts";
import { type BrowserState, DEFAULT_PREFS, type Space, type SpaceAppearance } from "./types.ts";

export type WornTheme = Required<SpaceAppearance>;

export const isAutomatic = (glass: GlassSettings): boolean => glass.tint === "auto" && glass.blend === undefined;

/** The glass and the accent a theme (its id, or `auto`) sets; the material, opacity and blur stay. */
export function wornTheme(glass: GlassSettings, theme: string): WornTheme {
  return {
    accent: themeOf(theme)?.accent ?? DEFAULT_PREFS.accent,
    glass: { ...glass, tint: readTint(theme), blend: undefined, angle: undefined, grain: undefined },
  };
}

/** Invalid overrides fall back to the browser defaults, like older profiles. */
export function parseSpaceAppearance(data: Record<string, unknown>): SpaceAppearance {
  const accent = accentColor(data.accent);
  const result: SpaceAppearance = accent ? { accent } : {};
  const glass = data.glass;
  if (typeof glass === "object" && glass !== null && "tint" in glass &&
      (glass.tint === "auto" || readTint(glass.tint) !== "auto")) {
    result.glass = parseGlass(glass);
  }
  return result;
}

/** Preview a sheet in the window, including a new or inactive Space, until Save or Cancel. */
export function spaceAppearance(state: BrowserState): Required<SpaceAppearance> {
  const space = state.overlay?.kind === "sheet"
    ? state.overlay.draft
    : state.spaces.find((entry) => entry.id === state.space);
  return {
    accent: space?.accent ?? state.prefs.accent,
    glass: state.customize === true ? state.glass : space?.glass ?? state.glass,
  };
}

/** The first local edit takes the inherited glass as its starting point. Reset resumes inheritance. */
export function changeGlass(state: BrowserState, spaceId?: string, change?: Partial<GlassSettings>): BrowserState {
  const update = (base: GlassSettings): GlassSettings => {
    const glass = { ...base, ...change };
    if (glass.opacity !== null) glass.opacity = clampOpacity(glass.opacity);
    if (glass.angle !== undefined) glass.angle = wholeAngle(glass.angle);
    if (glass.grain !== undefined) glass.grain = clampGrain(glass.grain);
    return glass;
  };
  if (spaceId === undefined) {
    if (change) return { ...state, glass: update(state.glass) };
    return { ...state, glass: DEFAULT_GLASS, prefs: { ...state.prefs, accent: withoutTheme(state.prefs.accent, state.glass) ?? DEFAULT_PREFS.accent } };
  }
  return changeSpace(state, spaceId, (space) => change
    ? { ...space, glass: update(space.glass ?? state.glass) }
    : { ...space, accent: withoutTheme(space.accent, space.glass), glass: undefined });
}

/** A theme sets the sidebar and the accent together; either can be changed after. */
export function wearTheme(state: BrowserState, theme: string, spaceId?: string): BrowserState {
  if (spaceId === undefined) {
    const { accent, glass } = wornTheme(state.glass, theme);
    return { ...state, glass, prefs: { ...state.prefs, accent } };
  }
  return changeSpace(state, spaceId, (space) => ({ ...space, ...wornTheme(space.glass ?? state.glass, theme) }));
}

/** The accent, unless it came with the theme being taken off. */
const withoutTheme = (accent: string | undefined, glass?: GlassSettings): string | undefined =>
  glass && themeOf(glass.tint)?.accent === accent ? undefined : accent;

function changeSpace(state: BrowserState, id: string, change: (space: Space) => Space): BrowserState {
  if (id !== state.space) return state;
  return { ...state, spaces: state.spaces.map((space) => (space.id === id && !space.agent ? change(space) : space)) };
}
