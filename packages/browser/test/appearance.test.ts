import { describe, expect, test } from "bun:test";
import { prefersDarkFromReply } from "../src/bridge/appearance.ts";
import { engineCommands } from "../src/bridge/commands.ts";
import { encodeCommand } from "../src/bridge/protocol.ts";
import { keyAction } from "../src/shell/Shell.tsx";
import { commandItems } from "../src/state/commands.ts";
import { reduce } from "../src/state/reduce.ts";
import { stubState } from "../src/state/stub.ts";
import type { BrowserState } from "../src/state/types.ts";
import { contrast, DEFAULT_GLASS, glassLook } from "../src/glass.ts";
import { DARK, isDark, LIGHT, themeFor } from "../src/theme.ts";

const meta = (k: string) => ({ key: k, ctrl: false, meta: true, alt: false, shift: false, repeat: false });
const actions = (items: ReturnType<typeof commandItems>) => items.filter((item) => item.group === "Actions");
const ctrl = (k: string) => ({ ...meta(k), ctrl: true, meta: false });

describe("the sidebar", () => {
  test("hides, floats out from the edge while hidden, goes back, and pins", () => {
    let state = stubState();
    expect(state.sidebar).toBe("pinned");
    // Only a hidden sidebar floats out.
    expect(reduce(state, { type: "peekSidebar", open: true }).sidebar).toBe("pinned");
    state = reduce(state, { type: "toggleSidebar" });
    expect(state.sidebar).toBe("hidden");
    expect(reduce(state, { type: "peekSidebar", open: false }).sidebar).toBe("hidden");
    state = reduce(state, { type: "peekSidebar", open: true });
    expect(state.sidebar).toBe("peek");
    expect(reduce(state, { type: "peekSidebar", open: false }).sidebar).toBe("hidden");
    // The same button pins a floating one back.
    expect(reduce(state, { type: "toggleSidebar" }).sidebar).toBe("pinned");
  });

  test("❖S, or Ctrl+S off Dashi and macOS, and the command bar toggle it", () => {
    const state = stubState();
    expect(keyAction(state, "dashi", meta("s"))).toEqual({ type: "toggleSidebar" });
    expect(keyAction(state, "linux", ctrl("s"))).toEqual({ type: "toggleSidebar" });
    expect(keyAction(state, "linux", meta("s"))).toBeNull();
    const open = reduce(stubState(), { type: "openCommand", newTab: false });
    const shown = actions(commandItems(reduce(open, { type: "query", text: "sidebar" }), "dashi"));
    expect(shown[0]).toMatchObject({ label: "Hide sidebar", detail: "❖S", action: { type: "toggleSidebar" } });
    // Picking it puts the bar away; opened again, it offers the other way.
    const toggled = reduce(open, { type: "toggleSidebar" });
    expect(toggled.command).toBeNull();
    const hidden = reduce(reduce(toggled, { type: "openCommand", newTab: false }), { type: "query", text: "sidebar" });
    expect(actions(commandItems(hidden, "dashi"))[0]?.label).toBe("Show sidebar");
  });

  test("Chrome is asked nothing for it", () => {
    expect(engineCommands(stubState(true), { type: "toggleSidebar" })).toEqual([]);
    expect(engineCommands(stubState(true), { type: "peekSidebar", open: true })).toEqual([]);
  });
});

describe("light and dark", () => {
  test("system follows the desktop (light until it says); light and dark keep theirs", () => {
    expect(isDark("system", null)).toBe(false);
    expect(isDark("system", "dark")).toBe(true);
    expect(isDark("light", "dark")).toBe(false);
    expect(isDark("dark", "light")).toBe(true);
  });

  test("the command bar sets it and marks the current one", () => {
    let state = reduce(stubState(), { type: "openCommand", newTab: false });
    state = reduce(state, { type: "query", text: "theme" });
    const items = actions(commandItems(state, "dashi"));
    expect(items.map((item) => item.label)).toEqual(["Theme: System", "Theme: Light", "Theme: Dark"]);
    expect(items[0]?.detail).toBe("Current");
    state = reduce(state, items[2]?.action ?? { type: "closeCommand" });
    expect(state.theme).toBe("dark");
    expect(state.command).toBeNull();
    expect(stubState(false, "light").theme).toBe("light");
  });

  test("the glass's surfaces take their ink; the page keeps the plain colors", () => {
    expect(themeFor(false)).toBe(LIGHT);
    expect(themeFor(true)).toBe(DARK);
    const host = { available: true, drawing: true };
    const graphite = themeFor(false, glassLook({ ...DEFAULT_GLASS, tint: "graphite" }, false, host));
    // Graphite glass in Light: light words, solid graphite fills (glass-contrast), the page's colors untouched.
    expect(graphite).toMatchObject({ dark: false, glass: true, field: "#4A4A4C", accent: LIGHT.accent });
    expect(contrast(graphite.ink, "#FFFFFF")).toBeLessThan(1.2);
    const auto = themeFor(true, glassLook(DEFAULT_GLASS, true, { available: false, drawing: false }));
    expect(auto).toMatchObject({ glass: false, toolbar: "#1C1C1E", panel: "#1C1C1E", ink: "#F5F5F7" });
  });

  test("Chrome hears the scheme as a bridge line", () => {
    expect(encodeCommand({ type: "colorScheme", scheme: "dark" })).toBe('{"type":"colorScheme","scheme":"dark"}\n');
  });

  test("the portal's color-scheme, as busctl says it", () => {
    expect(prefersDarkFromReply('{"type":"v","data":[{"type":"u","data":1}]}')).toBe(true);
    expect(prefersDarkFromReply('{"type":"v","data":[{"type":"u","data":2}]}')).toBe(false);
    expect(prefersDarkFromReply('{"type":"v","data":[{"type":"u","data":0}]}')).toBe(false);
    expect(prefersDarkFromReply("Call failed")).toBe(false);
    expect(prefersDarkFromReply("null")).toBe(false);
  });
});

describe("the floating sidebar", () => {
  const peeked = (): BrowserState =>
    reduce(reduce(stubState(), { type: "toggleSidebar" }), { type: "peekSidebar", open: true });

  test("stays while the command bar opened from it is up, typing or not, and goes when it closes", () => {
    let state = reduce(peeked(), { type: "openCommand", newTab: false, address: true });
    // The pointer leaves for the bar; keys go to its field.
    state = reduce(state, { type: "peekSidebar", open: false });
    state = reduce(state, { type: "query", text: "dashi" });
    expect(state.sidebar).toBe("peek");
    state = reduce(state, { type: "closeCommand" });
    expect(state.sidebar).toBe("hidden");
  });

  test("stays after the bar closes while the pointer came back onto it", () => {
    let state = reduce(peeked(), { type: "openCommand", newTab: true });
    state = reduce(state, { type: "peekSidebar", open: false });
    state = reduce(state, { type: "peekSidebar", open: true });
    state = reduce(state, { type: "closeCommand" });
    expect(state.sidebar).toBe("peek");
  });

  test("the glass panel opened from it holds it too; Escape puts it away", () => {
    let state = reduce(peeked(), { type: "customize", open: true });
    state = reduce(state, { type: "peekSidebar", open: false });
    expect(state.sidebar).toBe("peek");
    state = reduce(state, { type: "customize", open: false });
    expect(state.sidebar).toBe("hidden");
    const again = peeked();
    const escape = keyAction(again, "dashi", { ...meta("escape"), meta: false });
    expect(escape).toEqual({ type: "peekSidebar", open: false });
    if (!escape) throw new Error("an action");
    expect(reduce(again, escape).sidebar).toBe("hidden");
  });
});
