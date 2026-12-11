import { describe, expect, test } from "bun:test";
import { encodeCommand, parseEngineLine } from "../src/bridge/protocol.ts";
import { fillsWindow, fullscreenStart, leaveHint, leaveOnSwitch } from "../src/shell/exclusive.ts";

describe("fullscreen", () => {
  test("Chrome's exclusive access messages parse, and unknown kinds don't", () => {
    expect(parseEngineLine('{"type":"exclusiveAccess","kind":"fullscreen","origin":"https://video.example"}')).toEqual({
      type: "exclusiveAccess",
      kind: "fullscreen",
      origin: "https://video.example",
    });
    expect(parseEngineLine('{"type":"exclusiveAccess","kind":"none"}')).toEqual({
      type: "exclusiveAccess",
      kind: "none",
      origin: "",
    });
    expect(parseEngineLine('{"type":"exclusiveAccess","kind":"teleport","origin":""}')).toBeNull();
  });

  test("showing something else takes the page that went fullscreen out of it", () => {
    // Fullscreen began on tab 7, still shown: it stays.
    expect(leaveOnSwitch("fullscreen", 7, 7)).toBeNull();
    // ❖T shows the shell's own new tab page (no Chrome tab): tab 7 leaves fullscreen.
    expect(leaveOnSwitch("fullscreen", 7, null)).toBe(7);
    // Another tab is shown.
    expect(leaveOnSwitch("fullscreenPointerLock", 7, 9)).toBe(7);
    // Nothing is fullscreen, or it began with nothing of Chrome's shown.
    expect(leaveOnSwitch("none", 7, null)).toBeNull();
    expect(leaveOnSwitch("fullscreen", null, 9)).toBeNull();
  });

  test("fullscreen behind one of the shell's own pages ends at once", () => {
    // The shown tab is where it began.
    expect(fullscreenStart(7, [3, 7])).toBe(7);
    // The shell shows its new tab page; Chrome's active tab behind it went fullscreen (an agent's
    // click): it began on one of Chrome's tabs, which isn't the shown one, so it ends.
    const start = fullscreenStart(null, [3, 7]);
    expect(start).toBe(3);
    expect(leaveOnSwitch("fullscreen", start, null)).toBe(3);
    expect(fullscreenStart(null, [])).toBeNull();
  });

  test("a fullscreen page fills the window; a locked pointer alone doesn't", () => {
    expect(fillsWindow("fullscreen")).toBe(true);
    expect(fillsWindow("fullscreenPointerLock")).toBe(true);
    expect(fillsWindow("keyboardLock")).toBe(true);
    expect(fillsWindow("browserFullscreen")).toBe(true);
    expect(fillsWindow("pointerLock")).toBe(false);
    expect(fillsWindow("none")).toBe(false);
  });

  test("the hint names the page's host and how to leave", () => {
    const hint = (kind: Parameters<typeof fillsWindow>[0], origin = "") =>
      leaveHint({ type: "exclusiveAccess", kind, origin });
    expect(hint("fullscreen", "https://video.example:8443")).toBe("video.example:8443 · Press Esc to exit full screen");
    expect(hint("fullscreen")).toBe("Press Esc to exit full screen");
    expect(hint("keyboardLock", "https://game.example")).toBe("game.example · Press and hold Esc to exit full screen");
    expect(hint("pointerLock", "https://game.example")).toBe("game.example · Press Esc to show your pointer");
    expect(hint("browserFullscreen")).toBe("Press F11 to exit full screen");
    expect(hint("none", "https://video.example")).toBeNull();
  });

  test("the shell's Escape asks Chrome to leave fullscreen in a tab", () => {
    expect(encodeCommand({ type: "exitFullscreen", tab: 7 })).toBe('{"type":"exitFullscreen","tab":7}\n');
  });
});
