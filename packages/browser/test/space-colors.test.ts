import { describe, expect, test } from "bun:test";
import { contrast, mix, over } from "../src/colour.ts";
import { DEFAULT_GLASS, floatingLook, glassLook } from "../src/glass.ts";
import { colorFor, hexRgb } from "../src/import/map.ts";
import { BLUEBERRY, PALETTE, SPACE_PALETTE, spaceInk } from "../src/palette.ts";
import { spaceMarkColor, spaceSelection } from "../src/shell/space-colors.ts";
import { themeFor } from "../src/theme.ts";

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
        for (const ground of [theme.panel, theme.panelHover, spaceSelection(theme)]) {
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
        const fill = spaceSelection(theme);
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
