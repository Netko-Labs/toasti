/**
 * The shell's colors: the plan's mockups (docs/plan.html), which take Dashi's
 * tokens. Kombu (`accent`) marks what Metal draws, mizu (`web`) the page.
 * The name and color are still open (decision 4), so these are the working
 * palette.
 *
 * Light or dark follows the setting (`ThemeSetting`: the desktop's, or one
 * kept). The window's background, the floating sidebar and the command bar
 * wear the sidebar's glass as the person sets it (`glass.ts`): frosted on
 * Dashi's Frost with a tint over it, or solid. The words and fills on them
 * follow the ink that surface takes, not the theme (`themeFor` with a
 * look); the page keeps the plain colors.
 */
import type { WindowAppearance } from "@mirinjs/metal";
import { createContext, useContext } from "react";
import type { GlassLook } from "./glass.ts";
import type { ThemeSetting } from "./state/types.ts";

export interface Theme {
  dark: boolean;
  /** The compositor draws the glass now, the tint laid over it. */
  glass: boolean;
  /** Behind everything: the sidebar sits on it (glass's solid twin). */
  toolbar: string;
  /** Fields and pins on the toolbar. */
  field: string;
  fieldHover: string;
  /** Raised things: the command bar, the page's backing (glass's solid twin). */
  panel: string;
  /** The active tab and Space, on the sidebar. */
  active: string;
  /** A field on a raised thing (the command bar's): none on glass. */
  inset: string;
  ink: string;
  mute: string;
  line: string;
  accent: string;
  accentInk: string;
  accentWash: string;
  web: string;
  ume: string;
  broth: string;
  scrim: string;
}

export const LIGHT: Theme = {
  dark: false,
  glass: false,
  toolbar: "#EEEBE4",
  field: "#E4E0D7",
  fieldHover: "#DCD8CE",
  panel: "#FFFFFF",
  active: "#FFFFFF",
  inset: "#FFFFFF",
  ink: "#262B28",
  mute: "#62665F",
  line: "#D9D5CC",
  accent: "#4A9A7E",
  accentInk: "#2F6E5A",
  accentWash: "#E4F2EC",
  web: "#3D7AB0",
  ume: "#D0596F",
  broth: "#E5B13F",
  scrim: "#0000002E",
};

export const DARK: Theme = {
  dark: true,
  glass: false,
  toolbar: "#2A2A2C",
  field: "#353538",
  fieldHover: "#3E3E42",
  panel: "#1F1F21",
  active: "#1F1F21",
  inset: "#1F1F21",
  ink: "#E6E6E8",
  mute: "#9C9CA2",
  line: "#FFFFFF1C",
  accent: "#6CC2A2",
  accentInk: "#7FD1B2",
  accentWash: "#13291F",
  web: "#6FA3D6",
  ume: "#D0596F",
  broth: "#E5B13F",
  scrim: "#00000059",
};

/**
 * What changes on the sidebar's glass (`glass.ts`), by the ink its surface
 * takes rather than by the theme: light words get light fills, dark words
 * white pills, as the glass mockup draws them.
 */
const ON_INK: Record<"light" | "dark", Partial<Theme>> = {
  light: {
    field: "#FFFFFF14",
    fieldHover: "#FFFFFF1F",
    active: "#FFFFFF24",
    inset: "#00000000",
    line: "#FFFFFF1A",
    accentWash: "#FFFFFF24",
    scrim: "#00000059",
  },
  dark: {
    field: "#0000000F",
    fieldHover: "#0000001A",
    active: "#FFFFFFD9",
    inset: "#00000000",
    line: "#0000001A",
    accentWash: "#FFFFFFD9",
  },
};

/**
 * The colors for light or dark: the plain ones (the page's), or, given a
 * surface's glass look (`glassLook`), the ones for words and fills on it:
 * its ink, its solid twin as `toolbar` and `panel`, and fills for that ink.
 */
export function themeFor(dark: boolean, look?: GlassLook): Theme {
  const base = dark ? DARK : LIGHT;
  if (!look) return base;
  return {
    ...base,
    ...ON_INK[look.ink.light ? "light" : "dark"],
    glass: look.tint !== null,
    toolbar: look.solid,
    panel: look.solid,
    ink: look.ink.ink,
    mute: look.ink.mute,
  };
}

/** Whether the shell is dark: the setting, or the desktop's appearance (light until it says). */
export function isDark(setting: ThemeSetting, appearance: WindowAppearance | null): boolean {
  return setting === "system" ? appearance === "dark" : setting === "dark";
}

export const ThemeContext = createContext<Theme>(LIGHT);

export function useTheme(): Theme {
  return useContext(ThemeContext);
}
