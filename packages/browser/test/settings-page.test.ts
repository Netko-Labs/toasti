import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { WindowKeyInfo } from "@mirinjs/metal";
import { engineCommands } from "../src/bridge/commands.ts";
import { parseChromiumVersion } from "../src/chromium-version.ts";
import { DEFAULT_SETTINGS, isFirstRun, loadSettings, parseSettings, prefsOf, settingsSaver, writeSettings } from "../src/settings.ts";
import { keyAction } from "../src/shell/Shell.tsx";
import { titleFor, toUrl } from "../src/state/address.ts";
import { commandItems } from "../src/state/commands.ts";
import { draftFor } from "../src/state/spaces.ts";
import { activeTab, reduce } from "../src/state/reduce.ts";
import { ENGINES, shuffledEngines } from "../src/state/search.ts";
import { LICENCES, type SettingsContext, searchSettings, settingsSections } from "../src/state/settings-page.ts";
import { stubState } from "../src/state/stub.ts";
import { homeShort, parentFolder, subfolders } from "../src/state/folders.ts";
import { prepareStartup, sessionsFolder } from "../src/startup.ts";

const context = (change: Partial<SettingsContext> = {}): SettingsContext => ({
  platform: "dashi",
  features: new Set(),
  agents: null,
  chromium: "158.0.8127.107",
  ...change,
});

const key = (k: string, mods: Partial<WindowKeyInfo> = {}): WindowKeyInfo => ({
  key: k,
  ctrl: false,
  alt: false,
  shift: false,
  meta: false,
  repeat: false,
  ...mods,
});

const scratch = (): string => mkdtempSync(join(tmpdir(), "toasti-pages-"));

describe("Settings", () => {
  test("shows only what works: Privacy with a Chrome that clears, Agents with agents running", () => {
    const names = (c: SettingsContext) => settingsSections(stubState(), c).map((s) => s.name);
    expect(names(context())).toEqual(["Appearance", "Search", "Spaces", "Startup", "About"]);
    expect(names(context({ features: new Set(["clearData"]) }))).toEqual(["Appearance", "Search", "Spaces", "Startup", "About"]);
    const cleared: string[] = [];
    const clearing = context({ features: new Set(["clearData"]), clearData: (what, since) => cleared.push(`${what.join("+")}@${since}`), agents: [] });
    expect(names(clearing)).toEqual(["Appearance", "Search", "Spaces", "Startup", "Privacy", "Agents", "About"]);
    const privacy = settingsSections(stubState(), clearing).find((s) => s.id === "privacy");
    const hour = privacy?.groups[0]?.rows[0]?.control;
    if (hour?.kind !== "button" || typeof hour.action !== "function") throw new Error("Clear is a button that runs");
    expect(hour.confirm).toBe("Yes, clear");
    hour.action();
    expect(cleared).toEqual(["history+cookies+cache@hour"]);
  });

  test("Downloads shows Chrome's folder with Change…, or says a policy sets it", () => {
    const names = (c: SettingsContext) => settingsSections(stubState(), c).map((s) => s.name);
    const folder = { path: "/home/someone/Downloads", managed: false };
    // Only with a Chrome that takes the command and has said where.
    expect(names(context({ downloadFolder: folder }))).not.toContain("Downloads");
    expect(names(context({ features: new Set(["downloadFolder"]) }))).not.toContain("Downloads");
    let opened = 0;
    const c = context({ features: new Set(["downloadFolder"]), downloadFolder: folder, home: "/home/someone", chooseDownloadFolder: () => opened++ });
    expect(names(c)).toEqual(["Appearance", "Search", "Spaces", "Startup", "Downloads", "About"]);
    const row = settingsSections(stubState(), c).find((s) => s.id === "downloads")?.groups[0]?.rows[0];
    expect(row?.note).toStartWith("~/Downloads.");
    if (row?.control.kind !== "button" || typeof row.control.action !== "function") throw new Error("Change… is a button that runs");
    row.control.action();
    expect(opened).toBe(1);
    const managed = context({ features: new Set(["downloadFolder"]), downloadFolder: { ...folder, managed: true }, chooseDownloadFolder: () => opened++ });
    const fixed = settingsSections(stubState(), managed).find((s) => s.id === "downloads")?.groups[0]?.rows[0];
    expect(fixed?.control.kind).toBe("none");
    expect(fixed?.note).toContain("organization");
  });

  test("the folder picker lists visible folders in order, and goes up to the top", () => {
    const root = scratch();
    for (const name of ["b", "A", "c10", "c9", ".hidden"]) mkdirSync(join(root, name));
    writeFileSync(join(root, "file.txt"), "");
    expect(subfolders(root)).toEqual(["A", "b", "c9", "c10"]);
    expect(subfolders(join(root, "missing"))).toEqual([]);
    expect(parentFolder("/home/someone")).toBe("/home");
    expect(parentFolder("/")).toBeNull();
    expect(homeShort("/home/someone/Downloads", "/home/someone")).toBe("~/Downloads");
    expect(homeShort("/home/someone", "/home/someone")).toBe("~");
    expect(homeShort("/home/someoneelse", "/home/someone")).toBe("/home/someoneelse");
  });

  test("Agents lists the grants, each with Revoke", () => {
    let revoked = "";
    const sections = settingsSections(
      stubState(),
      context({ agents: [{ key: "k", name: "claude-code", program: "/usr/bin/claude", scopes: ["Read pages"], since: "", revoke: () => (revoked = "k") }] }),
    );
    const row = sections.find((s) => s.id === "agents")?.groups[0]?.rows[0];
    expect(row).toMatchObject({ name: "claude-code", note: "Read pages · /usr/bin/claude" });
    if (row?.control.kind !== "button" || typeof row.control.action !== "function") throw new Error("Revoke runs");
    row.control.action();
    expect(revoked).toBe("k");
  });

  test("its rows change the state: theme, Classic, engine, cleanup and restore", () => {
    let state = stubState();
    const find = (id: string) =>
      settingsSections(state, context())
        .flatMap((s) => s.groups.flatMap((g) => g.rows))
        .find((r) => r.id === id);
    const classic = find("classic")?.control;
    if (classic?.kind !== "switch" || typeof classic.action === "function") throw new Error("Classic is a switch");
    state = reduce(state, classic.action);
    expect(state.prefs.classic).toBe(true);
    const theme = find("theme")?.control;
    if (theme?.kind !== "choice") throw new Error("Theme is a choice");
    state = reduce(state, theme.pick("dark"));
    expect(state.theme).toBe("dark");
    const ecosia = find("engine:ecosia")?.control;
    if (ecosia?.kind !== "radio") throw new Error("engines are radios");
    expect(ecosia.on).toBe(false);
    state = reduce(state, ecosia.action);
    expect(state.prefs.search).toBe("ecosia");
    const cleanup = find("cleanup")?.control;
    if (cleanup?.kind !== "choice") throw new Error("cleanup is a choice");
    state = reduce(state, cleanup.pick("1d"));
    expect(draftFor(state, null).cleanup).toBe("1d");
    const restore = find("restore")?.control;
    if (restore?.kind !== "switch" || typeof restore.action === "function") throw new Error("restore is a switch");
    state = reduce(state, restore.action);
    expect(state.prefs.restore).toBe(false);
  });

  test("its search looks across every section", () => {
    const sections = settingsSections(stubState(), context());
    expect(searchSettings(sections, "classic").map((g) => g.title)).toEqual(["Appearance · Window"]);
    expect(searchSettings(sections, "brave").flatMap((g) => g.rows.map((r) => r.name))).toEqual(["Brave Search"]);
    expect(searchSettings(sections, "zzz")).toEqual([]);
    expect(searchSettings(sections, "  ")).toEqual([]);
  });

  test("opens as Toasti's own page from ❖, and the command bar, once per Space", () => {
    expect(keyAction(stubState(), "dashi", key(",", { meta: true }))).toEqual({ type: "openPage", page: "settings" });
    let state = reduce(stubState(), { type: "openPage", page: "settings" });
    expect(activeTab(state)).toMatchObject({ url: "toasti:settings", title: "Settings" });
    const id = activeTab(state)?.id;
    state = reduce(reduce(state, { type: "activate", tab: "kombu" }), { type: "openPage", page: "settings" });
    expect(activeTab(state)?.id).toBe(id);
    const open = reduce(stubState(), { type: "openCommand", newTab: false });
    expect(commandItems(reduce(open, { type: "query", text: "settings" }), "dashi").map((i) => i.label)).toContain("Settings");
  });

  test("About names the pinned Chromium", () => {
    expect(parseChromiumVersion("# x\nCHROMIUM_VERSION=158.0.8127.107\nUNGOOGLED_TAG=1\n")).toBe("158.0.8127.107");
    expect(parseChromiumVersion("")).toBeNull();
  });
});

describe("search engines", () => {
  test("typed words search with the engine picked", () => {
    expect(toUrl("miso soup", "ecosia")).toBe("https://www.ecosia.org/search?q=miso%20soup");
    expect(toUrl("example.com", "google")).toBe("https://example.com");
    expect(titleFor("https://search.brave.com/search?q=miso%20soup")).toBe("miso soup");
    expect(titleFor("https://www.startpage.com/do/search?q=a+b&x=1")).toBe("a b");
  });

  test("they are offered shuffled, every one of them", () => {
    const order = shuffledEngines(() => 0).map((e) => e.id);
    expect(order).not.toEqual(ENGINES.map((e) => e.id));
    expect([...order].sort()).toEqual(ENGINES.map((e) => e.id).sort());
  });

  test("with none picked, the first search asks, then goes; an address goes at once", () => {
    let state = stubState(true);
    expect(state.prefs.search).toBeNull();
    const search = { type: "go", text: "miso soup", newTab: true } as const;
    expect(engineCommands(state, search)).toEqual([]);
    state = reduce(state, search);
    expect(state.askEngine).toEqual({ query: "miso soup", newTab: true });
    expect(keyAction(state, "dashi", key("escape"))).toEqual({ type: "cancelEngine" });
    const pick = { type: "pickEngine", engine: "brave" } as const;
    expect(engineCommands(state, pick)).toEqual([{ type: "go", url: "https://search.brave.com/search?q=miso%20soup" }]);
    state = reduce(state, pick);
    expect(state.askEngine).toBeNull();
    expect(state.prefs.search).toBe("brave");
    const address = reduce(stubState(true), { type: "go", text: "example.com", newTab: true });
    expect(address.askEngine).toBeNull();
    expect(engineCommands(stubState(true), { type: "go", text: "example.com", newTab: true })).toEqual([{ type: "go", url: "https://example.com" }]);
  });
});

describe("first run and the settings file", () => {
  test("prefs are kept, and what's wrong of them is the default", () => {
    const parsed = parseSettings(
      '{"classic":true,"search":"ecosia","restore":false,"cleanup":"1w","contrast":"high","sidebarSide":"right"}',
    );
    expect(prefsOf(parsed)).toEqual({
      classic: true,
      search: "ecosia",
      restore: false,
      cleanup: "1w",
      contrast: "high",
      sidebarSide: "right",
    });
    expect(
      prefsOf(parseSettings('{"classic":"yes","search":"altavista","restore":1,"cleanup":"2d","contrast":true,"sidebarSide":"top"}')),
    ).toEqual(prefsOf(DEFAULT_SETTINGS));
    expect(DEFAULT_SETTINGS.sidebarSide).toBe("left");
    const path = join(scratch(), "settings.json");
    writeSettings(parsed, path);
    expect(loadSettings(path)).toEqual(parsed);
  });

  test("first run is no settings file; it writes one once it's over, even with nothing changed", () => {
    const path = join(scratch(), "settings.json");
    expect(isFirstRun(path)).toBe(true);
    const written: unknown[] = [];
    const saver = settingsSaver((s) => written.push(s), null);
    saver.save(DEFAULT_SETTINGS);
    saver.flush();
    expect(written.length).toBe(1);
    writeFileSync(path, "{");
    expect(isFirstRun(path)).toBe(false);
  });

  test("the welcome holds the keys until it's over", () => {
    const state = { ...stubState(), welcome: true };
    expect(keyAction(state, "dashi", key("t", { meta: true }))).toBeNull();
    expect(reduce(state, { type: "welcomed" }).welcome).toBe(false);
  });

  test("starting fresh forgets Chrome's last session; continuing keeps it", () => {
    const profile = scratch();
    mkdirSync(sessionsFolder(profile), { recursive: true });
    writeFileSync(join(sessionsFolder(profile), "Session_1"), "x");
    prepareStartup(profile, true);
    expect(existsSync(sessionsFolder(profile))).toBe(true);
    prepareStartup(profile, false);
    expect(existsSync(sessionsFolder(profile))).toBe(false);
  });
});

describe("the title font", () => {
  test("Bricolage Grotesque ships with its licence, and About names it", () => {
    const fonts = join(import.meta.dir, "../assets/fonts");
    expect(existsSync(join(fonts, "BricolageGrotesque.ttf"))).toBe(true);
    expect(Bun.file(join(fonts, "OFL.txt")).size).toBeGreaterThan(0);
    expect(LICENCES.find((item) => item.name.startsWith("Bricolage Grotesque"))?.licence).toBe("SIL Open Font License 1.1");
  });
});
