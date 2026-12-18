/**
 * The design review's small-window fixes (tasks/alpha/design-fixes-c.md):
 * the first run, the command bar and the new tab page fit a short or
 * narrow window, and its selected command reads in high contrast.
 */
import { describe, expect, test } from "bun:test";
import { contrast, DEFAULT_GLASS, glassLook } from "../src/glass.ts";
import { commandFit, selectedLook, selectedWash } from "../src/shell/CommandBar.tsx";
import { panelPlace } from "../src/shell/GlassPanel.tsx";
import { greetingSize, newTabFit } from "../src/shell/NewTabPage.tsx";
import { BODY, sheetFit } from "../src/shell/Welcome.tsx";
import { DARK, DARK_HIGH_CONTRAST, HEIGHT, themeFor } from "../src/theme.ts";

const SMALL = { width: 900, height: 480 };
const ROOMY = { width: 1440, height: 900 };

describe("the first run's sheet", () => {
  test("keeps its 640 × 400 body in a roomy window", () => {
    const fit = sheetFit(ROOMY, 640, true, BODY);
    expect(fit.width).toBe(640);
    expect(fit.body.height).toBe(BODY);
  });

  test("in a 480 px window its header, body and actions fit inside 16 px edges", () => {
    const fit = sheetFit(SMALL, 640, true, BODY);
    // Padding 16 + 32, the 32 px header and the 36 px actions, 12 px gaps, the border.
    const whole = 16 + 32 + 32 + 12 + fit.body.height + 12 + HEIGHT.row + 2;
    expect(whole).toBeLessThanOrEqual(SMALL.height - 32);
    expect(fit.body.height).toBeGreaterThanOrEqual(200);
  });

  test("a narrow window narrows it to 16 px from each side", () => {
    expect(sheetFit({ width: 500, height: 700 }, 640, true, BODY).width).toBe(468);
  });
});

test("compact macOS panels clear the native buttons on both sides", () => {
  const win = { width: 480, height: 370 };
  expect(commandFit(win, true).top).toBeGreaterThanOrEqual(44);
  for (const side of ["left", "right"] as const) {
    const panel = panelPlace({ side, sidebar: "pinned", windowWidth: win.width, windowHeight: win.height, mac: true });
    expect(panel.tight).toBe(true);
    expect(panel.mac).toBe(true);
    expect(panel.width + panel.offset).toBeLessThanOrEqual(win.width - 8);
  }
});

describe("the command bar", () => {
  test("80 px down and 600 wide in a roomy window", () => {
    expect(commandFit(ROOMY)).toMatchObject({ top: 80, width: 600 });
  });

  test("in a short window it starts 16 px down and its results end 16 px from the bottom", () => {
    const fit = commandFit(SMALL);
    expect(fit.top).toBe(16);
    // The field, its line, the results, the list's foot, the keys' line and foot, and the border.
    expect(fit.top + 52 + 1 + fit.results + 6 + 1 + 36 + 2).toBe(SMALL.height - 16);
  });

  test("in a narrow window it keeps 16 px each side", () => {
    expect(commandFit({ width: 500, height: 700 }).width).toBe(468);
  });
});

describe("the new tab page", () => {
  test("a 960 px window with the sidebar pinned (702 px of page): nothing wider than the page", () => {
    const fit = newTabFit({ width: 702, height: 700 });
    expect(fit.column).toBe(654);
    expect(fit.columns).toBe(8);
    expect(fit.stacked).toBe(false);
    expect(newTabFit({ width: 1400, height: 700 }).column).toBe(680);
  });

  test("the Mac greeting leaves room for Tostada as the sidebar takes more of the window", () => {
    expect(greetingSize(680, true, true)).toBe(36);
    expect(greetingSize(360, true, true) * 8 + 76 + 18).toBeLessThanOrEqual(360);
    expect(greetingSize(360, false, true)).toBe(36);
    expect(greetingSize(174, false, true)).toBe(22);
    expect(greetingSize(680, true, false)).toBe(40);
  });

  test("a 480 px window with a pinned sidebar keeps room between site tiles", () => {
    const fit = newTabFit({ width: 222, height: 354 });
    expect(fit.columns).toBe(2);
    expect(fit.columns * 68 + (fit.columns - 1) * 8).toBeLessThanOrEqual(fit.column);
  });

  test("narrow: the plates in two rows of four, lists stacked", () => {
    const fit = newTabFit({ width: 460, height: 700 });
    expect(fit.columns).toBe(4);
    expect(fit.stacked).toBe(true);
  });

  test("short: the top gap shrinks to 56 px", () => {
    expect(newTabFit({ width: 700, height: 480 }).top).toBe(56);
    expect(newTabFit({ width: 700, height: 800 }).top).toBe(104);
  });
});

describe("contrast", () => {
  test("high contrast's selected command is the theme's active row: Sky night, black words (7:1 or better)", () => {
    const raised = glassLook(DEFAULT_GLASS, true, { available: true, drawing: true, untinted: false, tone: null });
    for (const theme of [themeFor(true, undefined, true), themeFor(true, raised, true)]) {
      const chosen = selectedLook(theme, theme.accentWash);
      expect(chosen).toEqual({ fill: DARK_HIGH_CONTRAST.active ?? "", ink: "#000000" });
      expect(contrast(chosen.ink, chosen.fill)).toBeGreaterThanOrEqual(7);
    }
    // Without high contrast: the wash, with the active row's ink.
    expect(selectedLook(themeFor(true), "#123456")).toEqual({ fill: "#123456", ink: DARK.activeInk });
  });
});

describe("the command bar's selected row", () => {
  test("both panels tint their selection with the chosen accent", () => {
    const light = glassLook(DEFAULT_GLASS, false, { available: false, drawing: false, untinted: false, tone: null });
    const theme = themeFor(false, light, false, { accent: "marmalade" });
    expect(light.ink.light).toBe(false);
    expect(selectedWash(light, theme)).toBe(`${theme.accent}1A`);
    const dark = glassLook(DEFAULT_GLASS, true, { available: false, drawing: false, untinted: false, tone: null });
    const darkTheme = themeFor(true, dark, false, { accent: "marmalade" });
    expect(dark.ink.light).toBe(true);
    expect(selectedWash(dark, darkTheme)).toBe(`${darkTheme.accentInk}26`);
    expect(selectedWash({ ...dark, backing: true }, darkTheme)).toBe(darkTheme.active);
  });
});
