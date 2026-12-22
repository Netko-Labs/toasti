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
    expect(dark.activeInk).toBe("#000000");
    expect(dark.line).toBe("#FFFFFF");
    expect(themeFor(true, undefined, false)).toEqual(DARK);
    expect(themeFor(false, undefined, true)).toEqual(LIGHT);
  });

  test("on the sidebar's glass it wins over the glass's fills", () => {
    const look = glassLook(DEFAULT_GLASS, true, { available: true, drawing: true, untinted: false, tone: null });
    const theme = themeFor(true, look, true);
    expect(theme.active).toBe(DARK_HIGH_CONTRAST.active ?? "");
    expect(theme.activeInk).toBe("#000000");
    if (look.ink.light) expect(theme.line).toBe("#FFFFFF");
    else expect(theme.line).not.toBe("#FFFFFF");
  });

  test("a bright backdrop keeps the opaque high-contrast selection", () => {
    const look = glassLook({ ...DEFAULT_GLASS, opacity: 60 }, true, { available: true, drawing: true, tone: "#FFFFFF" });
    expect(look.backing).toBe(true);
    const theme = themeFor(true, look, true, { accent: "marmalade" });
    expect(theme.active).toBe(DARK_HIGH_CONTRAST.active ?? "");
    expect(contrast(theme.activeInk, theme.active)).toBeGreaterThanOrEqual(7);
  });

  test("Settings › Appearance sets it and says what the desktop said", () => {
    let state = stubState(false);
    const row = () => settingsSections(state, { ...context, desktopContrast: true })[0]?.groups.flatMap((g) => g.rows).find((r) => r.id === "contrast");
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
