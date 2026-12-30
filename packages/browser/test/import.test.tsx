import { Database } from "bun:sqlite";
import { afterAll, describe, expect, test } from "bun:test";
import { type NativeTransport, render } from "@mirinjs/metal";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { EngineTab } from "../src/bridge/protocol.ts";
import { engineCommands } from "../src/bridge/commands.ts";
import { readArc } from "../src/import/arc.ts";
import { chromiumHistoryPages, readChromiumBookmarks, readChromium } from "../src/import/chromium.ts";
import { arcFolder, findBrowsers } from "../src/import/find.ts";
import { decodeMozLz4, firefoxHistoryCount, readFirefoxBookmarks, readFirefoxSession, readZenTables } from "../src/import/firefox.ts";
import { colorFor, iconFor } from "../src/import/map.ts";
import { readProfile } from "../src/import/profile.ts";
import { appIcon } from "../src/import/app-icons.ts";
import { readSafari } from "../src/import/safari.ts";
import { importLibrary } from "../src/bridge/commands.ts";
import { keptBy } from "../src/import/kept.ts";
import { anyPicked, choicesFor, firstPick, ImportLayer, importLines } from "../src/shell/ImportSheet.tsx";
import { freeName, importCounts, type ImportPicks } from "../src/state/import.ts";
import { commandItems } from "../src/state/commands.ts";
import { reduce } from "../src/state/reduce.ts";
import { stubState } from "../src/state/stub.ts";
import type { Action, BrowserState } from "../src/state/types.ts";

const FIXTURE = join(import.meta.dir, "fixtures", "import", "arc");
const arcText = readFileSync(join(FIXTURE, "StorableSidebar.json"), "utf8");
const scratch = mkdtempSync(join(tmpdir(), "toasti-import-test-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

const ALL: ImportPicks = { spaces: true, tabs: true, favorites: true };
const run = (state: BrowserState, ...actions: Action[]): BrowserState => actions.reduce(reduce, state);

/** A mozLz4 file of literals only (a valid last LZ4 sequence). */
function mozLz4(text: string): Uint8Array {
  const data = new TextEncoder().encode(text);
  const head = [...new TextEncoder().encode("mozLz40\0"), data.length & 255, (data.length >> 8) & 255, (data.length >> 16) & 255, data.length >>> 24];
  const lengths: number[] = [];
  if (data.length >= 15) {
    let rest = data.length - 15;
    while (rest >= 255) {
      lengths.push(255);
      rest -= 255;
    }
    lengths.push(rest);
  }
  return new Uint8Array([...head, Math.min(15, data.length) << 4, ...lengths, ...data]);
}

const engineTab = (id: number, url: string, active = false): EngineTab => ({
  id,
  window: 1,
  title: "",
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

describe("Arc", () => {
  const arc = readArc(arcText);

  test("reads its Spaces with their icons, colours, pinned tabs and folders", () => {
    expect(arc.spaces.map((s) => s.name)).toEqual(["Work", "Bake club"]);
    const [work, bake] = arc.spaces;
    expect(work?.icon).toBe("briefcase");
    expect(work?.color).toEqual({ r: 38, g: 102, b: 173 });
    expect(bake?.icon).toBe("🌱");
    expect(bake?.color).toEqual({ r: 77, g: 140, b: 51 });
    expect(work?.pinned).toEqual([{ title: "Board — Example", url: "https://board.example.com/team", name: "Team board" }]);
    // A folder in a folder is a folder of its own, named by its path; a bookmarklet isn't a page.
    expect(work?.folders).toEqual([
      { name: "Docs", tabs: [{ title: "Handbook", url: "https://docs.example.com/handbook" }] },
      { name: "Docs › Specs", tabs: [{ title: "Oven spec", url: "https://docs.example.com/specs/oven" }] },
    ]);
    expect(work?.open).toBe(2);
    expect(bake?.pinned.map((t) => t.url)).toEqual(["https://crumb.example/starter"]);
  });

  test("reads the Favorites and says what it skipped", () => {
    expect(arc.favorites.map((f) => f.title)).toEqual(["Inbox", "Calendar"]);
    expect(arc.notes).toContain("Arc: 1 pages that aren't web addresses skipped.");
    expect(arc.notes).toContain("Arc: 1 split views skipped.");
  });

  test("a broken or foreign file gives nothing, and says so", () => {
    expect(readArc("{").notes).toEqual(["StorableSidebar.json is not JSON."]);
    expect(readArc("{}").spaces).toEqual([]);
  });

  test("is found in a folder copied from a Mac, or the Arc folder above it", () => {
    expect(arcFolder(FIXTURE)?.sidebar).toBe(join(FIXTURE, "StorableSidebar.json"));
    const copy = join(scratch, "copied-sidebar");
    mkdirSync(copy);
    expect(arcFolder(copy)).toBeNull();
    mkdirSync(join(copy, "Arc"));
    const sidebar = join(copy, "Arc", "StorableSidebar.json");
    writeFileSync(sidebar, arcText);
    expect(arcFolder(copy)?.sidebar).toBe(sidebar);
    const profile = readProfile(arcFolder(FIXTURE)!);
    expect(profile.spaces).toHaveLength(2);
  });
});

describe("the Chromium family", () => {
  test("reads bookmarks with their folders, web addresses only", () => {
    const text = JSON.stringify({
      roots: {
        bookmark_bar: {
          type: "folder",
          children: [
            { type: "url", name: "Flour", url: "https://flour.example/" },
            { type: "folder", name: "Recipes", children: [{ type: "url", name: "", url: "https://www.rye.example/loaf" }] },
            { type: "url", name: "Settings", url: "chrome://settings" },
          ],
        },
        other: { type: "folder", children: [{ type: "url", name: "Later", url: "http://later.example/" }] },
      },
    });
    expect(readChromiumBookmarks(text)).toEqual([
      { title: "Flour", url: "https://flour.example/", path: ["Bookmarks bar"] },
      { title: "rye.example", url: "https://www.rye.example/loaf", path: ["Bookmarks bar", "Recipes"] },
      { title: "Later", url: "http://later.example/", path: ["Other bookmarks"] },
    ]);
    expect(readChromiumBookmarks("not json")).toEqual([]);
  });

  test("counts history from a copy, and finds the profiles", () => {
    const home = join(scratch, "home-chromium");
    const profile = join(home, ".config", "BraveSoftware", "Brave-Browser", "Default");
    mkdirSync(profile, { recursive: true });
    mkdirSync(join(home, ".config", "BraveSoftware", "Brave-Browser", "Crashpad"), { recursive: true });
    writeFileSync(join(profile, "Bookmarks"), JSON.stringify({ roots: { bookmark_bar: { type: "folder", children: [{ type: "url", name: "A", url: "https://a.example/" }] } } }));
    const db = new Database(join(profile, "History"));
    db.run("CREATE TABLE urls (id INTEGER PRIMARY KEY, url TEXT, title TEXT, visit_count INTEGER, typed_count INTEGER, last_visit_time INTEGER, hidden INTEGER)");
    // last_visit_time: microseconds since 1601; 13_000_000_000_000_000 is 2012-12-13.
    db.run(
      "INSERT INTO urls (url, title, visit_count, typed_count, last_visit_time, hidden) VALUES ('https://a.example/', 'A', 3, 1, 13000000000000000, 0), ('https://b.example/', 'B', 1, 0, 13000000001000000, 0), ('https://ad.example/', '', 1, 0, 13000000002000000, 1)",
    );
    db.close();
    const found = findBrowsers({ home, platform: "linux", env: {} });
    expect(found).toEqual([{ browser: "brave", profiles: [{ browser: "brave", label: "Default", dir: profile }] }]);
    const read = readProfile(found[0]!.profiles[0]!);
    expect(read.bookmarks).toHaveLength(1);
    expect(read.history).toBe(2);
    expect(read.historyPages).toEqual([
      { url: "https://b.example/", title: "B", visits: 1, typed: 0, last: 1355526401000 },
      { url: "https://a.example/", title: "A", visits: 3, typed: 1, last: 1355526400000 },
    ]);
    expect(read.notes[0]).toContain("session files");
    expect(readChromium("chrome", {}).bookmarks).toEqual([]);
  });
});

describe("the Firefox family", () => {
  test("unpacks mozLz4, literals and matches", () => {
    expect(new TextDecoder().decode(decodeMozLz4(mozLz4('{"a":1}'))!)).toBe('{"a":1}');
    const long = "x".repeat(300);
    expect(new TextDecoder().decode(decodeMozLz4(mozLz4(long))!)).toBe(long);
    // "abc", then 6 bytes from 3 back, then "!".
    const block = [0x32, 97, 98, 99, 3, 0, 0x10, 33];
    const file = new Uint8Array([...new TextEncoder().encode("mozLz40\0"), 10, 0, 0, 0, ...block]);
    expect(new TextDecoder().decode(decodeMozLz4(file)!)).toBe("abcabcabc!");
    expect(decodeMozLz4(new Uint8Array([1, 2, 3]))).toBeNull();
  });

  test("reads bookmarks and history from places.sqlite", () => {
    const db = new Database(":memory:");
    db.run("CREATE TABLE moz_places (id INTEGER PRIMARY KEY, url TEXT, title TEXT, visit_count INTEGER, hidden INTEGER)");
    db.run("CREATE TABLE moz_bookmarks (id INTEGER PRIMARY KEY, type INTEGER, fk INTEGER, parent INTEGER, position INTEGER, title TEXT, guid TEXT)");
    db.run(`INSERT INTO moz_places VALUES (1, 'https://flour.example/', 'Flour', 3, 0), (2, 'https://rye.example/', 'Rye', 0, 0),
      (3, 'place:sort=8', NULL, 0, 0), (4, 'https://seen.example/', 'Seen', 1, 0)`);
    db.run(`INSERT INTO moz_bookmarks VALUES
      (1, 2, NULL, 0, 0, '', 'root________'),
      (2, 2, NULL, 1, 0, 'menu', 'menu________'),
      (3, 2, NULL, 1, 1, 'toolbar', 'toolbar_____'),
      (4, 2, NULL, 1, 2, 'tags', 'tags________'),
      (5, 1, 1, 3, 0, 'Flour', 'aaaaaaaaaaaa'),
      (6, 2, NULL, 2, 0, 'Bread', 'bbbbbbbbbbbb'),
      (7, 1, 2, 6, 0, NULL, 'cccccccccccc'),
      (8, 2, NULL, 4, 0, 'rye-tag', 'dddddddddddd'),
      (9, 1, 2, 8, 0, NULL, 'eeeeeeeeeeee'),
      (10, 1, 3, 3, 1, 'Recent', 'ffffffffffff')`);
    expect(readFirefoxBookmarks(db)).toEqual([
      { title: "rye.example", url: "https://rye.example/", path: ["Bookmarks menu", "Bread"] },
      { title: "Flour", url: "https://flour.example/", path: ["Bookmarks toolbar"] },
    ]);
    expect(firefoxHistoryCount(db)).toBe(2);
    expect(readZenTables(db)).toEqual({ spaces: [], favorites: [] });
  });

  test("Firefox's pinned tabs and tab groups make one Space", () => {
    const session = {
      windows: [
        {
          tabs: [
            { pinned: true, index: 2, entries: [{ url: "https://old.example/" }, { url: "https://mail.example/", title: "Mail" }] },
            { groupId: "g1", index: 1, entries: [{ url: "https://flour.example/", title: "Flour" }] },
            { index: 1, entries: [{ url: "https://news.example/", title: "News" }] },
          ],
          groups: [{ id: "g1", name: "Baking" }],
        },
      ],
    };
    const read = readFirefoxSession("firefox", JSON.stringify(session));
    expect(read.spaces).toEqual([
      {
        name: "Firefox",
        icon: null,
        color: null,
        pinned: [{ title: "Mail", url: "https://mail.example/" }],
        folders: [{ name: "Baking", tabs: [{ title: "Flour", url: "https://flour.example/" }] }],
        open: 1,
      },
    ]);
  });

  test("Zen's workspaces are Spaces, its Essentials Favorites", () => {
    const session = {
      spaces: [
        { uuid: "{w}", name: "Work", icon: "💼", theme: { gradientColors: [{ c: [37, 102, 173] }] } },
        { uuid: "{t}", name: "Trips", icon: "chrome://browser/skin/zen-icons/selectable/airplane.svg" },
      ],
      folders: [{ id: "f1", name: "Docs" }],
      tabs: [
        { zenWorkspace: "{w}", pinned: true, entries: [{ url: "https://board.example/" }], _zenPinnedInitialState: { entry: { url: "https://board.example/home", title: "Board" } } },
        { zenWorkspace: "{w}", pinned: true, groupId: "f1", entries: [{ url: "https://docs.example/", title: "Docs" }] },
        { zenWorkspace: "{t}", pinned: false, entries: [{ url: "https://maps.example/", title: "Maps" }] },
        { zenEssential: true, pinned: true, entries: [{ url: "https://mail.example/", title: "Mail" }] },
      ],
    };
    const read = readFirefoxSession("zen", JSON.stringify(session));
    expect(read.spaces.map((s) => [s.name, s.pinned.length, s.folders.length, s.open])).toEqual([
      ["Work", 1, 1, 0],
      ["Trips", 0, 0, 1],
    ]);
    expect(read.spaces[0]?.pinned[0]).toEqual({ title: "Board", url: "https://board.example/home" });
    expect(read.spaces[0]?.color).toEqual({ r: 37, g: 102, b: 173 });
    expect(read.favorites).toEqual([{ title: "Mail", url: "https://mail.example/" }]);
  });

  test("older Zen keeps workspaces and pins in places.sqlite", () => {
    const db = new Database(":memory:");
    db.run("CREATE TABLE zen_workspaces (uuid TEXT, name TEXT, icon TEXT, position INTEGER)");
    db.run("CREATE TABLE zen_pins (uuid TEXT, title TEXT, url TEXT, workspace_uuid TEXT, is_essential INTEGER, is_group INTEGER, parent_uuid TEXT, position INTEGER)");
    db.run("INSERT INTO zen_workspaces VALUES ('w', 'Home', '🏠', 0)");
    db.run(`INSERT INTO zen_pins VALUES ('g', 'Reading', NULL, 'w', 0, 1, NULL, 0), ('a', 'Rye', 'https://rye.example/', 'w', 0, 0, 'g', 1),
      ('b', 'Flour', 'https://flour.example/', 'w', 0, 0, NULL, 2), ('c', 'Mail', 'https://mail.example/', NULL, 1, 0, NULL, 3)`);
    const read = readZenTables(db);
    expect(read.spaces).toEqual([
      { name: "Home", icon: "🏠", color: null, pinned: [{ title: "Flour", url: "https://flour.example/" }], folders: [{ name: "Reading", tabs: [{ title: "Rye", url: "https://rye.example/" }] }], open: 0 },
    ]);
    expect(read.favorites).toEqual([{ title: "Mail", url: "https://mail.example/" }]);
  });

  test("a Zen profile is found and read from its files", () => {
    const home = join(scratch, "home-zen");
    const profile = join(home, ".zen", "abc123.Default (release)");
    mkdirSync(profile, { recursive: true });
    const db = new Database(join(profile, "places.sqlite"));
    db.run("CREATE TABLE moz_places (id INTEGER PRIMARY KEY, url TEXT, title TEXT, visit_count INTEGER, hidden INTEGER, typed INTEGER, last_visit_date INTEGER)");
    db.run("CREATE TABLE moz_bookmarks (id INTEGER PRIMARY KEY, type INTEGER, fk INTEGER, parent INTEGER, position INTEGER, title TEXT, guid TEXT)");
    db.run("INSERT INTO moz_places VALUES (1, 'https://a.example/', 'A', 4, 0, 1, 1700000000000000)");
    db.close();
    writeFileSync(join(profile, "zen-sessions.jsonlz4"), mozLz4(JSON.stringify({ spaces: [{ uuid: "s", name: "Home" }], tabs: [] })));
    const found = findBrowsers({ home, platform: "linux", env: {} });
    expect(found.map((b) => [b.browser, b.profiles.map((p) => p.label)])).toEqual([["zen", ["Default (release)"]]]);
    const read = readProfile(found[0]!.profiles[0]!);
    expect(read.spaces.map((s) => s.name)).toEqual(["Home"]);
    expect(read.history).toBe(1);
    expect(read.historyPages).toEqual([{ url: "https://a.example/", title: "A", visits: 4, typed: 1, last: 1700000000000 }]);
  });
});

describe("Safari and the platforms", () => {
  test("Safari is a stub that says why", () => {
    expect(readSafari().notes[0]).toContain("macOS");
  });

  test("Arc is found where it runs, never looked for on Linux", () => {
    const home = join(scratch, "home-mac");
    mkdirSync(join(home, "Library", "Application Support", "Arc", "User Data", "Default"), { recursive: true });
    writeFileSync(join(home, "Library", "Application Support", "Arc", "StorableSidebar.json"), arcText);
    const mac = findBrowsers({ home, platform: "darwin", env: {} });
    expect(mac[0]?.browser).toBe("arc");
    expect(mac[0]?.profiles[0]?.dir).toBe(join(home, "Library", "Application Support", "Arc", "User Data", "Default"));
    expect(findBrowsers({ home, platform: "linux", env: {} })).toEqual([]);
  });
});

describe("mapping", () => {
  test("icons from symbols, emoji, Zen's paths and names", () => {
    expect(iconFor("briefcase", "x")).toBe("briefcase");
    expect(iconFor("🌱", "x")).toBe("leaf");
    expect(iconFor("chrome://browser/skin/zen-icons/selectable/airplane.svg", "x")).toBe("airplane-tilt");
    expect(iconFor(null, "Home stuff")).toBe("house");
    expect(iconFor("🦄", "Misc")).toBeNull();
  });

  test("colours by hue, greys to the greyest", () => {
    const palette = [
      { id: "blue", hex: "#2566AD" },
      { id: "green", hex: "#2B6B43" },
      { id: "grey", hex: "#706C66" },
    ];
    expect(colorFor({ r: 120, g: 170, b: 230 }, palette)).toBe("blue");
    expect(colorFor({ r: 90, g: 200, b: 100 }, palette)).toBe("green");
    expect(colorFor({ r: 128, g: 128, b: 130 }, palette)).toBe("grey");
    expect(colorFor(null, palette)).toBeNull();
  });

  test("a name already taken gets the browser's after it", () => {
    expect(freeName("Work", "Arc", ["Home"])).toBe("Work");
    expect(freeName("Work", "Arc", ["work"])).toBe("Work (Arc)");
    expect(freeName("Work", "Arc", ["Work", "Work (Arc)"])).toBe("Work (Arc) 2");
  });
});

describe("importing into Toasti", () => {
  const arc = readArc(arcText);

  test("counts what it would bring", () => {
    expect(importCounts(arc)).toEqual({ spaces: 2, tabs: 4, folders: 2, favorites: 2, bookmarks: 0, history: 0 });
  });

  test("adds Spaces after yours with their tabs, and Favorites, overwriting nothing", () => {
    const before = stubState();
    const state = run(before, { type: "openImport" }, { type: "importApply", data: arc, picks: ALL });
    const mine = before.spaces.filter((s) => !s.agent).map((s) => s.id);
    expect(state.spaces.slice(0, mine.length).map((s) => s.id)).toEqual(mine);
    const work = state.spaces.find((s) => s.name === "Work (Arc)");
    const bake = state.spaces.find((s) => s.name === "Bake club");
    expect(work?.icon).toBe("briefcase");
    expect(bake?.icon).toBe("leaf");
    expect(work?.tabs.map((t) => [t.title, t.pinned ?? false, t.name ?? null])).toEqual([
      ["Board — Example", true, "Team board"],
      ["Handbook", false, null],
      ["Oven spec", false, null],
    ]);
    expect(work?.folders.map((f) => f.name)).toEqual(["Docs", "Docs › Specs"]);
    expect(work?.active).toBe(work?.tabs[0]?.id ?? null);
    // The agents' Spaces stay last.
    expect(state.spaces.at(-1)?.agent).toBe(true);
    expect(state.pins.slice(0, before.pins.length)).toEqual(before.pins);
    expect(state.pins.slice(before.pins.length).map((p) => p.url)).toEqual(["https://mail.example.org/inbox", "https://calendar.example.org/"]);
    expect(state.lastImport?.counts).toEqual({ spaces: 2, tabs: 4, folders: 2, favorites: 2 });
    expect(state.overlay).toEqual({ kind: "import" });
  });

  test("one undo takes it all back", () => {
    const before = stubState();
    const after = run(before, { type: "importApply", data: arc, picks: ALL }, { type: "undoImport" });
    expect(after.spaces).toEqual(before.spaces);
    expect(after.pins).toEqual(before.pins);
    expect(after.lastImport).toBeNull();
  });

  test("Spaces off: the tabs and folders join the Space shown, and undo takes only them", () => {
    const before = stubState();
    const shown = before.spaces.find((s) => s.id === before.space)!;
    const state = run(before, { type: "importApply", data: arc, picks: { spaces: false, tabs: true, favorites: false } });
    expect(state.spaces).toHaveLength(before.spaces.length);
    const here = state.spaces.find((s) => s.id === before.space)!;
    expect(here.tabs.length).toBe(shown.tabs.length + 4);
    expect(here.folders.map((f) => f.name).slice(shown.folders.length)).toEqual(["Work › Docs", "Work › Docs › Specs"]);
    expect(state.pins).toEqual(before.pins);
    const undone = reduce(state, { type: "undoImport" });
    expect(undone.spaces.find((s) => s.id === before.space)).toEqual(shown);
  });

  test("a Favorite already there isn't added twice", () => {
    const before = { ...stubState(), pins: [{ id: "p0", title: "Mail", url: "https://mail.example.org/inbox" }] };
    const state = reduce(before, { type: "importApply", data: arc, picks: { spaces: false, tabs: false, favorites: true } });
    expect(state.pins.map((p) => p.url)).toEqual(["https://mail.example.org/inbox", "https://calendar.example.org/"]);
  });

  test("with Chrome, Chrome opens the tabs behind, asleep, and they land in their Spaces", () => {
    const before = run(stubState(true), { type: "engineTabs", tabs: [engineTab(1, "https://start.example/", true)], at: 1 });
    const action: Action = { type: "importApply", data: arc, picks: ALL };
    expect(engineCommands(before, action)).toEqual([
      { type: "go", url: "https://board.example.com/team", background: true, asleep: true },
      { type: "go", url: "https://docs.example.com/handbook", background: true, asleep: true },
      { type: "go", url: "https://docs.example.com/specs/oven", background: true, asleep: true },
      { type: "go", url: "https://crumb.example/starter", background: true, asleep: true },
    ]);
    const applied = reduce(before, action);
    expect(applied.importWaiting).toHaveLength(4);
    const reported = reduce(applied, {
      type: "engineTabs",
      tabs: [
        engineTab(1, "https://start.example/", true),
        engineTab(2, "https://board.example.com/team"),
        engineTab(3, "https://docs.example.com/handbook"),
        engineTab(4, "https://docs.example.com/specs/oven"),
        engineTab(5, "https://crumb.example/starter"),
      ],
      at: 2,
    });
    expect(reported.importWaiting).toEqual([]);
    // The person stays where they were.
    expect(reported.space).toBe(before.space);
    const work = reported.spaces.find((s) => s.name === "Work (Arc)")!;
    expect(work.tabs.map((t) => [t.id, t.pinned ?? false, t.name ?? null, t.folder !== undefined])).toEqual([
      ["e2", true, "Team board", false],
      ["e3", false, null, true],
      ["e4", false, null, true],
    ]);
    expect(reported.spaces.find((s) => s.name === "Bake club")?.tabs.map((t) => t.id)).toEqual(["e5"]);
    // Undo closes Chrome's tabs too.
    expect(engineCommands(reported, { type: "undoImport" })).toEqual([
      { type: "close", tab: 2 },
      { type: "close", tab: 3 },
      { type: "close", tab: 4 },
      { type: "close", tab: 5 },
    ]);
  });
});

describe("the command bar", () => {
  test("offers the import, and its undo once there is one", () => {
    const open = (state: BrowserState, query: string) =>
      commandItems({ ...state, command: { query, selected: 0, newTab: false, address: false, mode: "go" } }, "linux", 0)
        .filter((item) => item.group === "Actions");
    const state = stubState();
    expect(open(state, "import").map((i) => i.label)).toEqual(["Import from another browser"]);
    const imported = reduce(state, { type: "importApply", data: readArc(arcText), picks: ALL });
    expect(open(imported, "import").map((i) => i.label)).toEqual(["Import from another browser", "Undo import from Arc"]);
  });
});

describe("the sheet", () => {
  test("lists what the picked browser holds, bookmarks and history too", () => {
    const arc = readArc(arcText);
    expect(importLines(arc).map((l) => [l.id, l.count])).toEqual([
      ["spaces", "2"],
      ["tabs", "4 tabs · 2 folders"],
      ["favorites", "2"],
    ]);
    const more = {
      ...arc,
      bookmarks: [{ title: "a", url: "https://a.example/", path: [] }],
      history: 2,
      historyPages: [
        { url: "https://a.example/", title: "A", visits: 3, typed: 1, last: 1 },
        { url: "https://b.example/", title: "B", visits: 1, typed: 0, last: 2 },
      ],
    };
    expect(importLines(more).slice(3).map((l) => [l.id, l.count])).toEqual([
      ["bookmarks", "1"],
      ["history", "2 pages"],
    ]);
  });

  test("offers only what the engine can keep, and says what stays behind", () => {
    const helium = {
      ...readArc(arcText), browser: "helium" as const, spaces: [], favorites: [],
      bookmarks: [{ title: "a", url: "https://a.example/", path: [] }],
      history: 1, historyPages: [{ url: "https://a.example/", title: "A", visits: 3, typed: 1, last: 1 }],
    };
    const mac = keptBy(new Set(["webContents", "mute"]), helium);
    expect(importLines(mac.data)).toEqual([]);
    expect(importLibrary(mac.data, { spaces: true, tabs: true, favorites: true })).toEqual([]);
    expect(mac.left).toBe("bookmarks and history");
    expect(keptBy(new Set(["bookmarks"]), helium).left).toBe("history");
    expect(keptBy(new Set(["bookmarks", "historyImport"]), helium)).toEqual({ data: helium, left: null });
    expect(keptBy(null, helium)).toEqual({ data: helium, left: null });
  });

  test("bookmarks alone can be imported: a line is on until it is switched off", () => {
    const picks = { spaces: true, tabs: true, favorites: true };
    expect(anyPicked([{ id: "bookmarks" }, { id: "history" }], picks)).toBe(true);
    expect(anyPicked([{ id: "bookmarks" }], { ...picks, bookmarks: false })).toBe(false);
    expect(anyPicked([], picks)).toBe(false);
  });

  test("on Linux Arc comes from a folder; the first pick is a browser found here", () => {
    const zen = { browser: "zen" as const, profiles: [{ browser: "zen" as const, label: "default", dir: "/z" }] };
    expect(choicesFor([zen], "linux").map((c) => [c.browser, c.fromFolder ?? false])).toEqual([
      ["arc", true],
      ["zen", false],
    ]);
    expect(firstPick(choicesFor([zen], "linux"))).toBe(1);
    expect(firstPick(choicesFor([], "linux"))).toBe(0);
    expect(choicesFor([zen], "darwin").map((c) => c.browser)).toEqual(["zen"]);
  });

  test("an app icon is found in the icon theme folders", () => {
    const env = { HOME: "/h", XDG_DATA_DIRS: "/usr/share" };
    const at = "/usr/share/icons/hicolor/128x128/apps/firefox.png";
    expect(appIcon("firefox", env, (p) => p === at)).toBe(at);
    expect(appIcon("arc", env, () => false)).toBeNull();
  });

  test("draws the browsers found and the picked one's counts", async () => {
    const home = join(scratch, "home-sheet");
    const profiles = process.platform === "darwin" ? join(home, "Library", "Application Support", "zen", "Profiles") : join(home, ".zen");
    const profile = join(profiles, "q1.default");
    mkdirSync(profile, { recursive: true });
    const db = new Database(join(profile, "places.sqlite"));
    db.run("CREATE TABLE moz_places (id INTEGER PRIMARY KEY, url TEXT, title TEXT, visit_count INTEGER, hidden INTEGER)");
    db.run("CREATE TABLE moz_bookmarks (id INTEGER PRIMARY KEY, type INTEGER, fk INTEGER, parent INTEGER, position INTEGER, title TEXT, guid TEXT)");
    db.close();
    const session = {
      spaces: [{ uuid: "w", name: "Work", icon: "💼" }],
      tabs: [
        { zenWorkspace: "w", pinned: true, entries: [{ url: "https://board.example/", title: "Board" }] },
        { zenEssential: true, pinned: true, entries: [{ url: "https://mail.example/", title: "Mail" }] },
      ],
    };
    writeFileSync(join(profile, "zen-sessions.jsonlz4"), mozLz4(JSON.stringify(session)));
    const was = process.env.HOME;
    process.env.HOME = home;
    let frame = "";
    const transport: NativeTransport = {
      send(line) {
        if (line.startsWith('{"type"')) frame = line;
      },
      onEvent() {},
      onClose() {},
      simulate() {},
      close() {},
    };
    try {
      const state = reduce(stubState(), { type: "openImport" });
      const root = render(<ImportLayer state={state} dispatch={() => {}} features={null} />, transport);
      await Bun.sleep(120);
      root.unmount();
    } finally {
      process.env.HOME = was;
    }
    // The extra option to import a copied Arc folder appears on Linux.
    if (process.platform === "linux") expect(frame).toContain("Arc");
    for (const text of ["Bring your things along", "Zen", "Spaces, with their icons and colours", "1 tab", "Favorites", "Nothing leaves this computer.", "Import from Zen", "Not now"]) {
      expect(frame).toContain(text);
    }
  });
});

describe("history pages", () => {
  test("the newest web pages, counted after leaving out the rest", () => {
    const db = new Database(":memory:");
    db.run("CREATE TABLE urls (id INTEGER PRIMARY KEY, url TEXT, title TEXT, visit_count INTEGER, typed_count INTEGER, last_visit_time INTEGER, hidden INTEGER)");
    db.run(
      "INSERT INTO urls (url, title, visit_count, typed_count, last_visit_time, hidden) VALUES ('https://a.example/', 'A', 1, 0, 13000000000000000, 0), ('chrome://settings/', 'S', 1, 0, 13000000009000000, 0), ('file:///x', 'X', 1, 0, 13000000008000000, 0)",
    );
    expect(chromiumHistoryPages(db, 1).map((page) => page.url)).toEqual(["https://a.example/"]);
  });
});
