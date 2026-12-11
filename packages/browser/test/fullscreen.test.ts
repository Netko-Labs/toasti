import { describe, expect, test } from "bun:test";
import { encodeCommand, parseEngineLine } from "../src/bridge/protocol.ts";
import { fillsWindow, leaveHint } from "../src/shell/exclusive.ts";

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
