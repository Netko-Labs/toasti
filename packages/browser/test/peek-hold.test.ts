/**
 * A peeking sidebar stays out while the pointer is on the window's controls
 * in it, which the platform takes the pointer over (`peek-hold.ts`).
 */
import { describe, expect, test } from "bun:test";
import { FLOAT_INSET, lightsOrigin } from "../src/shell/lights.ts";
import { lightsZone, PeekHold, ZONE_MARGIN } from "../src/shell/peek-hold.ts";
import { SIDEBAR_WIDTH } from "../src/shell/Sidebar.tsx";

const DASHI = { x: 0, y: 0, width: 76, height: 38 };
const WIDTH = 1280;

/** The pointer on the sidebar, then the hovers that end in one burst, in the order given. */
function onSidebar(): PeekHold {
  const hold = new PeekHold();
  hold.window(true);
  hold.layer(true);
  expect(hold.settle(0)).toBe("in");
  return hold;
}

describe("the peek and the lights", () => {
  test("leaving the window from round the lights holds it out, whatever order the hovers end in", () => {
    const first = onSidebar();
    first.zone(true, 10);
    first.zone(false, 20);
    first.layer(false);
    first.window(false);
    expect(first.settle(20)).toBeNull();

    const second = onSidebar();
    second.zone(true, 10);
    second.window(false);
    second.layer(false);
    second.zone(false, 20);
    expect(second.settle(20)).toBeNull();
  });

  test("back on the window off the sidebar, it goes; back on the sidebar, it stays", () => {
    const off = onSidebar();
    off.zone(true, 10);
    off.zone(false, 20);
    off.layer(false);
    off.window(false);
    expect(off.settle(20)).toBeNull();
    // Still off the window: held.
    expect(off.settle(500)).toBeNull();
    off.window(true);
    expect(off.settle(600)).toBe("out");

    const on = onSidebar();
    on.zone(true, 10);
    on.zone(false, 20);
    on.layer(false);
    on.window(false);
    expect(on.settle(20)).toBeNull();
    on.window(true);
    on.layer(true);
    expect(on.settle(600)).toBe("in");
  });

  test("leaving the sidebar any other way puts it away, as before", () => {
    // Onto the page.
    const page = onSidebar();
    page.layer(false);
    expect(page.settle(10)).toBe("out");
    // Out of the window from elsewhere on it.
    const away = onSidebar();
    away.layer(false);
    away.window(false);
    expect(away.settle(10)).toBe("out");
    // Out of the window long after passing round the lights.
    const late = onSidebar();
    late.zone(true, 10);
    late.zone(false, 20);
    late.layer(false);
    late.window(false);
    expect(late.settle(1000)).toBe("out");
  });
});

describe("the zone round the lights", () => {
  const zone = (side: "left" | "right", placed: boolean) =>
    lightsZone(DASHI, { side, placed, windowWidth: WIDTH, sidebarWidth: SIDEBAR_WIDTH });

  test("placed, it is round the lights in the pane, on either side, in the layer's own pixels", () => {
    const left = lightsOrigin(DASHI, { side: "left", floating: true, windowWidth: WIDTH, sidebarWidth: SIDEBAR_WIDTH });
    expect(left).toEqual({ x: FLOAT_INSET, y: FLOAT_INSET });
    const expected = {
      x: FLOAT_INSET - ZONE_MARGIN,
      y: FLOAT_INSET - ZONE_MARGIN,
      width: DASHI.width + 2 * ZONE_MARGIN,
      height: DASHI.height + 2 * ZONE_MARGIN,
    };
    expect(zone("left", true)).toEqual({ ...expected, x: 0, y: 0, width: expected.width + expected.x, height: expected.height + expected.y });
    // In the right sidebar's layer: round the lights at its top-right corner, the last light as far in
    // from the pane's right as the first is from its left on the left (Dashi's area is 80 px from there).
    const layer = SIDEBAR_WIDTH + 2 * FLOAT_INSET;
    const areaX = layer - FLOAT_INSET - 80;
    expect(zone("right", true)).toEqual({
      x: areaX - ZONE_MARGIN,
      y: 0,
      width: DASHI.width + 2 * ZONE_MARGIN,
      height: expected.height + expected.y,
    });
  });

  test("not placed, only where the lights are in the layer: the left side", () => {
    expect(zone("left", false)).toEqual({ x: 0, y: 0, width: DASHI.width + ZONE_MARGIN, height: DASHI.height + ZONE_MARGIN });
    expect(zone("right", false)).toBeNull();
    expect(lightsZone(null, { side: "left", placed: true, windowWidth: WIDTH, sidebarWidth: SIDEBAR_WIDTH })).toBeNull();
  });
});
