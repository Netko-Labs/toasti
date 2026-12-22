import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { WindowKeyInfo } from "@mirinjs/metal";
import { engineCommands } from "../src/bridge/commands.ts";
import { parseChromiumVersion } from "../src/chromium-version.ts";
import { DEFAULT_SETTINGS, isFirstRun, loadSettings, parseSettings, prefsOf, serializeSettings, settingsSaver, writeSettings } from "../src/settings.ts";
import { keyAction } from "../src/shell/Shell.tsx";
import { titleFor, toUrl } from "../src/state/address.ts";
import { commandItems } from "../src/state/commands.ts";
import { draftFor } from "../src/state/spaces.ts";
import { activeTab, reduce } from "../src/state/reduce.ts";
import { ENGINES, shuffledEngines } from "../src/state/search.ts";
import { LICENCES, type SettingsContext, searchSettings, settingsSections, shortcutRows } from "../src/state/settings-page.ts";
import { ROW_SIZES } from "../src/shell/tab-rows.ts";
import { PALETTE } from "../src/palette.ts";
import { LIGHT, themeFor } from "../src/theme.ts";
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
    // Bookmarks and Extensions wait for Chrome's (the stub's own are its look: `stub-bookmarks.ts`).
    const names = (c: SettingsContext) => settingsSections({ ...stubState(), bookmarks: undefined, extensions: undefined }, c).map((s) => s.name);
    const always = ["Appearance", "Tabs", "Search", "Spaces", "Shortcuts", "Import", "System", "About"];
    expect(names(context())).toEqual(always);
    expect(names(context({ features: new Set(["clearData"]) }))).toEqual(always);
    const cleared: string[] = [];
    const clearing = context({ features: new Set(["clearData"]), clearData: (what, since) => cleared.push(`${what.join("+")}@${since}`), agents: [] });
    expect(names(clearing)).toEqual(["Appearance", "Tabs", "Search", "Spaces", "Privacy", "Shortcuts", "Import", "Agents", "System", "About"]);
    const privacy = settingsSections(stubState(), clearing).find((s) => s.id === "privacy");
    const hour = privacy?.groups[0]?.rows[0]?.control;
    if (hour?.kind !== "button" || typeof hour.action !== "function") throw new Error("Clear is a button that runs");
    expect(hour.confirm).toBe("Yes, clear");
    hour.action();
    expect(cleared).toEqual(["history+cookies+cache@hour"]);
  });

  test("Downloads shows Chrome's folder with Change…, or says a policy sets it", () => {
    // Bookmarks and Extensions wait for Chrome's (the stub's own are its look: `stub-bookmarks.ts`).
    const names = (c: SettingsContext) => settingsSections({ ...stubState(), bookmarks: undefined, extensions: undefined }, c).map((s) => s.name);
    const folder = { path: "/home/someone/Downloads", managed: false };
    // Only with a Chrome that takes the command and has said where.
    expect(names(context({ downloadFolder: folder }))).not.toContain("Downloads");
    expect(names(context({ features: new Set(["downloadFolder"]) }))).not.toContain("Downloads");
    let opened = 0;
    const c = context({ features: new Set(["downloadFolder"]), downloadFolder: folder, home: "/home/someone", chooseDownloadFolder: () => opened++ });
    expect(names(c)).toEqual(["Appearance", "Tabs", "Search", "Spaces", "Shortcuts", "Downloads", "Import", "System", "About"]);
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
    if (classic?.kind !== "switch" || typeof classic.action === "function" || Array.isArray(classic.action)) throw new Error("Classic is a switch");
    state = reduce(state, classic.action);
    expect(state.prefs.classic).toBe(true);
    const theme = find("theme")?.control;
    if (theme?.kind !== "themes") throw new Error("Theme is thumbnails");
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
    if (restore?.kind !== "switch" || typeof restore.action === "function" || Array.isArray(restore.action)) throw new Error("restore is a switch");
    state = reduce(state, restore.action);
    expect(state.prefs.restore).toBe(false);
  });

  test("Appearance: accent, glass, compact mode, tab rows and motion all change the state", () => {
    let state = stubState();
    const find = (id: string) =>
      settingsSections(state, context())
        .flatMap((s) => s.groups.flatMap((g) => g.rows))
        .find((r) => r.id === id)?.control;
    const accent = find("accent");
    if (accent?.kind !== "swatches") throw new Error("the accent is swatches");
    expect(accent.options.map((o) => o.id)).not.toContain("butter");
    expect(accent.options).toEqual(PALETTE.map(({ id, name, control, dark }) => ({ id, label: name, light: control, dark })));
    state = reduce(state, accent.pick("basil"));
    expect(state.prefs.accent).toBe("basil");
    const basil = PALETTE.find((entry) => entry.id === "basil");
    if (!basil) throw new Error("Missing Basil");
    expect(themeFor(false, undefined, false, { accent: "basil" })).toMatchObject({ accent: basil.light, accentInk: basil.light, focus: basil.light });
    expect(themeFor(true, undefined, false, { accent: "basil" })).toMatchObject({ accent: basil.light, accentInk: basil.dark });
    expect(themeFor(true).accentInk).toBe(themeFor(true, undefined, false, { accent: "sky" }).accentInk);
    expect(find("trueBlack")).toBeUndefined();
    // The sidebar's colour: its name, and the same panel as the Space's menu and the command bar.
    const glass = find("glass");
    if (glass?.kind !== "button" || Array.isArray(glass.action) || typeof glass.action === "function") throw new Error("the glass is a button");
    expect(glass.action).toEqual({ type: "customize", open: true });
    expect(settingsSections(reduce(state, { type: "setGlass", glass: { tint: "#7A3F8F", on: false } }), context())[0]?.groups.flatMap((g) => g.rows).find((r) => r.id === "glass")?.note).toBe("#7A3F8F, solid");
    state = reduce(state, glass.action);
    expect(state.customize).toBe(true);
    state = reduce(state, { type: "customize", open: false });
    const compact = find("compact");
    if (compact?.kind !== "switch" || typeof compact.action === "function" || Array.isArray(compact.action)) throw new Error("compact is a switch");
    expect(compact.on).toBe(false);
    state = reduce(state, compact.action);
    expect(state.sidebar).toBe("hidden");
    const rows = find("tabRows");
    if (rows?.kind !== "choice") throw new Error("tab rows is a choice");
    state = reduce(state, rows.pick("snug"));
    expect(ROW_SIZES[state.prefs.tabRows].height).toBe(28);
    state = reduce(state, rows.pick("large"));
    expect(ROW_SIZES[state.prefs.tabRows].text).toBeGreaterThan(ROW_SIZES.roomy.text);
    const motion = find("motion");
    if (motion?.kind !== "choice") throw new Error("motion is a choice");
    state = reduce(state, motion.pick("reduced"));
    expect(state.prefs.motion).toBe("reduced");
    // System › Reset puts the look back, keeping the engine.
    state = reduce(state, { type: "setPrefs", prefs: { search: "brave" } });
    const reset = find("reset");
    if (reset?.kind !== "button" || !Array.isArray(reset.action)) throw new Error("reset is a button of actions");
    expect(reset.confirm).toBe("Yes, reset");
    for (const action of reset.action) state = reduce(state, action);
    expect(state.prefs).toEqual({ ...prefsOf(DEFAULT_SETTINGS), search: "brave" });
    expect(state.glass).toEqual(DEFAULT_SETTINGS.glass);
    expect(state.sidebar).toBe("pinned");
  });

  test("Tabs offers sleep only with a Chrome that sleeps; Shortcuts lists the keys in the platform's notation", () => {
    const ids = (c: SettingsContext) =>
      settingsSections(stubState(), c)
        .find((s) => s.id === "tabs")
        ?.groups.flatMap((g) => g.rows.map((r) => r.id));
    expect(ids(context())).toEqual(["restore"]);
    expect(ids(context({ features: new Set(["sleep"]) }))).toEqual(["restore", "sleep"]);
    const keys = (platform: SettingsContext["platform"]) =>
      Object.fromEntries(shortcutRows(platform).flatMap((g) => g.keys.map((k) => [k.name, k.keys])));
    expect(keys("dashi")).toMatchObject({ "New tab": "❖T", "Open the tab closed last": "❖⇧T", "Switch Space": "⌃1–9" });
    expect(keys("linux")).toMatchObject({ "New tab": "Ctrl+T", "Open the tab closed last": "Ctrl+Shift+T", "Switch Space": "Alt+1–9" });
    expect(searchSettings(settingsSections(stubState(), context()), "downloads").flatMap((g) => g.rows.map((r) => r.name))).toContain("Downloads");
  });

  test("its search looks across every section", () => {
    const sections = settingsSections(stubState(), context());
    expect(searchSettings(sections, "classic").map((g) => g.title)).toEqual(["Appearance · Colour"]);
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
  for (const [id, shortcut, prefix] of [
    ["kagi", "!kagi", "https://kagi.com/search?q="],
    ["duckduckgo", "!ddg", "https://duckduckgo.com/?q="],
  ] as const) {
    test(`${id} as a saved engine or a one-off search with no default`, () => {
      const state = stubState(true);
      const row = searchSettings(settingsSections(state, context()), shortcut).flatMap((g) => g.rows)[0];
      if (row?.control.kind !== "radio") throw new Error("missing search engine");
      const picked = reduce(state, row.control.action);
      expect(picked.prefs.search).toBe(id);
      expect(parseSettings(serializeSettings({ ...DEFAULT_SETTINGS, search: id })).search).toBe(id);
      const words = "café & tea + 2";
      const url = prefix + "caf%C3%A9%20%26%20tea%20%2B%202";
      expect(toUrl(words, id)).toBe(url);
      expect(titleFor(url)).toBe(words);
      const command = { mode: "go" as const, query: `${shortcut} ${words}`, selected: 0, newTab: true, address: false };
      const item = commandItems({ ...state, command }, "mac")[0]!;
      expect(item.label).toContain(row.name);
      expect(engineCommands(state, item.action)).toEqual([{ type: "go", url }]);
      expect(reduce(state, item.action).prefs.search).toBeNull();
      const other = reduce(state, { type: "setPrefs", prefs: { search: "google" } });
      expect(engineCommands(other, commandItems({ ...other, command }, "mac")[0]!.action)).toEqual([{ type: "go", url }]);
      expect(reduce(other, item.action).prefs.search).toBe("google");
    });
  }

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
  test("legacy page preferences cannot turn off true black or change the chosen accent", () => {
    for (const trueBlack of [true, false]) {
      const parsed = parseSettings(JSON.stringify({ trueBlack, accent: "fig" }));
      expect(parsed.accent).toBe("fig");
      expect(parsed).not.toHaveProperty("trueBlack");
      expect(serializeSettings(parsed)).not.toContain("trueBlack");
      const prefs = prefsOf(parsed);
      expect(themeFor(true, undefined, false, prefs).page).toBe("#000000");
      expect(themeFor(true, undefined, true, prefs).page).toBe("#000000");
      expect(themeFor(false, undefined, false, prefs).page).toBe(LIGHT.page);
    }
  });

  test("prefs are kept, and what's wrong of them is the default", () => {
    const parsed = parseSettings(
      '{"classic":true,"search":"ecosia","restore":false,"cleanup":"1w","contrast":"high","sidebarSide":"right","sidebarWidth":312}',
    );
    expect(prefsOf(parsed)).toEqual({
      classic: true,
      search: "ecosia",
      restore: false,
      cleanup: "1w",
      contrast: "high",
      sidebarSide: "right",
      sidebarWidth: 312,
      accent: "pepper",
      tabRows: "roomy",
      motion: "full",
      pinnedExtensions: [],
      bookmarkFolder: null,
      libraryView: "grid",
    });
    expect(prefsOf(parseSettings('{"libraryView":"list"}')).libraryView).toBe("list");
    expect(prefsOf(parseSettings('{"libraryView":"tiles"}')).libraryView).toBe("grid");
    // Pinned extensions: Chrome's ids only, each once.
    const id = "ghbmnnjooekpmoecnnnilnnbdlolhkhi";
    expect(prefsOf(parseSettings(JSON.stringify({ pinnedExtensions: [id, "nope", id, 3] }))).pinnedExtensions).toEqual([id]);
    expect(prefsOf(parseSettings('{"accent":"jam","tabRows":"snug","motion":"reduced"}'))).toMatchObject({
      accent: "jam",
      tabRows: "snug",
      motion: "reduced",
    });
    expect(prefsOf(parseSettings('{"accent":"butter","tabRows":"tiny","motion":"none"}'))).toEqual(prefsOf(DEFAULT_SETTINGS));
    expect(
      prefsOf(parseSettings('{"classic":"yes","search":"altavista","restore":1,"cleanup":"2d","contrast":true,"sidebarSide":"top","sidebarWidth":"300"}')),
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

describe("Settings for bookmarks and extensions", () => {
  test("new bookmarks go to the folder picked, while it is one; developer mode switches Chrome's", () => {
    const c = { platform: "linux" as const, features: new Set<string>(), agents: null, chromium: "1" };
    const state = stubState();
    const sections = settingsSections(state, c);
    expect(sections.map((s) => s.name)).toContain("Bookmarks");
    const row = sections.find((s) => s.id === "bookmarks")?.groups[0]?.rows.find((r) => r.id === "bookmarkFolder");
    if (row?.control.kind !== "chips") throw new Error("no folder chips");
    expect(row.control.value).toBe("2");
    expect(row.control.pick("30")).toEqual({ type: "setPrefs", prefs: { bookmarkFolder: "30" } });
    expect(row.control.pick("2")).toEqual({ type: "setPrefs", prefs: { bookmarkFolder: null } });
    // ❖D puts the page there; once the folder has gone, in other bookmarks again.
    const picked = { ...state, prefs: { ...state.prefs, bookmarkFolder: "30" } };
    const tab = activeTab(picked);
    const page = { ...picked, bookmarks: { ...picked.bookmarks!, other: { ...picked.bookmarks!.other, children: picked.bookmarks!.other.children!.map((child) => ({ ...child, children: child.children?.filter((mark) => mark.url !== tab?.url) })).filter((child) => child.url !== tab?.url) } } };
    expect(engineCommands({ ...page, engine: true }, { type: "bookmarkPage" })).toEqual([{ type: "bookmarkAdd", parent: "30", title: tab!.title, url: tab!.url }]);
    const gone = reduce(page, { type: "removeBookmark", id: "30" });
    expect(engineCommands({ ...gone, engine: true }, { type: "bookmarkPage" })).toEqual([{ type: "bookmarkAdd", parent: "2", title: tab!.title, url: tab!.url }]);
    const dev = settingsSections(state, c).find((s) => s.id === "extensions")?.groups[0]?.rows.find((r) => r.id === "developerMode");
    expect(dev?.control).toEqual({ kind: "switch", on: false, action: { type: "developerMode", on: true } });
    expect(prefsOf(parseSettings('{"bookmarkFolder":"30"}')).bookmarkFolder).toBe("30");
    expect(prefsOf(parseSettings('{"bookmarkFolder":"../x"}')).bookmarkFolder).toBeNull();
  });
});
