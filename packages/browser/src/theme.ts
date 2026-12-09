/**
 * The shell's colors: the plan's mockups (docs/plan.html), which take Dashi's
 * tokens. Kombu (`accent`) marks what Metal draws, mizu (`web`) the page.
 * The name and color are still open (decision 4), so these are the working
 * palette.
 *
 * Light or dark follows the setting (`ThemeSetting`: the desktop's, or one
 * kept). On glass (Dashi's Frost, `useWindowGlass().drawing`) the window's
 * background, the floating sidebar and the command bar are the compositor's
 * blur, and the fills on them turn translucent (`onGlass`); where there is
 * no glass those views paint `toolbar` and `panel`, the solid twins.
 */
import type { WindowAppearance } from "@mirinjs/metal";
import { createContext, useContext } from "react";
import type { ThemeSetting } from "./state/types.ts";

export interface Theme {
  dark: boolean;
  /** The compositor draws the glass now: fills on it are translucent. */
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

/** What changes on glass: the mockup's translucent fills (the window's Frost behind them). */
const ON_GLASS: Record<"light" | "dark", Partial<Theme>> = {
  light: {
    field: "#262B2812",
    fieldHover: "#262B281F",
    active: "#FFFFFFCC",
    inset: "#00000000",
    line: "#262B281F",
  },
  dark: {
    field: "#FFFFFF12",
    fieldHover: "#FFFFFF1C",
    active: "#FFFFFF21",
    inset: "#00000000",
    line: "#FFFFFF1A",
  },
};

/** The colors for light or dark, on glass or on the solid twins. */
export function themeFor(dark: boolean, onGlass: boolean): Theme {
  const base = dark ? DARK : LIGHT;
  return onGlass ? { ...base, ...ON_GLASS[dark ? "dark" : "light"], glass: true } : base;
}

/** Whether the shell is dark: the setting, or the desktop's appearance (light until it says). */
export function isDark(setting: ThemeSetting, appearance: WindowAppearance | null): boolean {
  return setting === "system" ? appearance === "dark" : setting === "dark";
}

export const ThemeContext = createContext<Theme>(LIGHT);

export function useTheme(): Theme {
  return useContext(ThemeContext);
}
