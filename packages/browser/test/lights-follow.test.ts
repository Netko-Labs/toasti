/**
 * The window's controls follow the sidebar where the platform places them
 * (`lights.ts`, `window-lights.ts`), and the sidebar sits on either side.
 */
import { describe, expect, test } from "bun:test";
import {
  FLOAT_INSET,
  LIGHTS_GAP,
  LIGHTS_LEFT,
  LIGHTS_SPAN,
  lightsAtEnd,
  lightsOrigin,
  lightsReserve,
  macReserve,
  ROW,
  sidebarFrame,
} from "../src/shell/lights.ts";
import { MIN_SIDEBAR_WIDTH, SIDEBAR_WIDTH } from "../src/state/sidebar-width.ts";
import { lightsState } from "../src/shell/window-lights.ts";
import { commandItems } from "../src/state/commands.ts";
import { reduce } from "../src/state/reduce.ts";
import { settingsSections } from "../src/state/settings-page.ts";
import { stubState } from "../src/state/stub.ts";

/** What Dashi reports: the lights' area with its margins (dashi-comp, `CONTROLS`), and where v6 put them. */
const DASHI = { x: 0, y: 0, width: 76, height: 38 };
const WIDTH = 1280;
const at = (side: "left" | "right", floating: boolean) =>
  lightsOrigin(DASHI, { side, floating, windowWidth: WIDTH, sidebarWidth: SIDEBAR_WIDTH });

describe("the lights follow the sidebar's first row", () => {
  test("AppKit reports just the button row: centred on the first row, as far from the side as from the top", () => {
    const buttons = { x: 9, y: 9, width: 60, height: 14 };
    const layout = { windowWidth: WIDTH, sidebarWidth: SIDEBAR_WIDTH, mac: true };
    for (const floating of [false, true]) {
      const inset = floating ? FLOAT_INSET : 0;
      const left = lightsOrigin(buttons, { ...layout, side: "left", floating });
      const right = lightsOrigin(buttons, { ...layout, side: "right", floating });
      expect(left).toEqual({ x: 15 + inset, y: 15 + inset });
      expect(right).toEqual({ x: WIDTH - 15 - inset - buttons.width, y: 15 + inset });
      const { padTop } = sidebarFrame(null, floating);
      expect((left?.y ?? 0) + buttons.height / 2).toBe(inset + padTop + ROW / 2);
    }
  });

  test("the first row keeps room for the Mac's buttons, and the narrowest sidebar still fits its own", () => {
    const buttons = { x: 9, y: 9, width: 60, height: 14 };
    const rowStart = 12;
    expect(rowStart + macReserve(buttons, rowStart, 8)).toBe(15 + buttons.width + 8);
    expect(rowStart + macReserve(buttons, rowStart, 4) + 4 * 26).toBeLessThanOrEqual(MIN_SIDEBAR_WIDTH - 10);
  });

  test("pinned on the left, they stay where they always were", () => {
    expect(at("left", false)).toEqual({ x: 0, y: 0 });
    // And the sidebar's first row is laid out as before.
    expect(sidebarFrame(DASHI, false, true)).toEqual(sidebarFrame(DASHI, false));
  });

  test("pinned on the right, they end that sidebar's first row, in the window's top-right corner", () => {
    // Dashi's area keeps 14 px before the first light and 10 px after the last: placed by the lights.
    expect(at("right", false)).toEqual({ x: WIDTH - 80, y: 0 });
    // The last light as far in from the right edge as the first is from the left one on the left.
    const left = at("left", false);
    const right = at("right", false);
    expect(WIDTH - ((right?.x ?? 0) + LIGHTS_LEFT + LIGHTS_SPAN)).toBe((left?.x ?? 0) + LIGHTS_LEFT);
    expect(right?.y).toBe(left?.y ?? -1);
  });

  for (const side of ["left", "right"] as const) {
    test(`floating out on the ${side}, they sit in the pane as the pinned ones sit in the window`, () => {
      const origin = at(side, true);
      const pane = side === "left" ? FLOAT_INSET : WIDTH - FLOAT_INSET - 80;
      expect(origin).toEqual({ x: pane, y: FLOAT_INSET });
      const frame = sidebarFrame(DASHI, true, true);
      expect(frame).toMatchObject({ top: FLOAT_INSET, left: FLOAT_INSET });
      // Centred on the row of icons.
      expect(frame.top + frame.padTop + ROW / 2).toBe((origin?.y ?? 0) + DASHI.height / 2);
      if (side === "left") {
        // The first light where the row's content starts.
        expect((origin?.x ?? 0) + LIGHTS_LEFT).toBe(frame.left + frame.padX);
      } else {
        // The last light where the row's content ends.
        expect((origin?.x ?? 0) + LIGHTS_LEFT + LIGHTS_SPAN).toBe(WIDTH - frame.left - frame.padX);
      }
    });
  }

  test("on the right where they're placed, the row ends with them, after the page buttons", () => {
    expect(lightsAtEnd("right", true)).toBe(true);
    expect(lightsAtEnd("left", true)).toBe(false);
    // Not placed: today's row, the room at its start.
    expect(lightsAtEnd("right", false)).toBe(false);
  });

  test("no place before the window's width is known", () => {
    expect(lightsOrigin(DASHI, { side: "right", floating: false, windowWidth: 0, sidebarWidth: SIDEBAR_WIDTH })).toBeNull();
  });

  test("placed, the row keeps room for the lights wherever they were reported", () => {
    const moved = { ...DASHI, x: WIDTH - SIDEBAR_WIDTH };
    expect(lightsReserve(moved, WIDTH - SIDEBAR_WIDTH + 14, true)).toBe(DASHI.width - LIGHTS_LEFT + LIGHTS_GAP);
    // Not placed: today's room past the lights at the top-left.
    expect(lightsReserve(DASHI, 14, false)).toBe(DASHI.width - 14 + LIGHTS_GAP);
    expect(lightsReserve(null, 14, true)).toBe(0);
  });
});

describe("when the lights show and where", () => {
  const input = {
    mode: "pinned" as const,
    side: "right" as const,
    floating: false,
    filled: false,
    windowWidth: WIDTH,
    sidebarWidth: SIDEBAR_WIDTH,
    slideMs: 180,
  };
  const movable = { titleBar: "unified" as const, controls: DASHI, movable: true };
  const fixed = { titleBar: "unified" as const, controls: DASHI };

  test("where they can be placed: at the row, once the sidebar has settled", () => {
    expect(lightsState(input, movable, true)).toEqual({ hidden: false, origin: { x: WIDTH - 80, y: 0 } });
    expect(lightsState(input, movable, false).hidden).toBe(true);
    expect(lightsState({ ...input, mode: "hidden" }, movable, true).hidden).toBe(true);
    expect(lightsState({ ...input, filled: true }, movable, true).hidden).toBe(true);
    expect(lightsState({ ...input, windowWidth: 0 }, movable, true).hidden).toBe(true);
  });

  test("where they can't (an older Dashi, a standard title bar): today's, never placed", () => {
    expect(lightsState(input, fixed, false)).toEqual({ hidden: false, origin: null });
    expect(lightsState({ ...input, mode: "hidden" }, fixed, true)).toEqual({ hidden: true, origin: null });
    expect(lightsState(input, { titleBar: "standard", controls: null }, true)).toEqual({ hidden: false, origin: null });
  });
});

describe("the sidebar's side", () => {
  test("Settings › Appearance and the command bar move it, and it is kept", () => {
    let state = stubState();
    expect(state.prefs.sidebarSide).toBe("left");
    const row = settingsSections(state, { platform: "dashi", features: new Set(), agents: null, chromium: "158.0.8127.107" })
      .flatMap((s) => s.groups.flatMap((g) => g.rows))
      .find((r) => r.id === "sidebarSide");
    if (row?.control.kind !== "choice") throw new Error("the side is a choice");
    state = reduce(state, row.control.pick("right"));
    expect(state.prefs.sidebarSide).toBe("right");
    state = reduce(reduce(state, { type: "openCommand", newTab: false }), { type: "query", text: "sidebar" });
    const item = commandItems(state, "dashi").find((entry) => entry.id === "sidebarSide");
    expect(item?.label).toBe("Move sidebar to the left");
    state = reduce(state, item?.action ?? { type: "closeCommand" });
    expect(state.prefs.sidebarSide).toBe("left");
    expect(state.command).toBeNull();
  });
});
