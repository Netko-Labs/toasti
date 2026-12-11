import { describe, expect, test } from "bun:test";
import { engineCommands } from "../src/bridge/commands.ts";
import type { EngineTab } from "../src/bridge/protocol.ts";
import { passKeys } from "../src/shell/pass-keys.ts";
import { keyAction } from "../src/shell/Shell.tsx";
import { ENGINE_NEW_TAB } from "../src/state/internal.ts";
import { activeTab, currentSpace, reduce } from "../src/state/reduce.ts";
import { closedEntry } from "../src/state/spaces.ts";
import { stubState } from "../src/state/stub.ts";

const tab = (id: number, url: string, active = false): EngineTab => ({
  id,
  window: 1,
  title: `Tab ${id}`,
  url,
  loading: false,
  back: false,
  forward: false,
  active,
  favicon: "",
  progress: 1,
  crashed: "",
  target: "",
  audible: false,
  muted: false,
});
const key = (k: string, mods: Partial<{ ctrl: boolean; shift: boolean }> = {}) => ({
  key: k,
  ctrl: false,
  meta: false,
  alt: false,
  shift: false,
  repeat: false,
  ...mods,
});

describe("a closed tab", () => {
  test("goes to Recently closed, and ❖⇧T opens it again in its Space", () => {
    const two = reduce(stubState(true), {
      type: "engineTabs",
      tabs: [tab(1, "https://a.example/"), tab(2, "https://b.example/", true)],
    });
    const space = currentSpace(two).id;
    const closed = reduce(two, { type: "close", tab: "e2", at: 5 });
    // Chrome closes it and reports the tab left.
    const left = reduce(closed, { type: "engineTabs", tabs: [tab(1, "https://a.example/", true)] });
    expect(left.cleaned[0]).toMatchObject({ title: "Tab 2", url: "https://b.example/", space, at: 5 });

    const again = keyAction(left, "linux", key("t", { ctrl: true, shift: true }));
    expect(again).toEqual({ type: "restoreCleaned", id: left.cleaned[0]!.id });
    expect(engineCommands(left, again!)).toContainEqual({ type: "go", url: "https://b.example/" });
    expect(reduce(left, again!).cleaned).toHaveLength(left.cleaned.length - 1);
  });

  test("closed twice before Chrome reports it gone, it's remembered once", () => {
    const two = reduce(stubState(true), {
      type: "engineTabs",
      tabs: [tab(1, "https://a.example/"), tab(2, "https://b.example/", true)],
    });
    const once = reduce(two, { type: "close", tab: "e2", at: 5 });
    const twice = reduce(once, { type: "close", tab: "e2", at: 6 });
    expect(twice.cleaned).toEqual(once.cleaned);
  });

  test("without Chrome, ❖⇧T brings the tab back in front", () => {
    const state = stubState();
    const shown = activeTab(state)!;
    const closed = reduce(state, { type: "close", tab: shown.id, at: 1 });
    const back = reduce(closed, keyAction(closed, "linux", key("t", { ctrl: true, shift: true }))!);
    expect(activeTab(back)).toMatchObject({ url: shown.url });
  });

  test("a blank tab or Toasti's own page isn't remembered, and ❖⇧T with nothing closed does nothing", () => {
    const blank = reduce(stubState(true), { type: "engineTabs", tabs: [tab(1, "https://a.example/"), tab(2, ENGINE_NEW_TAB, true)] });
    const closed = reduce(blank, { type: "close", tab: "e2" });
    expect(closed.cleaned).toEqual(blank.cleaned);
    expect(keyAction({ ...closed, cleaned: [] }, "linux", key("t", { ctrl: true, shift: true }))).toBeNull();
  });

  test("❖⇧T skips the page", () => {
    expect(passKeys("linux")).toContain("ctrl+shift+t");
    expect(passKeys("dashi")).toEqual(expect.arrayContaining(["super+shift+t", "ctrl+shift+t"]));
  });
});

describe("a person's tab an agent closed", () => {
  test("goes to Recently closed without closing the person's command bar", () => {
    const two = reduce(stubState(true), {
      type: "engineTabs",
      tabs: [tab(1, "https://a.example/"), tab(2, "https://b.example/", true)],
    });
    const typing = reduce(two, { type: "openCommand", newTab: false });
    const entry = closedEntry(typing, "e2", 7)!;
    const remembered = reduce(typing, { type: "rememberClosed", entry });
    expect(remembered.cleaned[0]).toMatchObject({ url: "https://b.example/", at: 7 });
    expect(remembered.command).not.toBeNull();
  });
});
