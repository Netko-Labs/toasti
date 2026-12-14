import { describe, expect, test } from "bun:test";
import type { ChromeSettings, ChromeSettingsState } from "../src/state/chrome-settings.ts";
import { reduce } from "../src/state/reduce.ts";
import {
  type Control,
  type Row,
  type Section,
  type SettingsContext,
  type SettingsLocal,
  NO_LOCAL,
  addableLanguages,
  searchSettings,
  settingsSections,
  shownSites,
  siteNote,
} from "../src/state/settings-page.ts";
import { stubChromeSettings, stubSetLanguages, stubSetSpellCheck } from "../src/state/stub-chrome-settings.ts";
import { stubState } from "../src/state/stub.ts";

/** A Chrome that records what Settings asks of it. */
function chrome(change: Partial<ChromeSettingsState> = {}): { settings: ChromeSettings; asked: string[] } {
  const asked: string[] = [];
  const settings: ChromeSettings = {
    ...stubChromeSettings(),
    ...change,
    refreshSites: () => asked.push("sites"),
    forgetSite: (site) => asked.push(`forget ${site}`),
    setLanguages: (languages) => asked.push(`languages ${languages.join(",")}`),
    setSpellCheck: (on, languages) => asked.push(`spellCheck ${on}${languages ? ` ${languages.join(",")}` : ""}`),
    setAskWhereToSave: (on) => asked.push(`ask ${on}`),
  };
  return { settings, asked };
}

const FEATURES = ["sites", "languages", "downloadAsk", "downloadFolder"];

function sections(settings: ChromeSettings, change: Partial<SettingsContext> = {}, local: SettingsLocal = NO_LOCAL): { all: Section[]; set: Partial<SettingsLocal>[] } {
  const set: Partial<SettingsLocal>[] = [];
  const context: SettingsContext = {
    platform: "linux",
    features: new Set(FEATURES),
    agents: null,
    chromium: "1",
    chrome: settings,
    downloadFolder: { path: "/home/me/Downloads", managed: false },
    home: "/home/me",
    local,
    setLocal: (c) => set.push(c),
    ...change,
  };
  return { all: settingsSections({ ...stubState(), bookmarks: undefined, extensions: undefined }, context), set };
}

const rowsOf = (section: Section | undefined): Row[] => section?.groups.flatMap((group) => group.rows) ?? [];
const find = (all: Section[], id: string): Section | undefined => all.find((section) => section.id === id);
const press = (control: Control | undefined): void => {
  if (control?.kind === "switch" || control?.kind === "button") {
    const action = control.action;
    if (typeof action !== "function") throw new Error("not the page's own call");
    action();
    return;
  }
  throw new Error(`can't press ${control?.kind}`);
};

describe("Settings › Sites, Languages and Downloads, from Chrome", () => {
  test("show only with a Chrome that offers them, in the board's order", () => {
    const { settings } = chrome();
    expect(sections(settings).all.map((s) => s.name)).toEqual([
      "Appearance",
      "Tabs",
      "Search",
      "Spaces",
      "Sites",
      "Shortcuts",
      "Downloads",
      "Languages",
      "Import",
      "System",
      "About",
    ]);
    const none = sections(settings, { features: new Set(["downloadFolder"]) }).all;
    expect(none.map((s) => s.id)).not.toContain("sites");
    expect(none.map((s) => s.id)).not.toContain("languages");
    expect(rowsOf(find(none, "downloads")).map((r) => r.id)).toEqual(["downloadFolder"]);
  });

  test("Sites lists each site with what it keeps in words, biggest first, with Forget asking first", () => {
    const { settings, asked } = chrome();
    const rows = rowsOf(find(sections(settings).all, "sites"));
    const sites = rows.filter((r) => r.id.startsWith("site:"));
    expect(sites.map((r) => r.name)).toEqual(["kettle.example", "brothnotes.org", "kombu.shop", "misoworks.example", "noodle.example"]);
    expect(sites[1]?.note).toBe("14 cookies · 2.1 MB · Notifications: Allowed");
    expect(sites[3]?.note).toBe("3 cookies · 96 kB · Camera: Allowed · Microphone: Allowed");
    expect(sites[4]?.note).toBe("Sound: Blocked");
    const forget = sites[2]?.control;
    if (forget?.kind !== "button") throw new Error("Forget is a button");
    expect(forget.confirm).toBe("Yes, forget");
    expect(forget.danger).toBe(true);
    press(forget);
    expect(asked).toEqual(["forget kombu.shop"]);
  });

  test("Sites' search narrows the list, says when nothing matches, and is left out of the page's own search", () => {
    const { settings } = chrome();
    const { all, set } = sections(settings, {}, { siteQuery: "camera", adding: null });
    const rows = rowsOf(find(all, "sites"));
    expect(rows.filter((r) => r.id.startsWith("site:")).map((r) => r.name)).toEqual(["misoworks.example"]);
    const search = rows.find((r) => r.control.kind === "search")?.control;
    if (search?.kind !== "search") throw new Error("no search");
    search.change("kombu");
    expect(set).toEqual([{ siteQuery: "kombu" }]);
    expect(rowsOf(find(sections(settings, {}, { siteQuery: "rye", adding: null }).all, "sites")).map((r) => r.name)).toContain("No site matches “rye”");
    expect(shownSites(settings.sites ?? [], "BROTH").map((s) => s.site)).toEqual(["brothnotes.org"]);
    const found = searchSettings(all, "search sites");
    expect(found.flatMap((g) => g.rows).some((r) => r.control.kind === "search")).toBe(false);
    expect(searchSettings(sections(settings).all, "kettle").flatMap((g) => g.rows).map((r) => r.name)).toContain("kettle.example");
  });

  test("Sites says it is asking until Chrome answers, and when nothing is kept", () => {
    expect(rowsOf(find(sections(chrome({ sites: null }).settings).all, "sites")).map((r) => r.name)).toEqual(["Asking Chrome…"]);
    expect(rowsOf(find(sections(chrome({ sites: [] }).settings).all, "sites")).map((r) => r.name)).toContain("No site keeps data or permissions");
    expect(siteNote({ site: "a.example", cookies: 1, bytes: 0, entries: 1, permissions: [] })).toBe("1 cookie");
    expect(siteNote({ site: "a.example", cookies: 0, bytes: 0, entries: 2, permissions: [] })).toBe("Some site data");
  });

  test("Languages moves, removes and adds, never a policy's, and never the last one", () => {
    const { settings, asked } = chrome({
      languages: { ...stubChromeSettings().languages!, languages: ["de", "en-GB", "es", "fr"], forced: ["de"] },
    });
    const rows = rowsOf(find(sections(settings).all, "languages"));
    const de = rows.find((r) => r.id === "language:de");
    expect(de?.control).toEqual({ kind: "text", text: "Managed" });
    expect(de?.note).toBe("Deutsch · Your organization adds this one");
    const english = rows.find((r) => r.id === "language:en-GB")?.control;
    if (english?.kind !== "actions") throw new Error("no buttons");
    expect(english.items.map((i) => [i.label, i.disabled])).toEqual([
      ["Move English (United Kingdom) up", true],
      ["Move English (United Kingdom) down", false],
      ["Remove English (United Kingdom)", false],
    ]);
    const french = rows.find((r) => r.id === "language:fr")?.control;
    if (french?.kind !== "actions") throw new Error("no buttons");
    for (const item of french.items) if (!item.disabled && typeof item.press === "function") item.press();
    expect(asked).toEqual(["languages en-GB,fr,es", "languages en-GB,es"]);
  });

  test("“Add…” opens a list to search, and adding sends the new order", () => {
    const { settings, asked } = chrome();
    const { all, set } = sections(settings);
    press(rowsOf(find(all, "languages")).find((r) => r.id === "language:add")?.control);
    expect(set).toEqual([{ adding: "" }]);
    const open = rowsOf(find(sections(settings, {}, { siteQuery: "", adding: "span" }).all, "languages"));
    expect(open.filter((r) => r.id.startsWith("language:add:")).map((r) => r.name)).toEqual(["Spanish (Latin America)"]);
    press(open.find((r) => r.id === "language:add:es-419")?.control);
    expect(asked).toEqual(["languages en-GB,es,fr,es-419"]);
    expect(addableLanguages(settings.languages!, "").map((l) => l.code)).not.toContain("en-GB");
  });

  test("spell check turns on and off, picks its dictionaries, and shows a policy's as managed", () => {
    const { settings, asked } = chrome();
    const rows = rowsOf(find(sections(settings).all, "languages"));
    expect(rows.filter((r) => r.id.startsWith("spellCheck:")).map((r) => [r.name, r.control.kind === "switch" && r.control.on])).toEqual([
      ["English (United Kingdom)", true],
      ["Spanish", false],
      ["French", false],
    ]);
    press(rows.find((r) => r.id === "spellCheck")?.control);
    press(rows.find((r) => r.id === "spellCheck:es")?.control);
    press(rows.find((r) => r.id === "spellCheck:en-GB")?.control);
    expect(asked).toEqual(["spellCheck false", "spellCheck true en-GB,es", "spellCheck true "]);
    const off = rowsOf(find(sections(chrome({ languages: { ...settings.languages!, spellCheck: false } }).settings).all, "languages"));
    expect(off.filter((r) => r.id.startsWith("spellCheck:"))).toEqual([]);
    const managed = rowsOf(find(sections(chrome({ languages: { ...settings.languages!, spellCheckManaged: true } }).settings).all, "languages"));
    expect(managed.find((r) => r.id === "spellCheck")?.control).toEqual({ kind: "text", text: "Managed" });
  });

  test("Downloads asks where to save, switched or shown as managed", () => {
    const { settings, asked } = chrome();
    const rows = rowsOf(find(sections(settings).all, "downloads"));
    const ask = rows.find((r) => r.id === "downloadAsk");
    expect(ask?.name).toBe("Ask where to save each file");
    press(ask?.control);
    expect(asked).toEqual(["ask true"]);
    const on = rowsOf(find(sections(chrome({ ask: { on: true, managed: false } }).settings).all, "downloads"));
    expect(on.find((r) => r.id === "downloadFolder")?.note).toBe("~/Downloads, unless you pick another place for a file.");
    const managed = rowsOf(find(sections(chrome({ ask: { on: true, managed: true } }).settings).all, "downloads"));
    expect(managed.find((r) => r.id === "downloadAsk")?.control).toEqual({ kind: "text", text: "Managed" });
  });

  test("“All site settings” opens Settings at Sites, again each time", () => {
    const state = stubState();
    const once = reduce(state, { type: "openPage", page: "settings", section: "sites" });
    expect(once.settingsAt).toEqual({ section: "sites", n: 1 });
    const twice = reduce(once, { type: "openPage", page: "settings", section: "sites" });
    expect(twice.settingsAt).toEqual({ section: "sites", n: 2 });
    expect(twice.spaces.flatMap((s) => s.tabs).filter((t) => t.url === "toasti:settings")).toHaveLength(1);
  });

  test("the stub changes its own as Chrome would", () => {
    const languages = stubChromeSettings().languages!;
    expect(stubSetLanguages(languages, ["fr", "xx", "fr"]).languages).toEqual(["fr"]);
    expect(stubSetLanguages(languages, ["fr"]).spellCheckLanguages).toEqual([]);
    expect(stubSetSpellCheck(languages, true, ["es", "ja", "de"]).spellCheckLanguages).toEqual(["es"]);
  });
});
