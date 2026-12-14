import { expect, test } from "bun:test";
import { fieldKeyInfo } from "../src/shell/field-keys.ts";
import { passKeys } from "../src/shell/pass-keys.ts";
import { keyAction } from "../src/shell/Shell.tsx";
import { commandItems } from "../src/state/commands.ts";
import { reduce } from "../src/state/reduce.ts";
import { stubState } from "../src/state/stub.ts";

test("Zen mode comes in from the command bar and puts away what was open", () => {
  const open = reduce(stubState(false), { type: "openCommand", newTab: false });
  const item = commandItems(reduce(open, { type: "query", text: "zen" }), "dashi").find((i) => i.id === "zen");
  expect(item?.action).toEqual({ type: "zen", on: true });
  const zen = reduce(open, { type: "zen", on: true });
  expect([zen.zen, zen.command, zen.overlay]).toEqual([true, null, null]);
  // On, the command bar offers the way out.
  const again = reduce(reduce(zen, { type: "openCommand", newTab: false }), { type: "query", text: "zen" });
  expect(commandItems(again, "dashi").find((i) => i.id === "zen")?.label).toBe("Leave Zen mode");
});

test("Escape leaves Zen mode, after what is open over it", () => {
  const zen = reduce(stubState(false), { type: "zen", on: true });
  expect(keyAction(zen, "dashi", fieldKeyInfo("Escape"))).toEqual({ type: "zen", on: false });
  const find = reduce(zen, { type: "openFind" });
  expect(keyAction(find, "dashi", fieldKeyInfo("Escape"))).toEqual({ type: "closeFind" });
  expect(reduce(zen, { type: "zen", on: false }).zen).toBe(false);
});

test("the sidebar's key ends Zen mode and leaves the sidebar as it was", () => {
  const zen = reduce(stubState(false), { type: "zen", on: true });
  const back = reduce(zen, { type: "toggleSidebar" });
  expect([back.zen, back.sidebar]).toEqual([false, zen.sidebar]);
});

test("Escape isn't one of the shell's keys outside Zen mode", () => {
  expect(passKeys("dashi")).not.toContain("escape");
});
