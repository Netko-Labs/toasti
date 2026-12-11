/**
 * The shell's look: the redesign (decided 2026-12-10, docs/decisions.md;
 * drawn on the experience canvas, https://claude.ai/artifact/QHDZkusMhBVJi5umHCHoBM,
 * `Win`, `Brand`, `Favicon`). Toasti blue is the one accent, with butter;
 * Light is warm neutrals, Dark the neutral graphite ramp (never brown);
 * shiso marks agents and nothing else.
 *
 * Light or dark follows the setting (`ThemeSetting`: the desktop's, or one
 * kept). The window's background, the floating sidebar and the command bar
 * wear the sidebar's glass as the person sets it (`glass.ts`): frosted on
 * Dashi's Frost with a tint over it, or solid. The words and fills on them
 * follow the ink that surface takes, not the theme (`themeFor` with a
 * look); the page keeps the plain colors.
 *
 * The scales (`TYPE`, `SPACE`, `RADIUS`, `HEIGHT`, `SHADOW`) are the
 * canvas's: nothing is drawn at a size outside them.
 */
import type { WindowAppearance } from "@mirinjs/metal";
import { createContext, useContext } from "react";
import type { GlassLook } from "./glass.ts";
import type { ContrastSetting, ThemeSetting } from "./state/types.ts";

/** Type sizes: captions 12 (the least), rows 13, body 14, reading 16, sheet titles 20, sections 24, pages 32. */
export const TYPE = { caption: 12, row: 13, body: 14, reading: 16, sheet: 20, section: 24, page: 32 } as const;
/** Spacing: 4 inside a control, 8 between controls, 12 row padding, 16 between groups, 24 to 48 round a page. */
export const SPACE = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32, page: 48 } as const;
/** Radii: chips and letter tiles 6, controls and rows 8, cards and popovers 12, sheets 16, pills 999. */
export const RADIUS = { chip: 6, control: 8, card: 12, sheet: 16, pill: 999 } as const;
/** Control heights: chips and icon buttons 28, rows, fields and buttons 36, page buttons 44. */
export const HEIGHT = { small: 28, row: 36, large: 44 } as const;
/** The squircle behind an icon: 28% of its side. */
export const squircle = (side: number): number => Math.round(side * 0.28);

export interface Theme {
  dark: boolean;
  /** The compositor draws the glass now, the tint laid over it. */
  glass: boolean;
  /** Behind everything: the sidebar sits on it (glass's solid twin). */
  toolbar: string;
  /** Fields and pins on the toolbar. */
  field: string;
  fieldHover: string;
  /** Raised things: the command bar, menus, sheets (glass's solid twin). */
  panel: string;
  /** The page's own ground, where Chrome hasn't drawn (an empty Space). */
  page: string;
  /** The active tab and Space, on the sidebar. */
  active: string;
  /** Ink on the active row. */
  activeInk: string;
  /**
   * The selection's 2 px inner outline: high contrast's yellow, so selection
   * is never black words on colour; none otherwise.
   */
  activeRing: string | undefined;
  /** A field on a raised thing (the command bar's): none on glass. */
  inset: string;
  ink: string;
  /** Second ink: quieter than ink, still body text. */
  ink2: string;
  /** Secondary text, at 3:1 or better. */
  mute: string;
  /** Never text: disabled glyphs, off tracks. */
  off: string;
  line: string;
  /** The hairline round pop-ups (menus, the command bar, sheets): 14–18% white in Dark. */
  popLine: string;
  /** Toasti blue: the one accent, as a fill (white on it). */
  accent: string;
  /** The accent as text, links and the focus ring. */
  accentInk: string;
  /** The accent's wash under a selected row. */
  accentWash: string;
  /**
   * The ground under a small accent-ink cue (the speaker on a playing tab,
   * a Favorite or a Space; "2 more" over now playing): on glass it is solid
   * (graphite under light words), so the cue keeps its contrast whatever
   * the backdrop does.
   */
  cue: string;
  /** Butter: highlights, a finished download; art only in Dark. */
  butter: string;
  /** Shiso, the agents' colour: a fill (white on it) and its ink. */
  agent: string;
  agentInk: string;
  /** Mizu: a site's or a Space's tint, never the accent. */
  web: string;
  danger: string;
  scrim: string;
  /** The focus ring: 2 px of the accent's ink, 2 px off the edge. */
  focus: string;
}

export const LIGHT: Theme = {
  dark: false,
  glass: false,
  toolbar: "#F3EDE4",
  field: "#EAE1D5",
  fieldHover: "#E2D8CB",
  panel: "#FFFFFF",
  page: "#FBF7F1",
  active: "#FFFFFF",
  activeInk: "#2A1E17",
  activeRing: undefined,
  inset: "#FFFFFF",
  ink: "#2A1E17",
  ink2: "#4A3D34",
  mute: "#6B5B4F",
  off: "#8F8174",
  line: "#E2D8CB",
  popLine: "#E2D8CB",
  accent: "#2566AD",
  accentInk: "#2566AD",
  accentWash: "#2566AD1F",
  cue: "#2566AD1F",
  butter: "#FFD95E",
  agent: "#6E56CF",
  agentInk: "#6E56CF",
  web: "#3D7AB0",
  danger: "#B23A44",
  scrim: "#0000002E",
  focus: "#2566AD",
};

export const DARK: Theme = {
  dark: true,
  glass: false,
  toolbar: "#2C2C2E",
  field: "#3A3A3C",
  fieldHover: "#444446",
  panel: "#2C2C2E",
  page: "#1E1E20",
  active: "#1E1E20",
  activeInk: "#F5F5F7",
  activeRing: undefined,
  inset: "#1E1E20",
  ink: "#F5F5F7",
  ink2: "#D1D1D6",
  mute: "#AEAEB2",
  off: "#8E8E93",
  line: "#FFFFFF1C",
  popLine: "#FFFFFF2B",
  accent: "#2E6BAA",
  accentInk: "#8CC4F2",
  accentWash: "#8CC4F22E",
  cue: "#8CC4F22E",
  butter: "#FFD95E",
  agent: "#6E56CF",
  agentInk: "#A898F0",
  web: "#8CC4F2",
  danger: "#B23A44",
  scrim: "#00000059",
  focus: "#8CC4F2",
};

/** The graphite ramp, deepest first (Dark's grounds). */
export const GRAPHITE = ["#161617", "#1E1E20", "#242426", "#2C2C2E", "#3A3A3C"] as const;

/**
 * High contrast in Dark (decided extra; the design picks of 2026-12-11,
 * `hc-selection`): the active row and the cards on graphite with light
 * words, the selection marked by a 2 px yellow inner outline (never black
 * words on colour), white lines (Settings › Appearance, or the desktop's
 * `contrast`: `isHighContrast`, `themeFor`).
 */
export const DARK_HIGH_CONTRAST: Partial<Theme> = {
  active: "#2C2C2E",
  activeInk: "#F5F5F7",
  activeRing: "#FFD95E",
  line: "#FFFFFF",
  popLine: "#FFFFFF",
  mute: "#E6E6E6",
};

/** The three shadows: lift (the active row), pop (menus, the command bar), sheet (sheets and dialogs). */
export const SHADOW = {
  lift: "0 1 2 0 #0000000F",
  pop: "0 10 30 0 #00000029",
  sheet: "0 24 60 0 #00000047",
} as const;

/**
 * The brightest fill under light words on glass (the design picks of
 * 2026-12-11, `glass-contrast`): the compositor's glass can come out far
 * lighter than the ink was chosen for (a bright wallpaper under a graphite
 * frost reads #6E6C6D), and a white wash on it took the selected tab to
 * 3.46:1. So the fills under light words are solid graphite, never washes,
 * capped here: #F5F5F7 keeps 6.7:1 on it whatever is behind the window.
 */
export const GLASS_FILL_CAP = "#565658";

/**
 * What changes on the sidebar's glass (`glass.ts`), by the ink its surface
 * takes rather than by the theme: light words get solid graphite fills (up
 * to `GLASS_FILL_CAP`), dark words white pills, as the glass mockup draws them.
 */
const ON_INK: Record<"light" | "dark", Partial<Theme>> = {
  light: {
    field: "#4A4A4C",
    fieldHover: "#505052",
    active: GLASS_FILL_CAP,
    activeInk: "#F5F5F7",
    inset: "#00000000",
    line: "#FFFFFF1A",
    popLine: "#FFFFFF2B",
    accentWash: "#3E4D5E",
    cue: "#2C2C2E",
    accentInk: "#8CC4F2",
    agentInk: "#A898F0",
    focus: "#8CC4F2",
    scrim: "#00000059",
  },
  dark: {
    field: "#2A1E170F",
    fieldHover: "#2A1E171A",
    active: "#FFFFFFE6",
    activeInk: "#2A1E17",
    inset: "#00000000",
    line: "#2A1E171A",
    popLine: "#2A1E1724",
    accentWash: "#FFFFFFE6",
    cue: "#FFFFFFE6",
    accentInk: "#2566AD",
    agentInk: "#6E56CF",
    focus: "#2566AD",
  },
};

/**
 * The colors for light or dark: the plain ones (the page's), or, given a
 * surface's glass look (`glassLook`), the ones for words and fills on it:
 * its ink, its solid twin as `toolbar` and `panel`, and fills for that ink.
 */
export function themeFor(dark: boolean, look?: GlassLook, high = false): Theme {
  const contrast = dark && high ? DARK_HIGH_CONTRAST : {};
  const base = dark && high ? { ...DARK, ...contrast } : dark ? DARK : LIGHT;
  if (!look) return base;
  return {
    ...base,
    ...ON_INK[look.ink.light ? "light" : "dark"],
    glass: look.tint !== null,
    toolbar: look.solid,
    panel: look.solid,
    ink: look.ink.ink,
    ink2: look.ink.ink,
    mute: look.ink.mute,
    // On glass that takes light words, all of it; on glass that takes dark
    // words, only the yellow row: white lines and light grey would vanish.
    ...(look.ink.light ? contrast : pick(contrast, ["activeRing"])),
  };
}

const pick = (theme: Partial<Theme>, keys: (keyof Theme)[]): Partial<Theme> =>
  Object.fromEntries(keys.filter((key) => key in theme).map((key) => [key, theme[key]]));

/** Whether high contrast is on: the setting, or the desktop's (standard until it says). */
export function isHighContrast(setting: ContrastSetting, desktop: boolean | null): boolean {
  return setting === "system" ? desktop === true : setting === "high";
}

/** Whether the shell is dark: the setting, or the desktop's appearance (light until it says). */
export function isDark(setting: ThemeSetting, appearance: WindowAppearance | null): boolean {
  return setting === "system" ? appearance === "dark" : setting === "dark";
}

export const ThemeContext = createContext<Theme>(LIGHT);

export function useTheme(): Theme {
  return useContext(ThemeContext);
}
