import { describe, expect, test } from "bun:test";
import { parseContrast, readDesktopContrast } from "../src/desktop-contrast.ts";
import { contrast, DEFAULT_GLASS, glassLook } from "../src/glass.ts";
import { searchSettings, settingsSections } from "../src/state/settings-page.ts";
import { reduce } from "../src/state/reduce.ts";
import { stubState } from "../src/state/stub.ts";
import { DARK, DARK_HIGH_CONTRAST, isHighContrast, LIGHT, themeFor } from "../src/theme.ts";

const context = { platform: "linux" as const, features: new Set<string>(), agents: null, chromium: "1" };

describe("high contrast", () => {
  test("System follows the desktop, standard until it says; On and Off keep theirs", () => {
    expect(isHighContrast("system", true)).toBe(true);
    expect(isHighContrast("system", false)).toBe(false);
    expect(isHighContrast("system", null)).toBe(false);
    expect(isHighContrast("high", null)).toBe(true);
    expect(isHighContrast("standard", true)).toBe(false);
  });

  test("it changes Dark, not Light", () => {
    const dark = themeFor(true, undefined, true);
    expect(dark.active).toBe(DARK_HIGH_CONTRAST.active ?? "");
    expect(dark.activeInk).toBe("#F5F5F7");
    expect(dark.activeRing).toBe("#FFD95E");
    expect(dark.line).toBe("#FFFFFF");
    expect(themeFor(true, undefined, false)).toEqual(DARK);
    expect(themeFor(false, undefined, true)).toEqual(LIGHT);
  });

  test("on the sidebar's glass it wins over the glass's fills", () => {
    const look = glassLook(DEFAULT_GLASS, true, { available: true, drawing: true, untinted: false, tone: null });
    expect(look.ink.light).toBe(true);
    const theme = themeFor(true, look, true);
    expect(theme.active).toBe(DARK_HIGH_CONTRAST.active ?? "");
    expect(theme.activeInk).toBe("#F5F5F7");
    expect(theme.activeRing).toBe("#FFD95E");
    expect(theme.line).toBe("#FFFFFF");
  });

  test("selection is a yellow outline, never black words on colour (hc-selection)", () => {
    const theme = themeFor(true, undefined, true);
    // Graphite rows and cards: titles, metadata and the outline all clear the bar on them.
    expect(contrast(theme.activeInk, theme.active)).toBeGreaterThanOrEqual(12);
    expect(contrast(theme.mute, theme.active)).toBeGreaterThanOrEqual(11);
    expect(contrast(theme.activeRing ?? "", theme.active)).toBeGreaterThanOrEqual(3);
    expect(contrast(theme.activeRing ?? "", theme.toolbar)).toBeGreaterThanOrEqual(3);
    // Glass that takes dark words (a white tint in Dark) keeps its white row, outlined.
    const white = glassLook({ ...DEFAULT_GLASS, tint: "white", opacity: 90 }, true, { available: true, drawing: true });
    expect(white.ink.light).toBe(false);
    const onWhite = themeFor(true, white, true);
    expect(onWhite.activeRing).toBe("#FFD95E");
    expect(contrast(onWhite.activeInk, onWhite.active.slice(0, 7))).toBeGreaterThanOrEqual(4.5);
    expect(themeFor(true, undefined, false).activeRing).toBeUndefined();
  });

  test("Settings › Appearance sets it and says what the desktop said", () => {
    let state = stubState(false);
    const row = () => settingsSections(state, { ...context, desktopContrast: true })[0]?.groups[0]?.rows.find((r) => r.id === "contrast");
    expect(row()?.note).toContain("(on)");
    const control = row()?.control;
    if (control?.kind !== "choice") throw new Error("the contrast row is a choice");
    expect(control.value).toBe("system");
    state = reduce(state, control.pick("high"));
    expect(state.prefs.contrast).toBe("high");
    expect(searchSettings(settingsSections(state, context), "contrast").flatMap((g) => g.rows.map((r) => r.id))).toEqual(["contrast"]);
  });

  test("the portal's answer", () => {
    expect(parseContrast("v u 1\n")).toBe(true);
    expect(parseContrast("v u 0")).toBe(false);
    expect(parseContrast("Call failed: No such key")).toBeNull();
  });

  test("no portal to ask off Linux", async () => {
    expect(await readDesktopContrast(1000, "darwin")).toBeNull();
  });
});
