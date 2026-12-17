/**
 * The rows of Chrome's own menu model, drawn (tasks/menus/findings/contents.md, M1–M9): the rows
 * below are what the engine sent for each target, read off the Perf build's bridge on 2026-12-17
 * (a page, a frame, a video, a canvas, a misspelled word, a selection, a PDF).
 */
import { describe, expect, test } from "bun:test";
import type { MenuItem, ShellRequest } from "../src/bridge/protocol.ts";
import { CHROME_ROWS, type ChromeEntry, chordOf, type MenuEntry, menuEntries, searchLabel } from "../src/state/menus.ts";
import { passKeys } from "../src/shell/pass-keys.ts";
import { updateMenu } from "../src/state/popups.ts";
import { reduce } from "../src/state/reduce.ts";
import { stubState } from "../src/state/stub.ts";
import { OPEN_MS } from "../src/shell/menu-hands.tsx";
import { shown } from "./fixtures/shown-requests.ts";

const PAGE: MenuItem[] = [
  { enabled: true, id: "back", keys: "Alt+Left Arrow", label: "Back" },
  { enabled: false, id: "forward", keys: "Alt+Right Arrow", label: "Forward" },
  { enabled: true, id: "reload", keys: "Ctrl+R", label: "Reload" },
  { separator: true },
  { enabled: true, id: "savePage", keys: "Ctrl+S", label: "Save as…" },
  { enabled: true, id: "find", label: "Find on Page…" },
  { separator: true },
  { enabled: true, id: "viewSource", keys: "Ctrl+U", label: "View page source" },
  { enabled: true, id: "inspect", label: "Inspect" },
];
const FRAME: MenuItem[] = [
  ...PAGE.slice(0, -1),
  { enabled: true, id: "chrome:50181", label: "View frame source" },
  { enabled: true, id: "chrome:50180", label: "Reload frame" },
  { enabled: true, id: "inspect", label: "Inspect" },
];
const VIDEO: MenuItem[] = [
  { check: "box", checked: false, enabled: true, id: "chrome:50140", label: "Loop" },
  { check: "box", checked: true, enabled: true, id: "chrome:50141", label: "Show all controls" },
  { separator: true },
  { enabled: true, id: "chrome:50136", label: "Open video in new tab" },
  { enabled: true, id: "chrome:50130", label: "Save video frame as…" },
  { enabled: true, id: "chrome:50131", label: "Save video as…" },
  { enabled: true, id: "chrome:50133", label: "Copy video frame" },
  { enabled: true, id: "chrome:50132", label: "Copy video address" },
  { separator: true },
  { enabled: true, id: "inspect", label: "Inspect" },
];
const CANVAS: MenuItem[] = [
  { enabled: true, id: "saveImage", label: "Save image as…" },
  { enabled: true, id: "copyImage", label: "Copy image" },
  { separator: true },
  { enabled: true, id: "inspect", label: "Inspect" },
];
const MISSPELLED: MenuItem[] = [
  { enabled: true, id: "chrome:41000", label: "misspelled" },
  { enabled: true, id: "chrome:41001", label: "dispelled" },
  { enabled: true, id: "chrome:41002", label: "misspell" },
  { separator: true },
  { enabled: true, id: "chrome:41110", label: "Add to dictionary" },
  { enabled: true, id: "searchSelection", label: "Search for “mispellled”" },
  { separator: true },
  { enabled: true, id: "undo", keys: "Ctrl+Z", label: "Undo" },
  { enabled: false, id: "redo", keys: "Ctrl+Shift+Z", label: "Redo" },
  { separator: true },
  { enabled: true, id: "cut", keys: "Ctrl+X", label: "Cut" },
  { enabled: true, id: "copy", keys: "Ctrl+C", label: "Copy" },
  { enabled: false, id: "paste", keys: "Ctrl+V", label: "Paste" },
  { enabled: false, id: "pasteAsPlainText", keys: "Ctrl+Shift+V", label: "Paste as plain text" },
  { enabled: true, id: "selectAll", keys: "Ctrl+A", label: "Select all" },
  { separator: true },
  { enabled: true, id: "inspect", label: "Inspect" },
];
const SELECTION: MenuItem[] = [
  { enabled: true, id: "copy", keys: "Ctrl+C", label: "Copy" },
  { enabled: false, id: "chrome:50158", label: "Copy link to highlight" },
  { enabled: true, id: "searchSelection", label: "Search for “some words to select”" },
  { separator: true },
  { enabled: true, id: "inspect", label: "Inspect" },
];
const PDF: MenuItem[] = [
  ...PAGE.slice(0, 7),
  { enabled: true, id: "chrome:50142", keys: "Ctrl+]", label: "Rotate clockwise" },
  { enabled: true, id: "chrome:50143", keys: "Ctrl+[", label: "Rotate counterclockwise" },
  { separator: true },
  { enabled: true, id: "inspect", label: "Inspect" },
];

const NONE = { page: null, zoom: false, link: "", spaces: false, split: false };
const chrome = (entries: MenuEntry[]): ChromeEntry[] => entries.filter((e): e is ChromeEntry => e.kind === "chrome");
const row = (entries: MenuEntry[], id: string): ChromeEntry | undefined => chrome(entries).find((e) => e.id === id);
const names = (entries: MenuEntry[]): string[] => entries.map((e) => (e.kind === "chrome" ? e.label : e.kind));

const menu = (items: MenuItem[], more: Partial<Extract<ShellRequest, { type: "menu" }>> = {}): ShellRequest => ({
  type: "menu",
  id: 9,
  tab: 1,
  x: 20,
  y: 30,
  items,
  link: "",
  image: "",
  selection: "",
  ...more,
});

describe("the keys a row shows are Chrome's that reach the page, as the platform writes them", () => {
  test("Chrome's words read as chords", () => {
    expect(chordOf("Ctrl+Shift+Z")).toMatchObject({ ctrl: true, shift: true, alt: false, key: "z", accelerator: "ctrl+shift+z" });
    expect(chordOf("Alt+Left Arrow")?.accelerator).toBe("alt+left");
    expect(chordOf("Ctrl+]")?.accelerator).toBe("ctrl+]");
    expect(chordOf("Ctrl++")?.accelerator).toBe("ctrl++");
    expect(chordOf("Search+Ctrl+Z")).toBeNull();
    expect(chordOf("")).toBeNull();
  });

  test("Dashi writes ❖, ⌥ and ⇧; Linux keeps Chrome's words", () => {
    const dashi = menuEntries(MISSPELLED, "dashi", NONE);
    expect([row(dashi, "undo")?.keys, row(dashi, "redo")?.keys, row(dashi, "pasteAsPlainText")?.keys]).toEqual(["❖Z", "❖⇧Z", "❖⇧V"]);
    const linux = menuEntries(MISSPELLED, "linux", NONE);
    expect([row(linux, "undo")?.keys, row(linux, "redo")?.keys, row(linux, "selectAll")?.keys]).toEqual(["Ctrl+Z", "Ctrl+Shift+Z", "Ctrl+A"]);
  });

  test("the page's keys that work show (⌥←, ⌥→, ❖R, ❖U); Save and a PDF's Rotate, not seen to, don't", () => {
    const dashi = menuEntries(PAGE, "dashi", { ...NONE, taken: passKeys("dashi") });
    expect(["back", "forward", "reload", "viewSource", "savePage"].map((id) => row(dashi, id)?.keys)).toEqual(["⌥←", "⌥→", "❖R", "❖U", null]);
    const linux = menuEntries(PAGE, "linux", { ...NONE, taken: passKeys("linux") });
    expect(["back", "reload", "viewSource", "savePage"].map((id) => row(linux, id)?.keys)).toEqual(["Alt+Left", "Ctrl+R", "Ctrl+U", null]);
    for (const platform of ["dashi", "linux"] as const) {
      const pdf = menuEntries(PDF, platform, NONE);
      expect([row(pdf, "chrome:50142")?.keys, row(pdf, "chrome:50143")?.keys]).toEqual([null, null]);
    }
    // Find is the shell's own key, as before.
    expect(row(menuEntries(PAGE, "linux", NONE), "find")?.keys).toBe("Ctrl+F");
  });

  test("a key the shell takes from the page is not shown", () => {
    const entries = menuEntries(MISSPELLED, "dashi", { ...NONE, taken: ["ctrl+z"] });
    expect([row(entries, "undo")?.keys, row(entries, "redo")?.keys]).toEqual([null, "❖⇧Z"]);
    // The shell's own chords leave the editing keys to the page.
    const dashi = menuEntries(MISSPELLED, "dashi", { ...NONE, taken: passKeys("dashi") });
    expect(["undo", "redo", "cut", "copy", "paste", "pasteAsPlainText", "selectAll"].map((id) => row(dashi, id)?.keys)).toEqual(["❖Z", "❖⇧Z", "❖X", "❖C", "❖V", "❖⇧V", "❖A"]);
  });
});

describe("M4: spelling suggestions and Add to dictionary come first, and late ones replace the rows", () => {
  test("the suggestions, then Add to dictionary, in Chrome's order and words", () => {
    const entries = menuEntries(MISSPELLED, "dashi", NONE);
    expect(names(entries).slice(0, 6)).toEqual(["misspelled", "dispelled", "misspell", "line", "Add to dictionary", "Search for “mispellled”"]);
    // No icon of their own, the room for one kept.
    expect(row(entries, "chrome:41000")?.icon).toBeNull();
  });

  test("a menuUpdate replaces a showing menu's rows; one for a menu gone changes nothing", () => {
    const requests = [menu(SELECTION)];
    const updated = SELECTION.map((item) => ("id" in item && item.id === "chrome:50158" ? { ...item, enabled: true } : item));
    const next = updateMenu(requests, { id: 9, items: updated });
    expect(next[0]?.type === "menu" ? next[0].items : null).toEqual(updated);
    expect(updateMenu(requests, { id: 4, items: updated })).toBe(requests);
  });

  test("the updated row is drawn enabled, and choosing a suggestion answers it", async () => {
    const before = await shown([menu(SELECTION)]);
    expect(before.access(before.row("Copy link to highlight") ?? {}).disabled).toBe(true);
    before.unmount();
    const updated = updateMenu([menu(SELECTION)], { id: 9, items: SELECTION.map((i) => ("id" in i ? { ...i, enabled: true } : i)) });
    const after = await shown([...updated]);
    expect(after.access(after.row("Copy link to highlight") ?? {}).disabled).toBeFalsy();
    after.unmount();
    const spelled = await shown([menu(MISSPELLED)]);
    await spelled.key("down");
    expect(spelled.lit()).toEqual(["misspelled"]);
    await spelled.key("enter");
    expect(spelled.answers).toEqual([{ id: 9, choice: "chrome:41000" }]);
    spelled.unmount();
  });
});

describe("M1, M3: a field's Undo, Redo, Paste as plain text, and paste only when it can", () => {
  test("in the shell's words and icons, disabled where Chrome says", () => {
    const entries = menuEntries(MISSPELLED, "linux", NONE);
    expect([row(entries, "undo")?.label, row(entries, "undo")?.icon]).toEqual(["Undo", "arrow-counter-clockwise"]);
    expect([row(entries, "redo")?.label, row(entries, "redo")?.enabled]).toEqual(["Redo", false]);
    expect([row(entries, "pasteAsPlainText")?.label, row(entries, "pasteAsPlainText")?.icon]).toEqual(["Paste as plain text", "text-aa"]);
    expect(row(entries, "paste")?.enabled).toBe(false);
  });

  test("a disabled Paste is drawn disabled and the keys skip it", async () => {
    const page = await shown([menu(MISSPELLED.slice(10, 13))]);
    expect(page.access(page.row("Paste") ?? {}).disabled).toBe(true);
    await page.key("end");
    expect(page.lit()).toEqual(["Copy"]);
    page.unmount();
  });
});

describe("M5: searching the selection with the engine the person picked", () => {
  test("the row names the engine; with none picked it names none", () => {
    expect(searchLabel("Search for “some words”", "DuckDuckGo")).toBe("Search DuckDuckGo for “some words”");
    expect(searchLabel("Search for “some words”", null)).toBe("Search for “some words”");
    expect(row(menuEntries(SELECTION, "dashi", { ...NONE, engine: "Startpage" }), "searchSelection")?.label).toBe("Search Startpage for “some words to select”");
  });

  test("choosing it searches the whole selection in a new tab, as a search even if it looks like an address", async () => {
    const page = await shown([menu(SELECTION, { selection: "example.com" })], [], { engine: "DuckDuckGo" });
    await page.key("end");
    await page.key("up");
    expect(page.lit()).toEqual(["Search DuckDuckGo for “some words to select”"]);
    await page.key("enter");
    expect(page.actions).toEqual([{ type: "go", text: "example.com", newTab: true, search: true }]);
    expect(page.answers).toEqual([{ id: 9, choice: "searchSelection" }]);
    page.unmount();
  });

  test("a search goes to the engine; with none picked yet, the first asks, then searches", () => {
    const picked = { ...stubState(), prefs: { ...stubState().prefs, search: "duckduckgo" as const } };
    const searched = reduce(picked, { type: "go", text: "example.com", newTab: true, search: true });
    const shownTab = searched.spaces.flatMap((s) => s.tabs).find((t) => t.url.startsWith("https://duckduckgo.com/?q="));
    expect(shownTab?.url).toBe("https://duckduckgo.com/?q=example.com");
    const none = { ...stubState(), prefs: { ...stubState().prefs, search: null } };
    const asked = reduce(none, { type: "go", text: "example.com", newTab: true, search: true });
    expect(asked.askEngine).toEqual({ query: "example.com", newTab: true, search: true });
    const done = reduce(asked, { type: "pickEngine", engine: "ecosia" });
    expect(done.spaces.flatMap((s) => s.tabs).some((t) => t.url === "https://www.ecosia.org/search?q=example.com")).toBe(true);
  });
});

describe("M2: a video's and an audio's rows, with their checks", () => {
  test("Loop and Show all controls are check rows, the others Chrome's words", () => {
    const entries = menuEntries(VIDEO, "dashi", NONE);
    expect([row(entries, "chrome:50140")?.check, row(entries, "chrome:50140")?.checked, row(entries, "chrome:50141")?.checked]).toEqual(["box", false, true]);
    expect(names(entries)).toEqual(["Loop", "Show all controls", "line", "Open video in new tab", "Save video frame as…", "Save video as…", "Copy video frame", "Copy video address", "line", "Inspect"]);
  });

  test("a check row says whether it is on, shows its check where the icon goes, and choosing it answers its id", async () => {
    const page = await shown([menu(VIDEO)]);
    expect(page.access(page.row("Loop") ?? {})).toMatchObject({ checked: false });
    expect(page.access(page.row("Show all controls") ?? {})).toMatchObject({ checked: true });
    await page.key("down");
    await page.key("enter");
    expect(page.answers).toEqual([{ id: 9, choice: "chrome:50140" }]);
    page.unmount();
  });
});

describe("M6, M8, M9: a canvas's, a PDF's and a frame's rows", () => {
  test("a canvas saves and copies its picture", () => {
    expect(names(menuEntries(CANVAS, "dashi", NONE))).toEqual(["Save image", "Copy image", "line", "Inspect"]);
  });

  test("a PDF rotates both ways", () => {
    expect(names(menuEntries(PDF, "dashi", NONE))).toEqual(["Back", "Forward", "Reload", "line", "Save page", "Find on page", "line", "Rotate clockwise", "Rotate counterclockwise", "line", "Inspect"]);
  });

  test("a frame's own source and reload come before Inspect", () => {
    expect(names(menuEntries(FRAME, "dashi", NONE)).slice(-4)).toEqual(["View source", "View frame source", "Reload frame", "Inspect"]);
  });
});

describe("no row that does nothing", () => {
  test("Picture in picture and Emoji are left out: Chrome's window and panel for them don't show under Toasti", () => {
    const items: MenuItem[] = [...VIDEO.slice(0, 7), { check: "box", checked: false, enabled: true, id: CHROME_ROWS.pictureInPicture, label: "Picture in picture" }, { enabled: true, id: CHROME_ROWS.emoji, label: "Emoji" }, ...VIDEO.slice(7)];
    const entries = menuEntries(items, "dashi", NONE);
    expect(names(entries)).not.toContain("Picture in picture");
    expect(names(entries)).not.toContain("Emoji");
  });

  test("Chrome's Language settings opens Toasti's Settings › Languages, and Chrome runs nothing", async () => {
    const items: MenuItem[] = [{ enabled: true, id: "chrome:57329", label: "Spell check", items: [{ enabled: true, id: CHROME_ROWS.languageSettings, label: "Language settings" }] }];
    const sub = row(menuEntries(items, "dashi", NONE), "chrome:57329")?.items?.[0];
    expect(sub?.kind === "chrome" ? [sub.id, sub.label, sub.icon] : null).toEqual(["languageSettings", "Language settings", "translate"]);
    const page = await shown([menu(items)]);
    await page.layout("Spell check", { x: 27, y: 75, width: 234, height: 32 });
    await page.key("down");
    await page.key("right");
    await page.key("enter");
    expect(page.actions).toEqual([{ type: "openPage", page: "settings", section: "languages" }]);
    expect(page.answers).toEqual([{ id: 9 }]);
    page.unmount();
  });
});

describe("submenus of Chrome's", () => {
  const SUB: MenuItem[] = [
    { enabled: true, id: "copy", label: "Copy" },
    {
      enabled: true,
      id: "chrome:1",
      label: "Writing direction",
      items: [
        { check: "radio", checked: true, enabled: true, id: "chrome:2", label: "Default" },
        { check: "radio", checked: false, enabled: true, id: "chrome:3", label: "Left to right" },
        { separator: true },
        { enabled: true, id: "chrome:4", label: "More", items: [{ enabled: true, id: "chrome:5", label: "Deeper" }] },
      ],
    },
    { enabled: true, id: "chrome:6", label: "Empty", items: [{ separator: true }] },
  ];

  test("a submenu's rows go with its row; one with nothing in it is no row", () => {
    const entries = menuEntries(SUB, "dashi", NONE);
    expect(names(entries)).toEqual(["Copy", "Writing direction"]);
    const sub = row(entries, "chrome:1")?.items ?? [];
    expect(sub.map((e) => (e.kind === "chrome" ? `${e.label}:${e.check}:${e.checked}` : e.kind))).toEqual(["Default:radio:true", "Left to right:radio:false", "line", "More:undefined:undefined"]);
  });

  test("→ opens it beside its row, a row of a deeper one answers its own id", async () => {
    const page = await shown([menu(SUB)]);
    await page.layout("Writing direction", { x: 27, y: 75, width: 234, height: 32 });
    await page.key("down");
    await page.key("down");
    expect(page.lit()).toEqual(["Writing direction"]);
    await page.key("right");
    expect(page.access(page.row("Writing direction") ?? {}).expanded).toBe(true);
    expect(page.lit()).toContain("Default");
    expect(page.access(page.row("Default") ?? {})).toMatchObject({ checked: true });
    await page.layout("More", { x: 270, y: 120, width: 234, height: 32 });
    await page.key("end");
    expect(page.lit()).toContain("More");
    await page.key("right");
    expect(page.lit()).toContain("Deeper");
    await page.key("enter");
    expect(page.answers).toEqual([{ id: 9, choice: "chrome:5" }]);
    page.unmount();
  });

  test("the pointer resting on a submenu's row opens it", async () => {
    const page = await shown([menu(SUB)]);
    await page.layout("Writing direction", { x: 27, y: 75, width: 234, height: 32 });
    await page.hover("Writing direction");
    await new Promise((done) => setTimeout(done, OPEN_MS + 30));
    expect(page.row("Left to right")).toBeDefined();
    page.unmount();
  });
});
