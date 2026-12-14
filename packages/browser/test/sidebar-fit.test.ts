import { describe, expect, test } from "bun:test";
import {
  currentPillWidth,
  textWidth,
  favoriteShelf,
  fitHost,
  SPACE_TILE,
  spacesFit,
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

describe("the Spaces row (spaces-row)", () => {
  const spaces = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `s${i}` }));

  test("the current Space's label is capped at 80 px, and others are fixed 28 px tiles", () => {
    expect(currentPillWidth("A very long Space name indeed", false)).toBe(8 + 8 + 4 + 80 + 8);
    expect(currentPillWidth("Home", false)).toBeLessThan(currentPillWidth("Home", true));
    expect(SPACE_TILE).toBe(28);
    expect(textWidth("Home", 12)).toBeGreaterThanOrEqual(34);
  });

  test("the stub's row in the VM (190 px, one agent): Home playing and two more fit, no +N", () => {
    // Home's pill measured 82 px wide there.
    expect(currentPillWidth("Home", true)).toBeGreaterThanOrEqual(82);
    const fit = spacesFit(spaces(3), "s0", currentPillWidth("Home", true), 190, 4 + 5 + 4 + 28);
    expect(fit.hidden).toBe(0);
  });

  test("all fit: no +N", () => {
    const fit = spacesFit(spaces(4), "s0", 60, 190);
    expect(fit.hidden).toBe(0);
    expect(fit.shown.length).toBe(4);
  });

  test("too many: a +N, and the current Space is always shown", () => {
    const fit = spacesFit(spaces(10), "s9", currentPillWidth("Weekend cooking", false), 190);
    expect(fit.hidden).toBeGreaterThan(0);
    expect(fit.shown.map((s) => s.id)).toContain("s9");
    expect(fit.shown.length + fit.hidden).toBe(10);
    // Everything shown, and the +N, fits in the row.
    const used = currentPillWidth("Weekend cooking", false) + 4 + (fit.shown.length - 1) * 32 + 32;
    expect(used).toBeLessThanOrEqual(190 + 4);
  });
});
