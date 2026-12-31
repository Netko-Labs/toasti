import { describe, expect, test } from "bun:test";
import { MacTabs, type ReopenedTab } from "../src/bridge/mac-tabs.ts";
import type { EngineCommand, EngineTab } from "../src/bridge/protocol.ts";
import { ENGINE_NEW_TAB } from "../src/state/internal.ts";

const ICON = "data:image/png;base64,iVBORw0KGgo=";
const KEPT: ReopenedTab[] = [
  { url: "https://a.test/", title: "A", icon: ICON },
  { url: "https://b.test/", title: "B", front: true },
  { url: "https://c.test/", title: "C" },
];

/** Chromium's side of the pipe, as `browser_mac.mm` keeps it: pages numbered from 1, the last never closed. */
function chromium(kept?: readonly ReopenedTab[]) {
  let pages: EngineTab[] = [];
  let next = 0;
  let tabs: EngineTab[] = [];
  const heard: EngineCommand[] = [];
  const show = (id: number) => { pages = pages.map((page) => ({ ...page, active: page.id === id })); };
  const book = new MacTabs((snapshot) => { tabs = snapshot; }, take, kept);
  const report = () => book.report(pages);
  function open(url: string, background = false, inspects?: number) {
    pages.push({
      id: ++next, url, window: 1, active: false, title: "", favicon: "", loading: true, progress: 0, back: false,
      forward: false, crashed: "", target: "", audible: false, muted: false, ...(inspects ? { inspects } : {}),
    });
    if (!background || pages.length === 1) show(next);
  }
  function take(command: EngineCommand) {
    heard.push(command);
    if (command.type === "go" && command.tab === undefined) open(command.url, command.background);
    else if ("tab" in command) {
      const page = pages.find(({ id }) => id === command.tab);
      if (!page) return;
      if (command.type === "activate") show(page.id);
      if (command.type === "mute") page.muted = command.muted;
      if (command.type === "go") page.url = command.url;
      if (command.type === "close" && pages.length === 1) page.url = ENGINE_NEW_TAB;
      else if (command.type === "close") {
        pages = pages.filter(({ id }) => id !== page.id);
        if (page.active) show(pages.at(-1)?.id ?? 0);
      }
    }
  }
  return {
    book, heard, report, open,
    start() {
      pages = [];
      next = 0;
      open(book.begin() ?? ENGINE_NEW_TAB);
      report();
    },
    load(url: string, looks: Partial<EngineTab>) {
      pages = pages.map((page) => page.url === url ? { ...page, loading: false, ...looks } : page);
      report();
    },
    ask(command: EngineCommand) { book.command(command); report(); },
    pages: () => pages.map(({ url }) => url),
    tabs: () => tabs,
    urls: () => tabs.map(({ url }) => url),
    active: () => tabs.find((tab) => tab.active)?.url,
    id: (url: string) => tabs.find((tab) => tab.url === url)?.id ?? -1,
  };
}

describe("the last run's tabs on macOS", () => {
  test("all come back in order as they looked, and only the front one loads", () => {
    const run = chromium(KEPT);
    run.start();
    expect(run.tabs().map(({ title, favicon }) => [title, favicon])).toEqual([["A", ICON], ["B", ""], ["C", ""]]);
    expect(run.active()).toBe("https://b.test/");
    expect(run.pages()).toEqual(["https://b.test/"]);
  });

  test("a waiting tab loads when it is shown, and keeps its id and place", () => {
    const run = chromium(KEPT);
    run.start();
    const a = run.id("https://a.test/");
    run.ask({ type: "activate", tab: a });
    expect(run.urls()).toEqual(KEPT.map(({ url }) => url));
    expect(run.tabs()[0]).toMatchObject({ id: a, active: true, title: "A", favicon: ICON });
    run.load("https://a.test/", { title: "A, new" });
    expect(run.tabs()[0]).toMatchObject({ title: "A, new", favicon: ICON });
    // Somewhere else, nothing of the old page stays.
    run.ask({ type: "go", tab: a, url: "https://d.test/" });
    expect(run.tabs()[0]).toMatchObject({ id: a, url: "https://d.test/", favicon: "" });
    expect(run.pages()).toHaveLength(2);
  });

  test("what is asked while a page opens waits for it, and only one page opens", () => {
    const run = chromium(KEPT);
    run.start();
    const c = run.id("https://c.test/");
    run.book.command({ type: "activate", tab: c });
    run.book.command({ type: "activate", tab: c });
    run.book.command({ type: "mute", tab: c, muted: true });
    run.report();
    run.report();
    expect(run.pages()).toEqual(["https://b.test/", "https://c.test/"]);
    expect(run.tabs()[2]).toMatchObject({ id: c, active: true, muted: true });
  });

  test("the developer tools name their tab, and go with Chromium while their page comes back", () => {
    const run = chromium(KEPT);
    run.start();
    const c = run.id("https://c.test/");
    run.ask({ type: "devtools", tab: c });
    expect(run.heard.slice(-2)).toMatchObject([{ type: "go", url: "https://c.test/" }, { type: "devtools", tab: 2 }]);
    run.open("devtools://devtools/tools.html", false, 2);
    run.report();
    expect(run.tabs().at(-1)).toMatchObject({ inspects: c, active: true });
    run.start();
    expect(run.urls()).toEqual(KEPT.map(({ url }) => url));
    expect(run.active()).toBe("https://c.test/");
  });

  test("a page a site opens is a new tab at the end", () => {
    const run = chromium(KEPT);
    run.start();
    run.open("https://popup.test/");
    run.report();
    expect(run.urls()).toEqual([...KEPT.map(({ url }) => url), "https://popup.test/"]);
    expect(new Set(run.tabs().map(({ id }) => id)).size).toBe(4);
  });

  test("a waiting tab closes without loading", () => {
    const run = chromium(KEPT);
    run.start();
    run.ask({ type: "close", tab: run.id("https://a.test/") });
    expect(run.urls()).toEqual(["https://b.test/", "https://c.test/"]);
    expect(run.pages()).toEqual(["https://b.test/"]);
  });

  test("the only loaded tab closes though Chromium keeps its last page, which goes once another opens", () => {
    const run = chromium(KEPT);
    run.start();
    run.ask({ type: "close", tab: run.id("https://b.test/") });
    expect(run.urls()).toEqual(["https://a.test/", "https://c.test/"]);
    expect(run.active()).toBeUndefined();
    run.ask({ type: "go", url: "https://behind.test/", background: true });
    expect(run.active()).toBeUndefined();
    run.ask({ type: "activate", tab: run.id("https://c.test/") });
    run.report();
    expect(run.active()).toBe("https://c.test/");
    expect(run.pages()).toEqual(["https://behind.test/", "https://c.test/"]);
    expect(run.urls()).toEqual(["https://a.test/", "https://c.test/", "https://behind.test/"]);
  });

  test("the very last tab stays, blank, as Chromium keeps it", () => {
    const run = chromium([{ url: "https://a.test/", front: true }]);
    run.start();
    run.ask({ type: "close", tab: run.id("https://a.test/") });
    expect(run.urls()).toEqual([ENGINE_NEW_TAB]);
  });

  test("a Chromium started after a crash gets them all back under their ids, the shown one first", () => {
    const run = chromium(KEPT);
    run.start();
    run.ask({ type: "activate", tab: run.id("https://c.test/") });
    run.load("https://c.test/", { title: "C, new", favicon: ICON });
    run.ask({ type: "mute", tab: run.id("https://c.test/"), muted: true });
    const before = run.tabs().map(({ id, url, title }) => ({ id, url, title }));
    run.start();
    run.report();
    expect(run.tabs().map(({ id, url, title }) => ({ id, url, title }))).toEqual(before);
    expect(run.pages()).toEqual(["https://c.test/"]);
    expect(run.tabs()[2]).toMatchObject({ active: true, muted: true, favicon: ICON });
  });

  test("with nothing kept, Chromium opens its new tab", () => {
    const run = chromium();
    run.start();
    expect(run.urls()).toEqual([ENGINE_NEW_TAB]);
    expect(run.book.idOf(1)).toBe(run.tabs()[0]?.id as number);
    expect(run.book.idOf(9)).toBe(0);
  });
});
