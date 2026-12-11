import { describe, expect, test } from "bun:test";
import {
  currentPillWidth,
  textWidth,
  favoriteSlots,
  fitHost,
  PLAYING_FAVORITE_MIN,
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

describe("the Favorites (favorites-overflow, hit-targets)", () => {
  const pins = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i}` }));
  const ids = (list: { id: string }[]) => list.map((pin) => pin.id);

  test("four fit in four slots; past four, three and +N", () => {
    expect(ids(favoriteSlots(pins(4), new Set(), 222).shown)).toEqual(["p0", "p1", "p2", "p3"]);
    const eight = favoriteSlots(pins(8), new Set(), 222);
    expect(ids(eight.shown)).toEqual(["p0", "p1", "p2"]);
    expect(ids(eight.overflow)).toEqual(["p3", "p4", "p5", "p6", "p7"]);
  });

  test("a playing Favorite takes a wider tile, and another goes behind +N if the row can't hold them", () => {
    expect(PLAYING_FAVORITE_MIN).toBeGreaterThanOrEqual(2 * 28);
    // The sidebar's row is 230 px inside its 10 px padding.
    expect(ids(favoriteSlots(pins(4), new Set(["p0", "p1"]), 230).shown)).toEqual(["p0", "p1", "p2", "p3"]);
    const fit = favoriteSlots(pins(4), new Set(["p1", "p2", "p3"]), 230);
    expect(ids(fit.shown)).toEqual(["p1", "p2"]);
    expect(ids(fit.overflow)).toEqual(["p0", "p3"]);
    const all = favoriteSlots(pins(4), new Set(["p0", "p1", "p2", "p3"]), 230);
    expect(all.shown.length + all.overflow.length).toBe(4);
    expect(all.shown.length).toBe(2);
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
