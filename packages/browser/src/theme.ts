/**
 * The shell's look: Toasti's own (decided 2026-12-14, docs/decisions.md,
 * "Toasti's own look"; drawn on the high-fidelity canvas, `tasks/hifi`'s
 * `theme()` and `COLORS`). Neutral surfaces with
 * true black pages. Colour only where it counts: the
 * accent is the person's, a Space's colour shows only on
 * its own icon, Blueberry marks agents and nothing else. No yellow.
 *
 * Light or dark follows the setting (`ThemeSetting`: the desktop's, or one
 * kept). The window's background, the pinned sidebar and its floating version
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
import { over } from "./colour.ts";
import { ACTIVE_BACKING, BACKDROP, type GlassLook, INK } from "./glass.ts";
import { BLUEBERRY, legible, PALETTE, swatch } from "./palette.ts";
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
  /** The least favourable background for coloured glyphs on translucent glass. */
  glassGround?: string;
  /** Behind everything: the sidebar sits on it (glass's solid twin). */
  toolbar: string;
  /** Fields and the Favorites shelf on the sidebar. */
  field: string;
  fieldHover: string;
  /** Raised things: the command bar, menus, sheets (glass's solid twin). */
  panel: string;
  /** A hovered item, or a field, on a raised thing. */
  panelHover: string;
  /** Toasti's own pages' ground, true black in Dark. */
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
  /** The current Space's pill in the switcher: the active row's fill, opaque over the shade at the sidebar's foot. */
  activeSpace: string;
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
  /** Switches and primary buttons choose a contrasting foreground with inkOnFill. */
  accentControl: string;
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
export const SWITCH_OFF = "#808080";

/** The standard accent, danger and success colours share the palette's day and night pairs. */
const SKY = swatch("sky");
const JAM = swatch("jam");
const BASIL = swatch("basil");

/** White pages with subtle grey surfaces. */
export const LIGHT: Theme = {
  dark: false,
  glass: false,
  toolbar: "#F3F3F3",
  field: BACKDROP.light,
  fieldHover: "#DDDDDD",
  panel: "#FAFAFA",
  panelHover: "#F3F3F3",
  page: "#FFFFFF",
  card: "#FAFAFA",
  pageField: "#F3F3F3",
  pageHover: BACKDROP.light,
  pageLine: "#15151519",
  active: "#FFFFFF",
  activeSpace: "#FFFFFF",
  activeInk: INK.dark.ink,
  inset: "#F3F3F3",
  ink: INK.dark.ink,
  ink2: "#494949",
  mute: INK.dark.mute,
  off: "#ACACAC",
  line: "#1515151F",
  popLine: "#15151529",
  accent: SKY.light,
  accentControl: SKY.control,
  accentInk: SKY.light,
  accentWash: `${SKY.light}1A`,
  agent: BLUEBERRY.light,
  agentInk: BLUEBERRY.light,
  danger: JAM.light,
  dangerFill: JAM.light,
  good: BASIL.light,
  scrim: "#15151547",
  focus: SKY.light,
};

/** Toasti after dark, its own pages true black. */
export const DARK: Theme = {
  dark: true,
  glass: false,
  toolbar: "#151515",
  field: BACKDROP.dark,
  fieldHover: "#2C2C2C",
  panel: BACKDROP.dark,
  panelHover: "#2C2C2C",
  page: "#000000",
  card: "#121212",
  pageField: "#1C1C1C",
  pageHover: "#292929",
  pageLine: "#FFFFFF1A",
  active: "#353535",
  activeSpace: "#353535",
  activeInk: INK.light.ink,
  inset: "#2C2C2C",
  ink: INK.light.ink,
  ink2: "#D9D9D9",
  mute: INK.light.mute,
  off: "#737373",
  line: "#FFFFFF1F",
  popLine: "#FFFFFF2B",
  accent: SKY.light,
  accentControl: SKY.dark,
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
  activeSpace: SKY.dark,
  activeInk: "#000000",
  line: "#FFFFFF",
  popLine: "#FFFFFF",
  mute: "#E6E6E6",
};

/** The three shadows: lift (the active row, by day), pop (menus, the command bar), sheet (sheets and dialogs). */
export const SHADOW = {
  lift: "0 1 2 0 #15151514",
  pop: "0 12 32 0 #00000059",
  sheet: "0 28 72 0 #00000073",
} as const;

/**
 * What changes on the sidebar's glass (`glass.ts`), by the ink its surface
 * takes rather than by the theme: light words get light fills, dark words
 * white pills.
 */
const ON_INK: Record<"light" | "dark", Partial<Theme> & Pick<Theme, "field">> = {
  light: {
    field: "#FFFFFF14",
    fieldHover: "#FFFFFF1F",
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
    field: "#1515150F",
    fieldHover: "#1515151A",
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

/** The accent selected in Appearance. Unknown colours default to Sky. */
export interface ThemeStyle {
  accent?: string;
}

/**
 * The colors for light or dark: the plain ones (the page's), or, given a
 * surface's glass look (`glassLook`), the ones for words and fills on it:
 * its ink, its solid twin as `toolbar` and `panel`, and fills for that ink.
 * The accent has a deep fill for white labels, a text shade, and a
 * brighter control shade for buttons that can choose their label ink.
 */
export function themeFor(dark: boolean, look?: GlassLook, high = false, style: ThemeStyle = {}): Theme {
  const contrast = dark && high ? DARK_HIGH_CONTRAST : {};
  const base = dark && high ? { ...DARK, ...contrast } : dark ? DARK : LIGHT;
  const custom = style.accent && /^#[a-f0-9]{6}$/i.test(style.accent) ? style.accent : undefined;
  const accent = custom ? { light: legible(custom, "#FFFFFF", false, 4.5), dark: custom, control: custom }
    : PALETTE.find((entry) => entry.id === style.accent) ?? SKY;
  if (!look) {
    const ink = legible(dark ? accent.dark : accent.light, base.panel, dark, 4.5);
    const control = dark ? ink : legible(accent.control, base.field, false);
    return { ...base, accent: accent.light, accentControl: control, accentInk: ink, accentWash: `${ink}${dark ? "26" : "1A"}`, focus: ink };
  }
  const lightInk = look.ink.light;
  const ground = look.tint ? over(look.tint, lightInk ? "#FFFFFF" : "#000000") : look.solid;
  const ink = legible(lightInk ? accent.dark : accent.light, ground, lightInk, 4.5);
  const fills = ON_INK[lightInk ? "light" : "dark"];
  const worn: Theme = {
    ...base,
    ...fills,
    accent: accent.light,
    accentControl: lightInk ? ink : legible(accent.control, ground, false),
    accentInk: ink,
    focus: ink,
    glass: look.tint !== null,
    glassGround: look.tint ? ground : undefined,
    toolbar: look.solid,
    panel: look.solid,
    panelHover: over(fills.field, look.solid),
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
  return { ...worn, activeSpace: over(worn.active, look.foot ?? look.solid) };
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
