import { describe, expect, test } from "bun:test";
import type { Platform } from "../src/platform.ts";
import { keyAction } from "../src/shell/Shell.tsx";
import { DROPPED_KEYS, passKeys } from "../src/shell/pass-keys.ts";
import { reduce } from "../src/state/reduce.ts";
import { stubState } from "../src/state/stub.ts";

/** An accelerator ("super+shift+g") as the key `onWindowKey` gives the shell. */
function keyOf(accelerator: string) {
  const parts = accelerator.split("+");
  return {
    key: parts.at(-1) ?? "",
    ctrl: parts.includes("ctrl"),
    meta: parts.includes("super"),
    alt: parts.includes("alt"),
    shift: parts.includes("shift"),
    repeat: false,
  };
}

describe("the shortcuts the page passes to the shell", () => {
  // A tab closed, so ❖⇧T has something to do, and Find open, so ❖G has.
  const stub = stubState();
  const closed = reduce(stub, { type: "close", tab: stub.spaces[0]!.tabs.at(-1)!.id });
  const state = reduce(closed, { type: "openFind" });

  for (const platform of ["dashi", "linux"] as Platform[]) {
    test(`each does something in the shell (${platform})`, () => {
      for (const accelerator of passKeys(platform).filter((key) => !DROPPED_KEYS.includes(key))) {
        expect([accelerator, keyAction(state, platform, keyOf(accelerator))]).not.toEqual([accelerator, null]);
      }
    });
  }

  test("F7 never reaches Chrome, whose caret browsing dialog would hold the keyboard, and the shell does nothing with it", () => {
    for (const platform of ["dashi", "linux", "mac"] as Platform[]) {
      expect(passKeys(platform)).toContain("f7");
      expect(keyAction(state, platform, keyOf("f7"))).toBeNull();
    }
  });

  test("where Ctrl is the shortcut key, the page keeps save and redo", () => {
    expect(passKeys("linux")).not.toContain("ctrl+s");
    expect(passKeys("linux")).not.toContain("ctrl+y");
    expect(passKeys("linux")).toContain("alt+1");
    expect(passKeys("dashi")).toContain("super+y");
    expect(passKeys("dashi")).toContain("ctrl+1");
  });

  test("on Dashi the ❖ chords that arrive as Ctrl chords are the shell's too", () => {
    for (const key of ["l", "t", "w", "f", "j", "y", "s", "shift+g", "1", "9"]) {
      expect(passKeys("dashi")).toContain(`super+${key}`);
      expect(passKeys("dashi")).toContain(`ctrl+${key}`);
    }
    // Copy, paste, select all and undo stay the page's.
    for (const key of ["a", "c", "v", "x", "z"]) expect(passKeys("dashi")).not.toContain(`ctrl+${key}`);
  });
});
