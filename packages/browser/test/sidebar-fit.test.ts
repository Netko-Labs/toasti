import { describe, expect, test } from "bun:test";
import { squirclePath } from "../src/shell/Squircle.tsx";
import {
  textWidth,
  favoriteRows,
  favoriteShelf,
  fitHost,
  SHELF_COLUMNS,
  TILE_GAP,
  tileWidth,
  TRACK_ICON,
  TRACK_INSET,
  TRACK_MENU,
  TRACK_MORE,
  trackFit,
} from "../src/shell/sidebar-fit.ts";

describe("the address (address-host)", () => {
  test("a host that fits is whole", () => {
    expect(fitHost("brothnotes.org", 180)).toBe("brothnotes.org");
  });

  test("a long host is cut in its middle, its domain ending and port kept", () => {
    const shown = fitHost("kitchen-notes.very-long-archive.org", 120);
    expect(shown).toContain("…");
    expect(shown.endsWith("archive.org")).toBe(true);
    expect(shown.startsWith("kit")).toBe(true);
    expect(shown.length).toBeLessThanOrEqual(Math.floor(120 / 7.2));
    expect(fitHost("a-really-long-development-host.internal:8443", 120).endsWith(":8443")).toBe(true);
    expect(fitHost("a-really-long-development-host.internal:8443", 120).startsWith("a-r")).toBe(true);
  });
});

describe("the Favorites shelf (favorites-overflow, hit-targets)", () => {
  const pins = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i}` }));
  const ids = (rows: { id: string }[][]) => rows.map((row) => row.map((pin) => pin.id));

  test("rows of four, two at most; past eight, seven and +N", () => {
    expect(ids(favoriteShelf(pins(4), new Set()).rows)).toEqual([["p0", "p1", "p2", "p3"]]);
    expect(ids(favoriteShelf(pins(6), new Set()).rows)).toEqual([["p0", "p1", "p2", "p3"], ["p4", "p5"]]);
    const ten = favoriteShelf(pins(10), new Set());
    expect(ids(ten.rows)).toEqual([["p0", "p1", "p2", "p3"], ["p4", "p5", "p6"]]);
    expect(ten.overflow.map((pin) => pin.id)).toEqual(["p7", "p8", "p9"]);
  });

  test("a playing Favorite takes two slots, its site and its speaker", () => {
    expect(ids(favoriteShelf(pins(4), new Set(["p1"])).rows)).toEqual([["p0", "p1", "p2"], ["p3"]]);
    // Four playing: two a row, two rows.
    const all = favoriteShelf(pins(4), new Set(["p0", "p1", "p2", "p3"]));
    expect(ids(all.rows)).toEqual([["p0", "p1"], ["p2", "p3"]]);
    expect(all.overflow).toEqual([]);
  });

  test("the active Favorite stays on the shelf", () => {
    const fit = favoriteShelf(pins(12), new Set(), "p11");
    expect(fit.rows.flat().map((pin) => pin.id)).toContain("p11");
    expect(fit.overflow.map((pin) => pin.id)).not.toContain("p11");
    expect(fit.rows.flat().length + fit.overflow.length).toBe(12);
  });
});

describe("the Favorites' squircles", () => {
  test("four fill the row exactly, in whole pixels, and a wide one is two and their gap", () => {
    for (const width of [176, 230, 231, 233, 400]) {
      const tiles = [0, 1, 2, 3].map((at) => tileWidth(width, at));
      expect(tiles.reduce((sum, tile) => sum + tile, 0) + (SHELF_COLUMNS - 1) * TILE_GAP).toBe(width);
      expect(tiles.every(Number.isInteger)).toBe(true);
      expect(tileWidth(width, 1, 2)).toBe((tiles[1] as number) + (tiles[2] as number) + TILE_GAP);
    }
  });

  test("the ones past two rows keep their slots, however many", () => {
    const pins = Array.from({ length: 11 }, (_, i) => ({ id: `p${i}` }));
    expect(favoriteRows(pins, new Set(["p3"])).rows.map((row) => row.length)).toEqual([3, 3, 4, 1]);
  });

  test("the path stays in its box and eases into the sides; a small box takes a smaller corner", () => {
    const points = (path: string) => [...path.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map(([, x, y]) => [Number(x), Number(y)] as const);
    for (const [width, height, radius] of [[53, 44, 14], [112, 44, 14], [39, 44, 14], [20, 20, 40]] as const) {
      const all = points(squirclePath(width, height, radius));
      expect(all.every(([x, y]) => x >= 0 && x <= width && y >= 0 && y <= height)).toBe(true);
      expect(Math.max(...all.map(([x]) => x))).toBe(width);
      expect(Math.max(...all.map(([, y]) => y))).toBe(height);
    }
    // Each corner takes 1.53 radii of its side, where a plain arc takes one.
    expect(points(squirclePath(100, 100, 20))[0]).toEqual([69.427, 0]);
  });
});

describe("the Spaces track (SpacesWays)", () => {
  const spaces = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `s${i}` }));

  test("the three default Spaces leave room for the selected name, menu and plus", () => {
    for (const width of [192, 194]) {
      const fit = trackFit(spaces(3), "s2", width);
      expect(fit.hidden).toBe(0);
      expect(fit.currentWidth).toBeGreaterThanOrEqual(102);
      expect(2 * TRACK_INSET + fit.currentWidth + 3 * TRACK_ICON).toBeLessThanOrEqual(width);
    }
  });

  test("all fit: no +N, and room for the +", () => {
    const fit = trackFit(spaces(4), "s0", 190);
    expect(fit.hidden).toBe(0);
    expect(fit.shown.length).toBe(4);
  });

  test("the stub's track (190 px, one agent after the line): all three fit", () => {
    expect(trackFit(spaces(3), "s0", 190, 1 + 8 + TRACK_ICON).hidden).toBe(0);
  });

  test("too many: a +N, and the current Space is always shown", () => {
    const fit = trackFit(spaces(10), "s9", 190);
    expect(fit.hidden).toBeGreaterThan(0);
    expect(fit.shown.map((s) => s.id)).toContain("s9");
    expect(fit.shown.length + fit.hidden).toBe(10);
    // Everything shown, and the +N, fits in the track.
    expect(fit.currentWidth).toBe(TRACK_MENU);
    expect(2 * TRACK_INSET + (fit.shown.length - 1) * TRACK_ICON + fit.currentWidth + TRACK_MORE).toBeLessThanOrEqual(190);
  });

  test("a narrow track keeps the selected agent and its group clear of the Library", () => {
    const reserved = 9 + 2 * TRACK_ICON;
    const fit = trackFit(spaces(4), "agent", 140, reserved);
    expect(fit.hidden).toBe(4);
    expect(2 * TRACK_INSET + TRACK_MORE + reserved - TRACK_ICON + fit.currentWidth).toBeLessThanOrEqual(140);
    expect(trackFit(spaces(4), "s3", 140, 9 + TRACK_ICON).shown).toEqual([{ id: "s3" }]);
  });

  test("an active agent keeps its menu and the overflow button in the track", () => {
    const reserved = 9 + 2 * TRACK_ICON;
    const fit = trackFit(spaces(8), "agent", 192, reserved);
    expect(fit.hidden).toBeGreaterThan(0);
    expect(fit.currentWidth).toBeGreaterThanOrEqual(TRACK_MENU);
    const agents = reserved - TRACK_ICON + fit.currentWidth;
    expect(2 * TRACK_INSET + fit.shown.length * TRACK_ICON + TRACK_MORE + agents).toBeLessThanOrEqual(192);
  });
});
