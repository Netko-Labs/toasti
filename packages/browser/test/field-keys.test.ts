import { describe, expect, test } from "bun:test";
import { keyAction } from "../src/shell/Shell.tsx";
import { fieldKeyInfo } from "../src/shell/field-keys.ts";
import { reduce } from "../src/state/reduce.ts";
import { stubState } from "../src/state/stub.ts";

// A focused field keeps the keys it gets; Escape, ↑ and ↓ come back through its `onKeyPress`.
describe("the keys a field hands back", () => {
  test("Escape puts away the command bar, find and a menu, as the window's Escape does", () => {
    const command = reduce(stubState(), { type: "openCommand", newTab: false, address: true });
    expect(keyAction(command, "dashi", fieldKeyInfo("Escape"))).toEqual({ type: "closeCommand" });
    const find = reduce(stubState(), { type: "openFind" });
    expect(keyAction(find, "dashi", fieldKeyInfo("Escape"))).toEqual({ type: "closeFind" });
    const menu = reduce(stubState(), { type: "openMenu", menu: "libraryMenu", x: 0, y: 0 });
    expect(keyAction(menu, "linux", fieldKeyInfo("Escape"))).toEqual({ type: "closeOverlay" });
  });

  test("↑ and ↓ move in the command bar's list", () => {
    const command = reduce(stubState(), { type: "openCommand", newTab: true });
    expect(keyAction(command, "dashi", fieldKeyInfo("ArrowDown"))).toMatchObject({ type: "select", by: 1 });
    expect(keyAction(command, "dashi", fieldKeyInfo("ArrowUp"))).toMatchObject({ type: "select", by: -1 });
  });

  test("they hold no modifier, so they never read as a shortcut", () => {
    expect(fieldKeyInfo("Escape")).toEqual({ key: "escape", ctrl: false, alt: false, shift: false, meta: false, repeat: false });
  });
});
