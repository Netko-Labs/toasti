import { describe, expect, test } from "bun:test";
import { contrast, mix, over } from "../src/colour.ts";
import { DEFAULT_GLASS, floatingLook, glassLook } from "../src/glass.ts";
import { colorFor, hexRgb } from "../src/import/map.ts";
import { BLUEBERRY, PALETTE, SPACE_PALETTE, spaceInk } from "../src/palette.ts";
import { selectedLook, selectedWash } from "../src/shell/CommandBar.tsx";
import { footShade } from "../src/gradient.ts";
import { launcherLook } from "../src/shell/launcher.ts";
import { spaceMarkColor } from "../src/shell/space-colors.ts";
import { themeFor } from "../src/theme.ts";
import { THEMES } from "../src/themes.ts";

const spaces = [
  ...SPACE_PALETTE.map(({ id }) => ({ color: id })),
  { color: "#FFFFFF" },
  { color: "#000000" },
  { color: "#777777" },
  { color: BLUEBERRY.light, agent: true },
];

describe("Space colours on the shell", () => {
  test("Space imports match the icon palette independently of the window accent", () => {
    for (const entry of SPACE_PALETTE) {
      expect(colorFor(hexRgb(entry.light))).toBe(entry.id);
      const accent = PALETTE.find((item) => item.name === entry.name);
      if (!accent) throw new Error(entry.name);
      expect(entry.light).not.toBe(accent.light);
      expect(entry.dark).not.toBe(accent.dark);
    }
    expect(spaceInk("#123ABC", false, "#FFFFFF")).toBe("#123ABC");
  });

  test("the picker uses each vivid shade without dulling it for the preview or active icon", () => {
    for (const entry of SPACE_PALETTE) {
      for (const dark of [false, true]) {
        const theme = themeFor(dark, floatingLook(DEFAULT_GLASS, dark, { available: true, drawing: true }));
        const shade = dark ? entry.dark : entry.light;
        for (const ground of [theme.panel, theme.panelHover, theme.activeSpace]) {
          expect(spaceInk(entry.id, dark, ground)).toBe(shade);
          expect(contrast(shade, ground)).toBeGreaterThanOrEqual(3);
        }
      }
    }
  });

  test("the selected Space and its speaker stay legible on the track, including high contrast", () => {
    for (const dark of [false, true]) {
      for (const high of [false, true]) {
        const look = glassLook(DEFAULT_GLASS, dark, { available: true, drawing: true });
        const theme = themeFor(dark, look, high);
        const fill = theme.activeSpace;
        const ground = over(fill, over(theme.field, theme.toolbar));
        expect(contrast(theme.activeInk, ground)).toBeGreaterThanOrEqual(3);
        for (const space of spaces) {
          const ink = spaceMarkColor(theme, space, fill);
          expect(contrast(ink, ground)).toBeGreaterThanOrEqual(3);
          if (dark && high) expect(ink).toBe(theme.activeInk);
        }
      }
    }
  });

  test("the switcher and what it opens wear the Space's colour, and every word and mark reads on it", () => {
    const host = { available: true, drawing: true, untinted: true, tone: null };
    for (const tint of [...THEMES.map(({ id }) => id), ...PALETTE.map(({ id }) => id), "#FFFFFF", "#000000", "#777777"]) {
      for (const dark of [false, true]) {
        for (const high of [false, true]) {
          const glass = { ...DEFAULT_GLASS, tint };
          const sidebar = themeFor(dark, glassLook(glass, dark, host), high);
          const look = launcherLook(floatingLook(glass, dark, host));
          const panel = themeFor(dark, look, high);
          const row = selectedLook(panel, selectedWash(look, panel));
          const words = [
            [sidebar.activeInk, sidebar.activeSpace],
            [panel.ink, panel.panel],
            [panel.mute, panel.panel],
            [panel.ink, panel.panelHover],
            [panel.mute, panel.panelHover],
            [panel.accentInk, panel.panel],
            [row.ink, over(row.fill, panel.panel)],
          ] as const;
          for (const [ink, ground] of words) {
            if (contrast(ink, ground) < 4.5) throw new Error(`${tint} ${dark ? "dark" : "light"}${high ? " high" : ""}: ${ink} on ${ground} is ${contrast(ink, ground).toFixed(2)}`);
          }
          for (const space of spaces) {
            expect(contrast(spaceMarkColor(sidebar, space, sidebar.activeSpace), sidebar.activeSpace)).toBeGreaterThanOrEqual(3);
            for (const ground of [panel.panel, panel.panelHover]) expect(contrast(spaceMarkColor(panel, space, ground), ground)).toBeGreaterThanOrEqual(3);
          }
        }
      }
    }
  });

  test("the current Space's pill takes the gradient's shade at the sidebar's foot, whichever way it runs", () => {
    const [top, foot] = ["#0064B8", "#05204F"];
    expect(footShade([top, foot], 180)).toBe(foot);
    expect(footShade([top, foot], 0)).toBe(top);
    expect(footShade(["#123456"], 180)).toBe("#123456");
    const pill = (tint: string) => themeFor(true, glassLook({ ...DEFAULT_GLASS, tint }, true, { available: true, drawing: true })).activeSpace;
    expect(new Set(THEMES.map(({ id }) => pill(id))).size).toBe(THEMES.length);
  });

  test("a custom light or dark panel keeps its own icon and field colours in either app theme", () => {
    for (const dark of [false, true]) {
      for (const tint of ["#FFFFFF", "#000000"]) {
        const look = floatingLook({ ...DEFAULT_GLASS, opacity: 95, tint }, dark, { available: true, drawing: true });
        const theme = themeFor(dark, look);
        expect(theme.page).toBe(dark ? "#000000" : "#FFFFFF");
        expect(contrast(theme.ink, theme.panelHover)).toBeGreaterThanOrEqual(4.5);
        for (const entry of SPACE_PALETTE) {
          expect(spaceMarkColor(theme, { color: entry.id })).toBe(tint === "#FFFFFF" ? entry.light : entry.dark);
        }
      }
    }
  });

  test("coloured marks read over the whole range of backdrops behind a pinned sidebar", () => {
    for (const tint of ["auto", "#FFFFFF", "#000000", "#777777", ...SPACE_PALETTE.map(({ id }) => id)]) {
      for (const tone of [null, "#DECDAB"]) {
        for (const dark of [false, true]) {
          const look = glassLook({ ...DEFAULT_GLASS, tint }, dark, { available: true, drawing: true, tone });
          if (!look.tint) throw new Error("Expected frosted glass");
          const theme = themeFor(dark, look);
          for (const space of spaces) {
            const ink = spaceMarkColor(theme, space);
            const outline = spaceMarkColor(theme, space, theme.field);
            for (const value of [0, 0.25, 0.5, 0.75, 1]) {
              const surface = over(look.tint, mix("#FFFFFF", "#000000", value));
              expect(contrast(ink, surface)).toBeGreaterThanOrEqual(3);
              expect(contrast(outline, over(theme.field, surface))).toBeGreaterThanOrEqual(3);
            }
          }
        }
      }
    }
  });
});
