import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inkOnFill } from "../src/colour.ts";
import { faviconFile, parseFaviconUrl } from "../src/favicon-files.ts";
import { contrast, mix } from "../src/glass.ts";
import { BLUEBERRY, isSpaceColor, PALETTE, SPACE_PALETTE, spaceColor, spaceInk } from "../src/palette.ts";
import { MARKS, markOf } from "../src/shell/marks.ts";
import { parseHex, rgbToHsv } from "../src/state/pickers.ts";
import { DARK, LIGHT, SWITCH_OFF, themeFor } from "../src/theme.ts";

/** An 8-bit alpha over a ground, as the eye gets it. */
const over = (color: string, ground: string): string =>
  color.length === 9 ? mix(color.slice(0, 7), ground, Number.parseInt(color.slice(7), 16) / 255) : color;

describe("Toasti's own tokens", () => {
  for (const [name, theme] of Object.entries({ Light: LIGHT, Dark: DARK })) {
    test(`${name} keeps the switch track visible against the knob and settings surfaces`, () => {
      for (const ground of ["#FFFFFF", theme.card, theme.page, theme.pageHover, theme.pageField]) {
        expect(contrast(SWITCH_OFF, ground)).toBeGreaterThanOrEqual(3);
      }
    });
    test(`${name} keeps body and secondary text at 4.5:1 on each solid surface`, () => {
      for (const ground of [
        theme.toolbar, theme.field, theme.fieldHover, theme.active, theme.inset, theme.panel, theme.panelHover,
        theme.page, theme.card, theme.pageField, theme.pageHover,
      ]) {
        expect(contrast(theme.ink, ground)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(theme.ink2, ground)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(theme.mute, ground)).toBeGreaterThanOrEqual(4.5);
      }
      expect(contrast("#FFFFFF", theme.accent)).toBeGreaterThanOrEqual(4.5);
      expect(contrast("#FFFFFF", theme.agent)).toBeGreaterThanOrEqual(4.5);
      expect(contrast("#FFFFFF", theme.dangerFill)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(theme.accentInk, theme.panel)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(theme.agentInk, theme.panel)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(theme.danger, theme.panel)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(theme.focus, theme.toolbar)).toBeGreaterThanOrEqual(3);
    });
  }

  test("neutral greys with black and white pages and 14–18% pop-up edges", () => {
    expect([DARK.toolbar, DARK.field, DARK.page, DARK.card]).toEqual(["#151515", "#202020", "#000000", "#121212"]);
    expect([LIGHT.toolbar, LIGHT.page, LIGHT.ink]).toEqual(["#F3F3F3", "#FFFFFF", "#151515"]);
    for (const theme of [DARK, LIGHT]) {
      for (const hex of [theme.toolbar, theme.field, theme.fieldHover, theme.page, theme.card, theme.panel, theme.panelHover, theme.ink, theme.mute, theme.active]) {
        expect(hex.slice(1, 3)).toBe(hex.slice(3, 5));
        expect(hex.slice(1, 3)).toBe(hex.slice(5, 7));
      }
    }
    const alpha = Number.parseInt(DARK.popLine.slice(7), 16) / 255;
    expect(alpha).toBeGreaterThanOrEqual(0.14);
    expect(alpha).toBeLessThanOrEqual(0.18);
    expect(over(DARK.line, DARK.toolbar)).not.toBe(DARK.toolbar);
    expect(PALETTE.find((entry) => entry.id === "sky")).toMatchObject({ light: LIGHT.accent, dark: DARK.accentInk });
  });

  test("no yellow or gold anywhere in the tokens", () => {
    const hue = (hex: string): number | null => {
      const [r, g, b] = [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255) as [number, number, number];
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      if (max - min < 0.2) return null;
      const h = max === r ? ((g - b) / (max - min)) % 6 : max === g ? (b - r) / (max - min) + 2 : (r - g) / (max - min) + 4;
      return (h * 60 + 360) % 360;
    };
    const colors = [LIGHT, DARK].flatMap((theme) => Object.values(theme).filter((v): v is string => typeof v === "string"));
    for (const entry of [...PALETTE, ...SPACE_PALETTE, BLUEBERRY]) colors.push(entry.light, entry.dark);
    colors.push(...PALETTE.flatMap((entry) => [entry.control, entry.tint.light, entry.tint.dark]));
    for (const color of colors) {
      const h = hue(color);
      if (h !== null) expect(h < 40 || h > 65).toBe(true);
    }
  });
});

describe("a Space's colours", () => {
  test("ten, each keeping 3:1 as an icon on the sidebar by day and by night", () => {
    expect(PALETTE.map((entry) => entry.id)).toEqual(["sky", "peppermint", "basil", "avocado", "tangerine", "marmalade", "jam", "fig", "crust", "pepper"]);
    expect(SPACE_PALETTE.map((entry) => entry.name)).toEqual(PALETTE.map((entry) => entry.name));
    expect(SPACE_PALETTE.find((entry) => entry.id === "crust")?.name).toBe("Tangerine");
    expect(PALETTE.find((entry) => entry.id === "crust")?.name).toBe("Slate");
    for (const entry of SPACE_PALETTE) {
      expect(spaceInk(entry.id, false)).toBe(entry.light);
      expect(spaceInk(entry.id, true)).toBe(entry.dark);
      expect(contrast(entry.light, LIGHT.toolbar)).toBeGreaterThanOrEqual(3);
      expect(contrast(entry.dark, DARK.toolbar)).toBeGreaterThanOrEqual(3);
    }
  });

  test("each one as the accent: white words on its fill, its ink 4.5:1 on panels, light, dark and high contrast", () => {
    for (const entry of PALETTE) {
      for (const [dark, high] of [[false, false], [true, false], [true, true]] as const) {
        const theme = themeFor(dark, undefined, high, { accent: entry.id });
        expect(contrast("#FFFFFF", theme.accent)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(theme.accentInk, theme.panel)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(theme.focus, theme.toolbar)).toBeGreaterThanOrEqual(3);
        expect(theme.accentControl).toBe(dark ? entry.dark : entry.control);
        expect(contrast(inkOnFill(theme.accentControl), theme.accentControl)).toBeGreaterThanOrEqual(4.5);
        for (const ground of [theme.panel, theme.page, theme.field, theme.card]) {
          expect(contrast(theme.accentControl, ground)).toBeGreaterThanOrEqual(3);
        }
      }
    }
  });

  test("the accent, sidebar and icon keep their colour family in both themes", () => {
    const hsv = (hex: string) => {
      const rgb = parseHex(hex);
      if (!rgb) throw new Error(hex);
      return rgbToHsv(rgb);
    };
    for (const [index, entry] of PALETTE.entries()) {
      const icon = SPACE_PALETTE[index];
      if (!icon) throw new Error(entry.name);
      const surfaces = [entry.light, entry.dark, entry.control, entry.tint.light, entry.tint.dark];
      if (entry.id === "pepper") {
        for (const hex of surfaces) expect(hsv(hex).s).toBe(0);
        continue;
      }
      for (const hex of [...surfaces, icon.light, icon.dark]) {
        const { h, s } = hsv(hex);
        const gap = Math.abs(h - hsv(entry.light).h);
        expect(Math.min(gap, 360 - gap)).toBeLessThan(20);
        expect(s).toBeGreaterThan(0.35);
      }
    }
  });

  test("Blueberry stays the agents' own, apart from every Space colour", () => {
    expect(SPACE_PALETTE.some((entry) => entry.id === BLUEBERRY.id)).toBe(false);
    expect(isSpaceColor(BLUEBERRY.id)).toBe(false);
    const twins = [...SPACE_PALETTE, BLUEBERRY].flatMap((entry) => [entry.light, entry.dark]);
    expect(new Set(twins).size).toBe(twins.length);
  });

  test("Dashi's names load as Toasti's nearest; a custom colour too light is deepened", () => {
    expect(["kombu", "mizu", "kabocha", "ume", "sky", "#b4566c", "shiso", 3].map(spaceColor)).toEqual([
      "basil",
      "sky",
      "marmalade",
      "jam",
      "sky",
      "#B4566C",
      null,
      null,
    ]);
    expect(contrast(spaceInk("#F4D6DE", false), LIGHT.toolbar)).toBeGreaterThanOrEqual(3);
    expect(contrast(spaceInk("#202020", true), DARK.toolbar)).toBeGreaterThanOrEqual(3);
    expect(isSpaceColor("kombu")).toBe(false);
    expect(isSpaceColor("basil")).toBe(true);
    expect(isSpaceColor("red")).toBe(false);
  });
});

describe("favicons", () => {
  const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

  test("Chrome's data URL is an image's bytes; anything else is the globe", () => {
    expect(parseFaviconUrl(`data:image/png;base64,${png}`)?.extension).toBe("png");
    expect(parseFaviconUrl("https://example.com/favicon.ico")).toBeNull();
    expect(parseFaviconUrl("data:text/html;base64,PGgxPg==")).toBeNull();
    expect(parseFaviconUrl("")).toBeNull();
  });

  test("each favicon is written once, by its hash", () => {
    const folder = mkdtempSync(join(tmpdir(), "toasti-test-"));
    try {
      const url = `data:image/png;base64,${png}`;
      const path = faviconFile(url, () => folder);
      expect(path).not.toBeNull();
      expect(existsSync(path as string)).toBe(true);
      expect(readFileSync(path as string).subarray(1, 4).toString()).toBe("PNG");
      expect(faviconFile(url, () => "/nowhere")).toBe(path);
      expect(faviconFile("data:image/png;base64,", () => folder)).toBeNull();
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  test("the stub's marks are the canvas's sites, the globe for the rest", () => {
    expect(markOf("mark:tide")).toBe("tide");
    expect(markOf("mark:nope")).toBeNull();
    expect(markOf("mark:toString")).toBeNull();
    expect(markOf("data:image/png;base64,AA==")).toBeNull();
    expect(Object.keys(MARKS)).toContain("globe");
    // Bare glyphs keep 3:1 on graphite by night.
    for (const layers of Object.values(MARKS)) {
      for (const layer of layers) if (layer.light !== layer.dark) expect(contrast(layer.dark, "#2C2C2E")).toBeGreaterThanOrEqual(3);
    }
  });
});
