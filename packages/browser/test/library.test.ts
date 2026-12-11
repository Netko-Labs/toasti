import { describe, expect, test } from "bun:test";
import { type Download, parseEngineLine } from "../src/bridge/protocol.ts";
import { keyAction } from "../src/shell/Shell.tsx";
import { clearFrom, dayLabel, downloadStatus, formatBytes, showAction } from "../src/shell/Library.tsx";
import { commandItems } from "../src/state/commands.ts";
import { reduce } from "../src/state/reduce.ts";
import { stubState } from "../src/state/stub.ts";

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
  test("open the history view and the downloads panel, and put them away", () => {
    const state = stubState();
    expect(keyAction(state, "dashi", key("y", { meta: true }))).toEqual({ type: "openPanel", panel: "history" });
    const open = reduce(state, { type: "openPanel", panel: "downloads" });
    expect(open.overlay).toEqual({ kind: "downloads" });
    expect(keyAction(open, "dashi", key("j", { meta: true }))).toEqual({ type: "closeOverlay" });
    expect(keyAction(open, "dashi", key("escape"))).toEqual({ type: "closeOverlay" });
  });
});

describe("Chrome's commands the shell takes", () => {
  test("are parsed, known ones only", () => {
    expect(line({ type: "show", what: "history" })).toEqual({ type: "show", what: "history" });
    expect(line({ type: "show", what: "bookmarks" })).toBeNull();
  });

  test("open what the shell draws", () => {
    const state = stubState();
    expect(showAction("downloads", state)).toEqual({ type: "openPanel", panel: "downloads" });
    expect(showAction("find", state)).toEqual({ type: "openFind" });
    expect(showAction("findNext", state)).toEqual({ type: "openFind" });
    expect(showAction("findPrevious", reduce(state, { type: "openFind" }))).toEqual({ type: "findStep", by: -1 });
    expect(showAction("address", state)).toEqual({ type: "openCommand", newTab: false, address: true });
    expect(showAction("newTab", state)).toEqual({ type: "newTab" });
    expect(showAction("settings", state)).toEqual({ type: "openPage", page: "settings" });
    expect(showAction("clearBrowsingData", state)).toEqual({ type: "openPage", page: "settings" });
  });
});
