import { describe, expect, test } from "bun:test";
import { FLOAT_INSET, LIGHTS_LEFT, ROW, sidebarFrame } from "../src/shell/lights.ts";

/** What Dashi reports: the lights' area with its margins (dashi-comp, `CONTROLS`). */
const DASHI = { x: 0, y: 0, width: 76, height: 38 };

describe("the window's controls and the sidebar's first row", () => {
  for (const floating of [false, true]) {
    test(`${floating ? "floating" : "pinned"}: the row is centred on the lights and the content starts where they do`, () => {
      const frame = sidebarFrame(DASHI, floating);
      // The row's middle, in the window, is the lights' middle line.
      expect(frame.top + frame.padTop + ROW / 2).toBe(DASHI.y + DASHI.height / 2);
      // The content's left edge, in the window, is the first light's.
      expect(frame.left + frame.padX).toBe(DASHI.x + LIGHTS_LEFT);
      expect(frame.padTop).toBeGreaterThanOrEqual(0);
      expect(frame.left).toBe(floating ? FLOAT_INSET : 0);
    });
  }

  test("without controls the sidebar keeps its own padding and inset", () => {
    expect(sidebarFrame(null, false)).toEqual({ top: 0, left: 0, padTop: 12, padX: 10 });
    expect(sidebarFrame(null, true)).toEqual({ top: FLOAT_INSET, left: FLOAT_INSET, padTop: 12, padX: 10 });
  });
});
