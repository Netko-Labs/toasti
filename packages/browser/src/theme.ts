/**
 * The shell's look: Toasti's own (decided 2026-12-14, docs/decisions.md,
 * "Toasti's own look"; drawn on the high-fidelity canvas, `tasks/hifi`'s
 * `theme()` and `COLORS`). Flour by day, Collie night after dark, with
 * optional true black pages. Colour only where it counts: the
 * accent is the person's, a Space's colour shows only on
 * its own icon, Blueberry marks agents and nothing else. No yellow.
 *
 * Light or dark follows the setting (`ThemeSetting`: the desktop's, or one
 * kept). The window's background, the floating sidebar and the command bar
 * wear the sidebar's glass as the person sets it (`glass.ts`): frosted
 * with a tint over it, or solid. The words and fills on them follow the
 * ink that surface takes, not the theme (`themeFor` with a look); the page
 * keeps the plain colors.
 *
 * The scales (`TYPE`, `SPACE`, `RADIUS`, `HEIGHT`, `SHADOW`) are the
 * canvas's: controls are pills and circles, surfaces softly rounded.
 */
import type { WindowAppearance } from "@mirinjs/metal";
import { createContext, useContext } from "react";
import { ACTIVE_BACKING, BACKDROP, type GlassLook, INK } from "./glass.ts";
import { BLUEBERRY, PALETTE, swatch } from "./palette.ts";
import type { ContrastSetting, ThemeSetting } from "./state/types.ts";

/** Type sizes: captions 12 (the least), rows 13, body 14, reading 16, sheet titles 20, sections 24, pages 32. */
export const TYPE = { caption: 12, row: 13, body: 14, reading: 16, sheet: 20, section: 24, page: 32 } as const;
/** Spacing: 4 inside a control, 8 between controls, 12 row padding, 16 between groups, 24 to 48 round a page. */
export const SPACE = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32, page: 48 } as const;
/**
 * Radii: controls (rows, fields, buttons, chips) are pills; a menu's items
 * 10; the page's frame 14; menus and popovers 16; cards 18; sheets and
 * panels 26 (docs/decisions.md, "Round controls, soft surfaces").
 */
export const RADIUS = { item: 10, frame: 14, menu: 16, card: 18, sheet: 26, chip: 999, control: 999, pill: 999 } as const;
/** Control heights: chips and icon buttons 28, rows, fields and buttons 34 to 36, page buttons 44. */
/** `menu`: a menu's item (the Menus board). */
export const HEIGHT = { menu: 30, small: 28, row: 36, large: 44 } as const;

export interface Theme {
  dark: boolean;
  /** The compositor draws the glass now, the tint laid over it. */
  glass: boolean;
  /** Behind everything: the sidebar sits on it (glass's solid twin). */
  toolbar: string;
  /** Fields and the Favorites shelf on the sidebar. */
  field: string;
  fieldHover: string;
  /** Raised things: the command bar, menus, sheets (glass's solid twin). */
  panel: string;
  /** A hovered item, or a field, on a raised thing. */
  panelHover: string;
  /** Toasti's own pages' ground, optionally true black in Dark. */
  page: string;
  /** A card on Toasti's own pages. */
  card: string;
  /** A field or a quiet button on Toasti's own pages, and hovered. */
  pageField: string;
  pageHover: string;
  /** A line on Toasti's own pages. */
  pageLine: string;
  /** The active tab and Space, on the sidebar. */
  active: string;
  /** Ink on the active row (black on high contrast's Sky). */
  activeInk: string;
  /** A field on a raised thing (the command bar's): none on glass. */
  inset: string;
  ink: string;
  /** Second ink: quieter than ink, still body text. */
  ink2: string;
  /** Secondary text, at 3:1 or better. */
  mute: string;
  /** Never text: disabled glyphs. */
  off: string;
  line: string;
  /** The hairline round pop-ups (menus, the command bar, sheets). */
  popLine: string;
  /** The accent as a fill (white on it): the person's pick. */
  accent: string;
  /** The accent as text, links, a selected icon and the focus ring. */
  accentInk: string;
  /** The accent's wash under a selected thing. */
  accentWash: string;
  /** Blueberry, the agents' colour: a fill (white on it) and its ink. */
  agent: string;
  agentInk: string;
  /** Danger as words and icons, and as a fill (white on it). */
  danger: string;
  dangerFill: string;
  /** Done: a finished download. */
  good: string;
  scrim: string;
  /** The focus ring: 2 px of the accent's ink, 2 px off the edge. */
  focus: string;
}

/** Keeps the white knob and the surrounding surface distinct in both themes. */
export const SWITCH_OFF = "#877E77";

/** The standard accent, danger and success colours share the palette's day and night pairs. */
const SKY = swatch("sky");
const JAM = swatch("jam");
const BASIL = swatch("basil");

/** Flour: Toasti by day. */
export const LIGHT: Theme = {
  dark: false,
  glass: false,
  toolbar: "#F3EEE8",
  field: BACKDROP.light,
  fieldHover: "#E0D8D0",
  panel: "#FFFEFC",
  panelHover: "#F3EEE8",
  page: "#FBF8F4",
  card: "#FFFEFC",
  pageField: "#F3EEE8",
  pageHover: BACKDROP.light,
  pageLine: "#28242119",
  active: "#FFFFFF",
  activeInk: INK.dark.ink,
  inset: "#F3EEE8",
  ink: INK.dark.ink,
  ink2: "#4D4540",
  mute: INK.dark.mute,
  off: "#AFA69E",
  line: "#2824211F",
  popLine: "#28242129",
  accent: SKY.light,
  accentInk: SKY.light,
  accentWash: `${SKY.light}1A`,
  agent: BLUEBERRY.light,
  agentInk: BLUEBERRY.light,
  danger: JAM.light,
  dangerFill: JAM.light,
  good: BASIL.light,
  scrim: "#28242147",
  focus: SKY.light,
};

/** Collie night: Toasti after dark, its own pages true black. */
export const DARK: Theme = {
  dark: true,
  glass: false,
  toolbar: "#1B1918",
  field: BACKDROP.dark,
  fieldHover: "#302C29",
  panel: BACKDROP.dark,
  panelHover: "#302C29",
  page: "#000000",
  card: "#131110",
  pageField: "#1E1B19",
  pageHover: "#2B2724",
  pageLine: "#FFF8EF1A",
  active: "#37322F",
  activeInk: INK.light.ink,
  inset: "#302C29",
  ink: INK.light.ink,
  ink2: "#DCD4CC",
  mute: INK.light.mute,
  off: "#756E68",
  line: "#FFF8EF1F",
  popLine: "#FFF8EF2B",
  accent: SKY.light,
  accentInk: SKY.dark,
  accentWash: `${SKY.dark}26`,
  agent: BLUEBERRY.light,
  agentInk: BLUEBERRY.dark,
  danger: JAM.dark,
  dangerFill: JAM.light,
  good: BASIL.dark,
  scrim: "#00000099",
  focus: SKY.dark,
};

/**
 * High contrast in Dark (Settings › Appearance, or the desktop's
 * `contrast`: `isHighContrast`, `themeFor`): a Sky night active row with
 * black words on it, white lines.
 */
export const DARK_HIGH_CONTRAST: Partial<Theme> = {
  active: SKY.dark,
  activeInk: "#000000",
  line: "#FFFFFF",
  popLine: "#FFFFFF",
  mute: "#E6E6E6",
};

/** The three shadows: lift (the active row, by day), pop (menus, the command bar), sheet (sheets and dialogs). */
export const SHADOW = {
  lift: "0 1 2 0 #28242114",
  pop: "0 12 32 0 #130F0D59",
  sheet: "0 28 72 0 #130F0D73",
} as const;

/**
 * What changes on the sidebar's glass (`glass.ts`), by the ink its surface
 * takes rather than by the theme: light words get light fills, dark words
 * white pills.
 */
const ON_INK: Record<"light" | "dark", Partial<Theme>> = {
  light: {
    field: "#FFF8EF14",
    fieldHover: "#FFF8EF1F",
    active: "#FFFFFF26",
    inset: "#00000000",
    off: DARK.off,
    line: DARK.line,
    popLine: DARK.popLine,
    accentWash: "#FFFFFF26",
    agentInk: DARK.agentInk,
    scrim: DARK.scrim,
  },
  dark: {
    field: "#2824210F",
    fieldHover: "#2824211A",
    active: "#FFFFFFE6",
    activeInk: LIGHT.activeInk,
    inset: "#00000000",
    off: LIGHT.off,
    line: LIGHT.line,
    popLine: LIGHT.popLine,
    accentWash: "#FFFFFFE6",
    agentInk: LIGHT.agentInk,
  },
};

/** What the person picks of the look in Settings › Appearance (`Prefs`): the accent, and true black pages. */
export interface ThemeStyle {
  /** A palette colour's id (`palette.ts`); Sky when unknown. */
  accent?: string;
  /** True black pages in Dark when selected, Collie night's ground when off. */
  trueBlack?: boolean;
}

/** Toasti's own pages in Dark without true black: Collie night's ground, its cards a step up. */
const DARK_PAGES: Partial<Theme> = { page: DARK.toolbar, card: DARK.field, pageField: DARK.fieldHover, pageHover: "#3A3532" };

/**
 * The colors for light or dark: the plain ones (the page's), or, given a
 * surface's glass look (`glassLook`), the ones for words and fills on it:
 * its ink, its solid twin as `toolbar` and `panel`, and fills for that ink.
 * The accent is the person's (`style.accent`): its Light colour as a fill
 * (white on it), and the twin for the ink each surface takes as words.
 */
export function themeFor(dark: boolean, look?: GlassLook, high = false, style: ThemeStyle = {}): Theme {
  const contrast = dark && high ? DARK_HIGH_CONTRAST : {};
  const base = dark && high ? { ...DARK, ...contrast } : dark ? DARK : LIGHT;
  const accent = PALETTE.find((entry) => entry.id === style.accent) ?? SKY;
  const pages = dark && style.trueBlack === false ? DARK_PAGES : {};
  if (!look) {
    const ink = dark ? accent.dark : accent.light;
    return { ...base, ...pages, accent: accent.light, accentInk: ink, accentWash: `${ink}${dark ? "26" : "1A"}`, focus: ink };
  }
  const lightInk = look.ink.light;
  const ink = lightInk ? accent.dark : accent.light;
  return {
    ...base,
    ...pages,
    ...ON_INK[lightInk ? "light" : "dark"],
    accent: accent.light,
    accentInk: ink,
    focus: ink,
    glass: look.tint !== null,
    toolbar: look.solid,
    panel: look.solid,
    ink: look.ink.ink,
    ink2: look.ink.ink,
    mute: look.ink.mute,
    // Light words on the selected row take the glass's ink, deepened for it (`inkOver`).
    ...(lightInk ? { activeInk: look.ink.ink } : {}),
    // Where the selected row's white lift would break light words over a white backdrop: a darker backing.
    ...(look.backing ? { active: ACTIVE_BACKING, activeInk: look.ink.ink } : {}),
    // The opaque high-contrast selection always takes precedence over a translucent backing.
    // White lines and light grey words are only readable where the glass takes light ink.
    ...(lightInk ? contrast : pick(contrast, ["active", "activeInk"])),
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
