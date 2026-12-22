/**
 * What the Space switcher opens (its names, the Space menu, All Spaces) and the command bar wear
 * the Space's colour: the shade at the sidebar's foot, steadied by the plain panel so words stay
 * calm on it. Every other menu and dialog stays black and white.
 */
import { createContext, useMemo } from "react";
import { mix } from "../colour.ts";
import { type GlassLook, type GlassSettings, inkFor, needsBacking } from "../glass.ts";
import { isAutomatic } from "../state/space-appearance.ts";
import { DARK, LIGHT, type Theme, type ThemeStyle, themeFor } from "../theme.ts";

/** How much of the panel is the Space's shade, under light words and under dark ones. */
const SHADE = { light: 0.7, dark: 0.36 };

export function launcherLook(sidebar: GlassLook): GlassLook {
  const foot = sidebar.foot ?? sidebar.solid;
  const solid = sidebar.ink.light ? mix(foot, DARK.panel, SHADE.light) : mix(foot, "#FFFFFF", SHADE.dark);
  return {
    material: undefined,
    materialTint: undefined,
    tint: null,
    solid,
    ink: inkFor(solid),
    ...(needsBacking(solid) ? { backing: true } : {}),
  };
}

export interface Launcher {
  look: GlassLook;
  theme: Theme;
}

/** The panels' look for the current Space; a Space without a colour keeps the plain one. */
export function useLauncher(o: { glass: GlassSettings; sidebar: GlassLook; plain: Launcher; dark: boolean; high: boolean; style: ThemeStyle }): Launcher {
  const { glass, sidebar, plain, dark, high, style } = o;
  return useMemo(() => {
    if (isAutomatic(glass)) return plain;
    const look = launcherLook(sidebar);
    return { look, theme: themeFor(dark, look, high, style) };
  }, [glass, sidebar, plain, dark, high, style]);
}

/** The panels' colours, for the names the switcher shows over its icons. */
export const LauncherTheme = createContext<Theme>(LIGHT);
