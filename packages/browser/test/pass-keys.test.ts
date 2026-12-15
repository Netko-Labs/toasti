import { describe, expect, test } from "bun:test";
import type { Platform } from "../src/platform.ts";
import { keyAction } from "../src/shell/Shell.tsx";
import { DROPPED_KEYS, livePassKeys, PAGE_KEEPS, passKeys } from "../src/shell/pass-keys.ts";
import { shortcutRows } from "../src/state/settings-page.ts";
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

  /** The chords a Settings › Shortcuts label names ("❖1–8, ❖9 the last", "Ctrl+Shift+T", "⌃Tab, ⌃⇧Tab"). */
  function labelChords(label: string): string[] {
    const out: string[] = [];
    for (const part of label.split(/,\s*/)) {
      let rest = part.split("–")[0]?.split(" ")[0] ?? "";
      const held: string[] = [];
      for (;;) {
        const sign = [["❖", "super"], ["⌘", "super"], ["⌃", "ctrl"], ["⇧", "shift"], ["⌥", "alt"], ["Ctrl+", "ctrl"], ["Shift+", "shift"], ["Alt+", "alt"]].find(([s]) => rest.startsWith(s as string));
        if (!sign) break;
        held.push(sign[1] as string);
        rest = rest.slice((sign[0] as string).length);
      }
      if (held.length === 0 || rest === "") continue;
      const order = ["super", "ctrl", "alt", "shift"].filter((m) => held.includes(m));
      out.push([...order, rest.toLowerCase()].join("+"));
    }
    return out;
  }

  for (const platform of ["dashi", "linux", "mac"] as Platform[]) {
    test(`every key in Settings › Shortcuts skips the page (${platform}), but the page's save and redo`, () => {
      const keys = passKeys(platform);
      const chords = shortcutRows(platform).flatMap((group) => group.keys.flatMap((entry) => labelChords(entry.keys)));
      expect(chords.length).toBeGreaterThan(15);
      for (const chord of chords) {
        if (platform === "linux" && PAGE_KEEPS.includes(chord)) continue;
        expect([platform, chord, keys.includes(chord)]).toEqual([platform, chord, true]);
      }
    });
  }

  test("❖⇧O, the Library, which Chrome took for its bookmarks, is the shell's", () => {
    expect(passKeys("dashi")).toEqual(expect.arrayContaining(["super+shift+o", "ctrl+shift+o"]));
    expect(passKeys("linux")).toContain("ctrl+shift+o");
    expect(passKeys("mac")).toContain("super+shift+o");
  });

  test("Escape skips the page only while the shell does something with it", () => {
    const stub = stubState();
    expect(livePassKeys(stub, "dashi")).toEqual([]);
    expect(livePassKeys(reduce(stub, { type: "openFind" }), "dashi")).toEqual(["escape"]);
    expect(livePassKeys(reduce(stub, { type: "zen", on: true }), "linux")).toEqual(["escape"]);
    expect(livePassKeys(reduce(reduce(stub, { type: "toggleSidebar" }), { type: "peekSidebar", open: true }), "linux")).toEqual(["escape"]);
  });
});
