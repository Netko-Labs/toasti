import { describe, expect, test } from "bun:test";
import { detectPlatform, holdsShortcutKey, shortcutLabel } from "../src/platform.ts";
import { SEARCH, showAddress, titleFor, toUrl } from "../src/state/address.ts";
import { commandItems } from "../src/state/commands.ts";
import { activeTab, currentSpace, reduce } from "../src/state/reduce.ts";
import { stubState } from "../src/state/stub.ts";
import type { BrowserState } from "../src/state/types.ts";
import { keyAction } from "../src/shell/Shell.tsx";

const key = (k: string, mods: Partial<{ ctrl: boolean; meta: boolean; alt: boolean; shift: boolean }> = {}) => ({
  key: k,
  ctrl: false,
  meta: false,
  alt: false,
  shift: false,
  repeat: false,
  ...mods,
});

describe("toUrl", () => {
  test("keeps addresses, completes hosts, searches the rest", () => {
    expect(toUrl("https://example.com/a")).toBe("https://example.com/a");
    expect(toUrl("example.com")).toBe("https://example.com");
    expect(toUrl("docs.example/metal?x=1")).toBe("https://docs.example/metal?x=1");
    expect(toUrl("localhost:3000")).toBe("http://localhost:3000");
    expect(toUrl("dashi://browser/move")).toBe("dashi://browser/move");
    expect(toUrl("dashi stock recipe")).toBe(`${SEARCH}dashi%20stock%20recipe`);
    expect(toUrl("  ")).toBeNull();
  });

  test("shows the host, then the rest", () => {
    expect(showAddress("https://trails.example/sierra-loop")).toEqual({
      secure: true,
      host: "trails.example",
      rest: "/sierra-loop",
    });
    expect(showAddress("http://localhost:3000/").rest).toBe("");
    expect(titleFor(`${SEARCH}dashi%20stock`)).toBe("dashi stock");
  });
});

describe("platform", () => {
  test("finds Dashi, and the shortcut key for each", () => {
    expect(detectPlatform({ XDG_CURRENT_DESKTOP: "Dashi" }, "linux")).toBe("dashi");
    expect(detectPlatform({ XDG_CURRENT_DESKTOP: "KDE" }, "linux")).toBe("linux");
    expect(detectPlatform({}, "darwin")).toBe("mac");
    expect(shortcutLabel("dashi", "l")).toBe("❖L");
    expect(shortcutLabel("windows", "t")).toBe("Ctrl+T");
    expect(holdsShortcutKey("mac", key("l", { meta: true }))).toBe(true);
    expect(holdsShortcutKey("linux", key("l", { meta: true }))).toBe(false);
    expect(holdsShortcutKey("linux", key("l", { ctrl: true }))).toBe(true);
  });
});

describe("reduce", () => {
  test("closing the active tab shows the one after it, then the one before", () => {
    let state = stubState();
    state = reduce(state, { type: "activate", tab: "notes" });
    state = reduce(state, { type: "close", tab: "notes" });
    expect(activeTab(state)?.id).toBe("copr");
    state = reduce(state, { type: "close", tab: "copr" });
    expect(activeTab(state)?.id).toBe("shop");
  });

  test("a Space can be emptied, and going somewhere then opens a tab", () => {
    let state = reduce(stubState(), { type: "switchSpace", space: "home" });
    state = reduce(state, { type: "close", tab: "recipes" });
    expect(activeTab(state)).toBeNull();
    state = reduce(state, { type: "go", text: "example.com", newTab: false });
    expect(activeTab(state)).toMatchObject({ url: "https://example.com", title: "example.com", letter: "E" });
  });

  test("going somewhere navigates the tab, or opens a new one", () => {
    let state = reduce(stubState(), { type: "go", text: "example.com", newTab: false });
    expect(currentSpace(state).tabs).toHaveLength(5);
    expect(activeTab(state)?.url).toBe("https://example.com");
    state = reduce(state, { type: "go", text: "dashi", newTab: true });
    expect(currentSpace(state).tabs).toHaveLength(6);
    expect(activeTab(state)?.title).toBe("dashi");
  });

  test("activating a tab in another Space goes to that Space, and closes the command bar", () => {
    let state = reduce(stubState(), { type: "openCommand", newTab: false });
    state = reduce(state, { type: "activate", tab: "recipes" });
    expect(state.space).toBe("home");
    expect(state.command).toBeNull();
  });

  test("a pin goes to its open tab, or opens one", () => {
    let state = reduce(stubState(), { type: "openPin", pin: "mail" });
    const opened = activeTab(state);
    expect(opened).toMatchObject({ url: "https://mail.example", letter: "@" });
    state = reduce(state, { type: "activate", tab: "trails" });
    state = reduce(state, { type: "openPin", pin: "mail" });
    expect(activeTab(state)?.id).toBe(opened?.id);
    expect(currentSpace(state).tabs).toHaveLength(6);
  });

  test("the selection wraps", () => {
    let state: BrowserState = reduce(stubState(), { type: "openCommand", newTab: false });
    state = reduce(state, { type: "select", by: -1, count: 4 });
    expect(state.command?.selected).toBe(3);
  });
});

describe("command bar", () => {
  test("offers the typed address first, then matching tabs everywhere", () => {
    let state = reduce(stubState(), { type: "openCommand", newTab: false });
    state = reduce(state, { type: "query", text: "metal" });
    const items = commandItems(state, "dashi");
    expect(items[0]).toMatchObject({ group: "Go", label: "Search for “metal”", detail: "This tab" });
    expect(items.filter((item) => item.group === "Tabs").map((item) => item.detail)).toEqual([
      "Switch to tab",
      "In Dashi",
    ]);
  });

  test("with nothing typed: this Space's tabs and the actions", () => {
    const state = reduce(stubState(), { type: "openCommand", newTab: false });
    const items = commandItems(state, "linux");
    expect(items.some((item) => item.group === "Go")).toBe(false);
    expect(items.find((item) => item.id === "new")?.detail).toBe("Ctrl+T");
    expect(items.length).toBeLessThanOrEqual(8);
  });
});

describe("keys", () => {
  test("shortcuts take the platform's key", () => {
    const state = stubState();
    expect(keyAction(state, "dashi", key("l", { meta: true }))).toEqual({ type: "openCommand", newTab: false });
    expect(keyAction(state, "dashi", key("l", { ctrl: true }))).toBeNull();
    expect(keyAction(state, "windows", key("w", { ctrl: true }))).toEqual({ type: "close", tab: "trails" });
    expect(keyAction(state, "mac", key("tab", { ctrl: true, shift: true }))).toEqual({ type: "cycle", by: -1 });
  });

  test("Escape and the arrows drive an open command bar", () => {
    const state = reduce(stubState(), { type: "openCommand", newTab: false });
    expect(keyAction(state, "dashi", key("escape"))).toEqual({ type: "closeCommand" });
    expect(keyAction(state, "dashi", key("down"))).toMatchObject({ type: "select", by: 1 });
  });
});
