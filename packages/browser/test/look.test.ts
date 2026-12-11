import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { faviconFile, parseFaviconUrl } from "../src/favicon-files.ts";
import { contrast, mix } from "../src/glass.ts";
import { dotColor, isSpaceColor, PALETTE, tileColor } from "../src/palette.ts";
import { MARKS, markOf } from "../src/shell/marks.ts";
import { DARK, GLASS_FILL_CAP, LIGHT } from "../src/theme.ts";

/** An 8-bit alpha over a ground, as the eye gets it. */
const over = (color: string, ground: string): string =>
  color.length === 9 ? mix(color.slice(0, 7), ground, Number.parseInt(color.slice(7), 16) / 255) : color;

describe("the redesign's tokens", () => {
  for (const theme of [LIGHT, DARK]) {
    const name = theme.dark ? "Dark" : "Light";
    test(`${name}: body text 4.5:1 and secondary 3:1 on every ground`, () => {
      for (const ground of [theme.toolbar, theme.field, theme.panel, theme.page, theme.active]) {
        expect(contrast(theme.ink, ground)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(theme.mute, ground)).toBeGreaterThanOrEqual(3);
      }
      expect(contrast("#FFFFFF", theme.accent)).toBeGreaterThanOrEqual(4.5);
      expect(contrast("#FFFFFF", theme.agent)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(theme.accentInk, theme.panel)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(theme.agentInk, theme.panel)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(theme.focus, theme.toolbar)).toBeGreaterThanOrEqual(3);
    });
  }

  test("Dark is the graphite ramp, never brown, and pop-up edges are 14–18% white", () => {
    expect([DARK.toolbar, DARK.field, DARK.page]).toEqual(["#2C2C2E", "#3A3A3C", "#1E1E20"]);
    expect(DARK.ink).toBe("#F5F5F7");
    const alpha = Number.parseInt(DARK.popLine.slice(7), 16) / 255;
    expect(alpha).toBeGreaterThanOrEqual(0.14);
    expect(alpha).toBeLessThanOrEqual(0.18);
    expect(over(DARK.line, DARK.toolbar)).not.toBe(DARK.toolbar);
    expect(LIGHT.accent).toBe("#2566AD");
    expect(LIGHT.butter).toBe("#FFD95E");
  });
});

describe("a Space's colours", () => {
  test("white letters keep 4.5:1 on every tile, and dots 3:1 on graphite", () => {
    for (const entry of PALETTE) {
      expect(contrast("#FFFFFF", tileColor(entry.id))).toBeGreaterThanOrEqual(4.5);
      expect(contrast(dotColor(entry.id, true), "#2C2C2E")).toBeGreaterThanOrEqual(3);
      expect(contrast(dotColor(entry.id, true), GLASS_FILL_CAP)).toBeGreaterThanOrEqual(3);
    }
  });

  test("a custom colour too light for white letters is deepened", () => {
    const tile = tileColor("#F4D6DE");
    expect(contrast("#FFFFFF", tile)).toBeGreaterThanOrEqual(4.5);
    expect(isSpaceColor("#B4566C")).toBe(true);
    expect(isSpaceColor("kombu")).toBe(true);
    expect(isSpaceColor("shiso")).toBe(false);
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
