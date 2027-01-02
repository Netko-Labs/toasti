import { describe, expect, test } from "bun:test";
import type { SelectItem } from "../src/bridge/protocol.ts";
import { listHeight, menuHeight } from "../src/shell/popup-parts.tsx";
import { menuEntries } from "../src/state/menus.ts";
import { EDGE, placePopup, point } from "../src/state/place.ts";

const menu = { width: 248, height: 351 };
const inside = (at: { left: number; top: number; width: number; height: number }, w: { width: number; height: number }) =>
  at.left >= EDGE && at.top >= EDGE && at.left + at.width <= w.width - EDGE && at.top + at.height <= w.height - EDGE;

describe("one placing function for every popup", () => {
  const window = { width: 1646, height: 930 };

  test("H4: at every edge and corner the whole menu stays in the window, flipping before it slides", () => {
    for (const [x, y] of [[264, 22], [1624, 22], [1633, 465], [1624, 908], [823, 917], [264, 908], [823, 13], [255, 465]] as const) {
      const at = placePopup(point(x, y), menu, window);
      expect(inside(at, window)).toBe(true);
      expect(at.height).toBe(351);
    }
    // Bottom right: it opens up and to the left of the pointer, its corner at the pointer, as a desktop menu does.
    expect(placePopup(point(1624, 908), menu, window)).toMatchObject({ left: 1624 - 248, top: 908 - 351, flipped: true });
    // Room under and to the right: at the pointer.
    expect(placePopup(point(600, 300), menu, window)).toMatchObject({ left: 600, top: 300, flipped: false });
  });

  test("H4: a small window keeps it reachable, scrolling what doesn't fit; a new window size places it again", () => {
    const small = { width: 640, height: 360 };
    for (const [x, y] of [[268, 25], [619, 21], [618, 340], [267, 339], [431, 159]] as const) {
      const at = placePopup(point(x, y), menu, small);
      expect(inside(at, small)).toBe(true);
      expect(at.scrolls).toBe(at.height < 351);
    }
    // Maximized at (2190,1212), then the window restored: the same request is placed inside the new window.
    const big = placePopup(point(2190, 1212), menu, { width: 2560, height: 1400 });
    expect(big).toMatchObject({ left: 2190, top: 1212 - 351 });
    expect(inside(placePopup(point(2190, 1212), menu, window), window)).toBe(true);
  });

  test("H5: a long list under a field takes the roomier side and scrolls; a short one flips above at the bottom", () => {
    const field = { x: 290, y: 165, width: 170, height: 28 };
    const long = placePopup(field, { width: 170, height: 2414 }, window, { gap: 2 });
    expect(long).toMatchObject({ top: 165 + 28 + 2, scrolls: true, flipped: false });
    expect(long.top + long.height).toBe(930 - EDGE);
    const nearBottom = { x: 1500, y: 889, width: 120, height: 28 };
    const short = placePopup(nearBottom, { width: 160, height: 134 }, window, { gap: 2 });
    expect(short).toMatchObject({ top: 889 - 2 - 134, scrolls: false, flipped: true });
    // A field near the right edge: the list lines up with the field's right edge.
    expect(short.left).toBe(1500 + 120 - 160);
  });

  test("a submenu opens beside its row, before it when the window ends", () => {
    const row = { x: 1300, y: 400, width: 248, height: 30 };
    expect(placePopup(row, { width: 240, height: 200 }, window, { side: "beside" })).toMatchObject({ left: 1548 - 248 - 240, flipped: true });
    expect(placePopup({ ...row, x: 300 }, { width: 240, height: 200 }, window, { side: "beside" })).toMatchObject({ left: 548, top: 400, flipped: false });
  });

  test("its height before it is measured counts rows, lines and the zoom row", () => {
    const entries = menuEntries(
      [{ id: "back", label: "Back", enabled: false }, { separator: true }, { id: "reload", label: "Reload", enabled: true }],
      "linux",
      { page: "https://a.test/", zoom: true, link: "", spaces: false, split: false },
    );
    const rows = entries.filter((e) => e.kind !== "line" && e.kind !== "zoom").length;
    const lines = entries.filter((e) => e.kind === "line").length;
    expect(menuHeight(entries)).toBe(14 + rows * 30 + lines * 11 + (entries.some((e) => e.kind === "zoom") ? 34 : 0));
    const items: SelectItem[] = Array.from({ length: 80 }, (_, i) => ({ label: `${i}`, kind: "option", enabled: true, checked: false }));
    expect(listHeight(items)).toBe(14 + 80 * 30);
  });
});
