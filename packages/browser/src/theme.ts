/**
 * The shell's colors: the plan's mockups (docs/plan.html), which take Dashi's
 * tokens. Kombu (`accent`) marks what Metal draws, mizu (`web`) the page.
 * The name and color are still open (decision 4), so these are the working
 * palette.
 */
import { createContext, useContext } from "react";

export interface Theme {
  dark: boolean;
  /** Behind everything: the sidebar sits on it. */
  toolbar: string;
  /** Fields and pins on the toolbar. */
  field: string;
  fieldHover: string;
  /** Raised things: the active tab, the command bar, the page's backing. */
  panel: string;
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
  toolbar: "#EEEBE4",
  field: "#E4E0D7",
  fieldHover: "#DCD8CE",
  panel: "#FFFFFF",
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
  toolbar: "#2A2A2C",
  field: "#353538",
  fieldHover: "#3E3E42",
  panel: "#1F1F21",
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

export const ThemeContext = createContext<Theme>(LIGHT);

export function useTheme(): Theme {
  return useContext(ThemeContext);
}
