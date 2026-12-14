import { describe, expect, test } from "bun:test";
import { type Download, parseEngineLine } from "../src/bridge/protocol.ts";
import { keyAction } from "../src/shell/Shell.tsx";
import { clearFrom, dayLabel, downloadStatus, formatBytes, showAction } from "../src/shell/Library.tsx";
import { commandItems } from "../src/state/commands.ts";
import { activeTab, reduce } from "../src/state/reduce.ts";
import { stubState } from "../src/state/stub.ts";
import { downloadGroups, downloadMeta, fileIcon } from "../src/shell/DownloadsPage.tsx";
import { historyDays } from "../src/shell/HistoryPage.tsx";
import { cleanLink } from "../src/state/clean-link.ts";
import { internalPage } from "../src/state/internal.ts";
import type { Space } from "../src/state/types.ts";
import { MAX_VISITS, noteVisits, parseVisits, seenIn, serializeVisits } from "../src/state/visits.ts";

const line = (value: unknown) => parseEngineLine(JSON.stringify(value));
const key = (k: string, mods: Partial<{ ctrl: boolean; meta: boolean; shift: boolean }> = {}) => ({
  key: k,
  ctrl: false,
  meta: false,
  alt: false,
  shift: false,
  repeat: false,
  ...mods,
});

const download = (change: Partial<Download> = {}): Download => ({
  id: "g1",
  url: "https://a.test/f.zip",
  name: "f.zip",
  path: "/home/me/Downloads/f.zip",
  received: 0,
  total: 0,
  speed: 0,
  state: "progress",
  paused: false,
  canResume: false,
  danger: "",
  removed: false,
  started: 0,
  ...change,
});

describe("downloads from Chrome", () => {
  test("a list, with unknown states taken as failed and bad items dropped", () => {
    expect(
      line({
        type: "downloads",
        downloads: [
          { id: "g1", name: "f.zip", received: 10, total: 20, state: "progress", danger: "warn" },
          { id: "g2", state: "exploded" },
          { name: "no id" },
        ],
      }),
    ).toEqual({
      type: "downloads",
      downloads: [
        download({ path: "", url: "", received: 10, total: 20, danger: "warn" }),
        download({ id: "g2", url: "", name: "", path: "", state: "interrupted" }),
      ],
    });
  });

  test("what a download's line says", () => {
    expect(downloadStatus(download({ received: 1_500_000, total: 10_000_000, speed: 250_000 }))).toBe(
      "1.5 MB of 10 MB, 250 KB/s",
    );
    expect(downloadStatus(download({ paused: true, received: 1000, total: 2000 }))).toBe("Paused, 1.0 KB of 2.0 KB");
    expect(downloadStatus(download({ state: "complete", total: 42 }))).toBe("42 B");
    expect(downloadStatus(download({ state: "complete", removed: true }))).toBe("Moved or deleted");
    expect(downloadStatus(download({ state: "interrupted" }))).toBe("Failed");
    expect(downloadStatus(download({ danger: "warn" }))).toBe("This file may harm your computer");
    expect(downloadStatus(download({ danger: "malicious", state: "cancelled" }))).toBe("Blocked: this file is dangerous");
    expect(formatBytes(999)).toBe("999 B");
    expect(formatBytes(2_500_000_000)).toBe("2.5 GB");
  });
});

describe("history", () => {
  test("results and changes from Chrome", () => {
    expect(
      line({
        type: "historyResults",
        request: 3,
        entries: [{ url: "https://a.test/", title: "A", time: 5 }, { title: "no url" }],
        end: true,
      }),
    ).toEqual({ type: "historyResults", request: 3, entries: [{ url: "https://a.test/", title: "A", time: 5 }], end: true });
    expect(line({ type: "historyChanged" })).toEqual({ type: "historyChanged" });
  });

  test("the command bar lists history's pages after the open tabs, without the open ones", () => {
    let state = reduce(stubState(), { type: "openCommand", newTab: false });
    const open = state.spaces[0]?.tabs[0];
    if (!open) throw new Error("the stub has tabs");
    const word = open.title;
    state = reduce(state, { type: "query", text: word });
    state = reduce(state, {
      type: "historyHits",
      query: word,
      hits: [
        { url: open.url, title: open.title, time: 2 },
        { url: "https://old.test/", title: `${word} from last week`, time: 1 },
      ],
    });
    const items = commandItems(state, "dashi");
    const groups = items.map((item) => item.group);
    const history = items.filter((item) => item.group === "History");
    expect(history.map((item) => item.label)).toEqual([`${word} from last week`]);
    expect(groups.lastIndexOf("Tabs")).toBeLessThan(groups.indexOf("History"));
    expect(history[0]?.action).toEqual({ type: "go", text: "https://old.test/", newTab: false });
  });

  test("hits for an older query are dropped", () => {
    let state = reduce(stubState(), { type: "openCommand", newTab: false });
    state = reduce(state, { type: "query", text: "new" });
    state = reduce(state, { type: "historyHits", query: "ne", hits: [{ url: "https://x.test/", title: "x", time: 1 }] });
    expect(state.command?.history).toBeUndefined();
  });

  test("days and ranges", () => {
    const now = new Date(2026, 11, 11, 9, 0).getTime();
    expect(dayLabel(now - 3_600_000, now)).toBe("Today");
    expect(dayLabel(new Date(2026, 11, 10, 23, 0).getTime(), now)).toBe("Yesterday");
    expect(dayLabel(new Date(2026, 11, 1, 12, 0).getTime(), now)).toBe("Tuesday, December 1");
    expect(clearFrom("hour", now)).toBe(now - 3_600_000);
    expect(clearFrom("all", now)).toBe(0);
  });
});

describe("❖Y and ❖J", () => {
  test("open History and Downloads as Toasti's own pages, once per Space", () => {
    const state = stubState();
    expect(keyAction(state, "dashi", key("y", { meta: true }))).toEqual({ type: "openPage", page: "history" });
    expect(keyAction(state, "linux", key("j", { ctrl: true }))).toEqual({ type: "openPage", page: "downloads" });
    let open = reduce(state, { type: "openPage", page: "downloads" });
    expect(activeTab(open)).toMatchObject({ url: "toasti:downloads", title: "Downloads" });
    expect(open.overlay).toBeNull();
    const id = activeTab(open)?.id;
    open = reduce(reduce(open, { type: "activate", tab: "kombu" }), { type: "openPage", page: "downloads" });
    expect(activeTab(open)?.id).toBe(id);
    expect(internalPage("toasti:history")).toBe("history");
    expect(internalPage("toasti://Downloads")).toBe("downloads");
    expect(internalPage("toasti:bookmarks")).toBeNull();
  });
});

describe("the History page", () => {
  test("groups pages by day, and filters them by the Space they were seen in", () => {
    const now = new Date(2026, 11, 14, 19, 0).getTime();
    const at = (d: number, h: number) => new Date(2026, 11, d, h, 0).getTime();
    const days = historyDays(
      [
        { url: "https://a.example/", title: "A", time: at(14, 18) },
        { url: "https://b.example/", title: "B", time: at(14, 9) },
        { url: "https://c.example/", title: "C", time: at(13, 21) },
        { url: "https://d.example/", title: "D", time: at(10, 8) },
      ],
      now,
    );
    expect(days.map((d) => [d.title, d.entries.length])).toEqual([
      ["Today · Monday 14 December", 2],
      ["Yesterday · Sunday 13 December", 1],
      ["Thursday 10 December", 1],
    ]);
    const space = (id: string, urls: string[]) => ({ ...stubState().spaces[0], id, agent: undefined, tabs: urls.map((url, i) => ({ id: `${id}${i}`, title: "", url })) }) as Space;
    let visits = noteVisits(new Map(), [space("work", ["https://a.example/", "toasti:settings"]), space("home", ["https://b.example/"])]);
    visits = noteVisits(visits, [space("home", ["https://a.example/"])]);
    expect(seenIn(visits, "https://a.example/", "work")).toBe(true);
    expect(seenIn(visits, "https://a.example/", "home")).toBe(true);
    expect(seenIn(visits, "https://b.example/", "work")).toBe(false);
    expect(seenIn(visits, "https://never.example/", null)).toBe(true);
    expect(visits.has("toasti:settings")).toBe(false);
    // Nothing new keeps the same record; the file round-trips, and the oldest go past the cap.
    expect(noteVisits(visits, [space("home", ["https://b.example/"])])).toBe(visits);
    expect(parseVisits(serializeVisits(visits))).toEqual(visits);
    expect(parseVisits("{")).toEqual(new Map());
    const many = noteVisits(new Map(), [space("x", Array.from({ length: MAX_VISITS + 3 }, (_, i) => `https://p${i}.example/`))]);
    expect(many.size).toBe(MAX_VISITS);
    expect(many.has("https://p0.example/")).toBe(false);
  });

  test("a clean link drops the trackers and keeps the rest", () => {
    expect(cleanLink("https://a.example/x?utm_source=mail&id=4&fbclid=abc#top")).toBe("https://a.example/x?id=4#top");
    expect(cleanLink("https://a.example/x?q=bread")).toBe("https://a.example/x?q=bread");
    expect(cleanLink("not a url")).toBe("not a url");
    // What is kept stays as it was written.
    expect(cleanLink("https://a.example/s?q=a%20b&tag=x,y&utm_medium=x")).toBe("https://a.example/s?q=a%20b&tag=x,y");
    expect(cleanLink("https://a.example/s?gclid=1")).toBe("https://a.example/s");
  });
});

describe("the Downloads page", () => {
  const d = (change: Partial<Download>): Download => ({
    id: "1",
    url: "https://files.example/a.pdf",
    name: "a.pdf",
    path: "/home/someone/Downloads/a.pdf",
    received: 0,
    total: 0,
    speed: 0,
    state: "complete",
    paused: false,
    canResume: false,
    danger: "",
    removed: false,
    started: new Date(2026, 11, 14, 10, 42).getTime(),
    ...change,
  });
  test("lists what runs first, then the rest by day, and searches by name and site", () => {
    const now = new Date(2026, 11, 14, 19, 0).getTime();
    const going = d({ id: "g", state: "progress", received: 15_100_000, total: 24_800_000, speed: 3_200_000 });
    const old = d({ id: "o", name: "old.zip", started: new Date(2026, 11, 8, 9, 0).getTime() });
    const failed = d({ id: "f", name: "sizes.xlsx", state: "interrupted" });
    const groups = downloadGroups([going, d({}), failed, old], "", now);
    expect(groups.map((g) => [g.title, g.downloads.map((x) => x.id)])).toEqual([
      ["In progress", ["g"]],
      ["Today", ["1", "f"]],
      ["Tuesday 8 December", ["o"]],
    ]);
    expect(downloadGroups([going, old], "OLD", now).map((g) => g.title)).toEqual(["Tuesday 8 December"]);
    expect(downloadGroups([going, old], "files.example", now)).toHaveLength(2);
    expect(downloadMeta(going)).toBe("15 MB of 25 MB · 3.2 MB/s · 3 seconds left");
    expect(downloadMeta(d({ state: "progress", paused: true, received: 88_000_000, total: 210_000_000 }))).toBe("Paused · 88 MB of 210 MB");
    expect(downloadMeta(failed)).toStartWith("Failed");
    expect(downloadMeta(d({ total: 4000 }))).toMatch(/^4\.0 KB · files\.example · /);
    expect(fileIcon("crumb.JPG")).toBe("file-image");
    expect(fileIcon("timer.tar.gz")).toBe("file-zip");
    expect(fileIcon("notes.txt")).toBe("file");
  });
});

describe("Chrome's commands the shell takes", () => {
  test("are parsed, known ones only", () => {
    expect(line({ type: "show", what: "history" })).toEqual({ type: "show", what: "history" });
    expect(line({ type: "show", what: "bookmarks" })).toBeNull();
  });

  test("open what the shell draws", () => {
    const state = stubState();
    expect(showAction("downloads", state)).toEqual({ type: "openPage", page: "downloads" });
    expect(showAction("history", state)).toEqual({ type: "openPage", page: "history" });
    expect(showAction("find", state)).toEqual({ type: "openFind" });
    expect(showAction("findNext", state)).toEqual({ type: "openFind" });
    expect(showAction("findPrevious", reduce(state, { type: "openFind" }))).toEqual({ type: "findStep", by: -1 });
    expect(showAction("address", state)).toEqual({ type: "openCommand", newTab: false, address: true });
    expect(showAction("newTab", state)).toEqual({ type: "newTab" });
    expect(showAction("settings", state)).toEqual({ type: "openPage", page: "settings" });
    expect(showAction("clearBrowsingData", state)).toEqual({ type: "openPage", page: "settings" });
  });
});
