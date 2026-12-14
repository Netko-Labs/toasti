import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { faviconFile, parseFaviconUrl } from "../src/favicon-files.ts";
import { contrast, mix } from "../src/glass.ts";
import { BLUEBERRY, isSpaceColor, PALETTE, spaceColor, spaceInk } from "../src/palette.ts";
import { MARKS, markOf } from "../src/shell/marks.ts";
import { DARK, LIGHT } from "../src/theme.ts";

/** An 8-bit alpha over a ground, as the eye gets it. */
const over = (color: string, ground: string): string =>
  color.length === 9 ? mix(color.slice(0, 7), ground, Number.parseInt(color.slice(7), 16) / 255) : color;

describe("Toasti's own tokens", () => {
  for (const theme of [LIGHT, DARK]) {
    const name = theme.dark ? "Dark" : "Light";
    test(`${name}: body text 4.5:1 and secondary 3:1 on every ground`, () => {
      for (const ground of [theme.toolbar, theme.field, theme.panel, theme.page, theme.card, theme.active]) {
        expect(contrast(theme.ink, ground)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(theme.mute, ground)).toBeGreaterThanOrEqual(3);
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

  test("Collie night and Flour; Toasti's own pages are true black in Dark; pop-up edges 14–18% white", () => {
    expect([DARK.toolbar, DARK.field, DARK.page, DARK.card]).toEqual(["#15191E", "#1E232A", "#000000", "#0D1015"]);
    expect([LIGHT.toolbar, LIGHT.page, LIGHT.ink]).toEqual(["#F4F3F0", "#FAF9F6", "#1B2129"]);
    const alpha = Number.parseInt(DARK.popLine.slice(7), 16) / 255;
    expect(alpha).toBeGreaterThanOrEqual(0.14);
    expect(alpha).toBeLessThanOrEqual(0.18);
    expect(over(DARK.line, DARK.toolbar)).not.toBe(DARK.toolbar);
    expect([LIGHT.accent, DARK.accentInk]).toEqual(["#2566AD", "#86B6EC"]);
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
    for (const entry of [...PALETTE, BLUEBERRY]) colors.push(entry.light, entry.dark);
    for (const color of colors) {
      const h = hue(color);
      if (h !== null) expect(h < 40 || h > 65).toBe(true);
    }
  });
});

describe("a Space's colours", () => {
  test("nine, each keeping 3:1 as an icon on the sidebar by day and by night", () => {
    expect(PALETTE.map((entry) => entry.id)).toEqual(["sky", "peppermint", "avocado", "basil", "marmalade", "jam", "fig", "crust", "pepper"]);
    for (const entry of PALETTE) {
      expect(contrast(spaceInk(entry.id, false), LIGHT.toolbar)).toBeGreaterThanOrEqual(3);
      expect(contrast(spaceInk(entry.id, true), DARK.toolbar)).toBeGreaterThanOrEqual(3);
    }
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
