import { clampOpacity, DEFAULT_GLASS, type GlassSettings, parseGlass, readTint } from "../glass.ts";
import { accentColor } from "../palette.ts";
import type { BrowserState, SpaceAppearance } from "./types.ts";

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
    return glass;
  };
  if (spaceId === undefined) return { ...state, glass: change ? update(state.glass) : DEFAULT_GLASS };
  if (spaceId !== state.space) return state;
  return {
    ...state,
    spaces: state.spaces.map((space) => space.id === spaceId && !space.agent
      ? { ...space, glass: change ? update(space.glass ?? state.glass) : undefined }
      : space),
  };
}
