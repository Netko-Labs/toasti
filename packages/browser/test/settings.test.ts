import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_GLASS } from "../src/glass.ts";
import {
  DEFAULT_SETTINGS,
  loadSettings,
  parseSettings,
  type Settings,
  settingsPath,
  settingsSaver,
  writeSettings,
} from "../src/settings.ts";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
const scratch = (): string => {
  const dir = mkdtempSync(join(tmpdir(), "toasti-settings-"));
  dirs.push(dir);
  return dir;
};

describe("the settings file", () => {
  test("lives in the platform's config folder", () => {
    expect(settingsPath({ XDG_CONFIG_HOME: "/x/config" }, "linux", "/home/a")).toBe("/x/config/toasti/settings.json");
    expect(settingsPath({}, "linux", "/home/a")).toBe("/home/a/.config/toasti/settings.json");
    // A relative XDG_CONFIG_HOME is ignored, as the spec says.
    expect(settingsPath({ XDG_CONFIG_HOME: "rel" }, "linux", "/home/a")).toBe("/home/a/.config/toasti/settings.json");
    expect(settingsPath({}, "darwin", "/Users/a")).toBe("/Users/a/Library/Application Support/Toasti/settings.json");
    expect(settingsPath({ APPDATA: "C:/Users/a/AppData/Roaming" }, "win32", "C:/Users/a")).toBe(
      join("C:/Users/a/AppData/Roaming", "Toasti", "settings.json"),
    );
    expect(settingsPath({ TOASTI_SETTINGS: "/tmp/s.json" }, "linux", "/home/a")).toBe("/tmp/s.json");
  });

  test("reads what is valid and defaults the rest", () => {
    expect(parseSettings("not json")).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings("[1]").glass).toEqual(DEFAULT_GLASS);
    expect(parseSettings('{"theme":"dark","sidebar":"hidden","glass":{"tint":"broth","opacity":70}}')).toEqual({
      ...DEFAULT_SETTINGS,
      theme: "dark",
      sidebar: "hidden",
      glass: { ...DEFAULT_GLASS, tint: "crust", opacity: 70 },
    });
    expect(parseSettings('{"theme":"sepia","sidebar":"peek"}')).toEqual(DEFAULT_SETTINGS);
  });

  test("writes and loads back; a missing file is the defaults", () => {
    const path = join(scratch(), "nested", "settings.json");
    expect(loadSettings(path)).toEqual(DEFAULT_SETTINGS);
    const settings: Settings = {
      ...DEFAULT_SETTINGS,
      theme: "light",
      sidebar: "hidden",
      glass: { on: false, tint: "peppermint", opacity: 50, blur: "thin" },
    };
    expect(writeSettings(settings, path)).toBe(true);
    expect(loadSettings(path)).toEqual(settings);
    expect(JSON.parse(readFileSync(path, "utf8")).version).toBe(1);
    writeFileSync(path, "{");
    expect(loadSettings(path)).toEqual(DEFAULT_SETTINGS);
  });

  test("saves a moment after the last change, and nothing unchanged", () => {
    const written: Settings[] = [];
    const timers: (() => void)[] = [];
    const fake = {
      set: ((fn: () => void) => {
        timers.push(fn);
        return timers.length;
      }) as unknown as typeof setTimeout,
      clear: (() => {}) as typeof clearTimeout,
    };
    const saver = settingsSaver((s) => written.push(s), DEFAULT_SETTINGS, 400, fake);
    saver.save(DEFAULT_SETTINGS);
    saver.flush();
    expect(written).toEqual([]);
    const dark: Settings = { ...DEFAULT_SETTINGS, theme: "dark" };
    const hidden: Settings = { ...dark, sidebar: "hidden" };
    saver.save(dark);
    saver.save(hidden);
    timers.at(-1)?.();
    expect(written).toEqual([hidden]);
    saver.flush();
    expect(written).toEqual([hidden]);
  });
});
