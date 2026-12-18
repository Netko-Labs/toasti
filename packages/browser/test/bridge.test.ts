import { describe, expect, test } from "bun:test";
import { chromeCommand } from "../src/bridge/chrome-command.ts";
import { engineCommands } from "../src/bridge/commands.ts";
import { type EngineTab, encodeCommand, LineReader, parseEngineLine } from "../src/bridge/protocol.ts";
import { commandItems } from "../src/state/commands.ts";
import { ENGINE_NEW_TAB } from "../src/state/internal.ts";
import { activeTab, currentSpace, nextInSpace, reduce } from "../src/state/reduce.ts";
import { stubState } from "../src/state/stub.ts";
import type { BrowserState } from "../src/state/types.ts";

const tab = (id: number, url: string, active = false, title = ""): EngineTab => ({
  id,
  window: 1,
  title,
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

describe("protocol", () => {
  test("only an omitted favicon can inherit the same live tab's image", () => {
    const icon = "data:image/png;base64,iVBORw==";
    const previous = new Map([[5, icon]]);
    const current = tab(5, "https://a.test/");
    const read = (patch: Partial<EngineTab>) => {
      const line = JSON.stringify({ type: "tabs", tabs: [{ ...current, favicon: undefined, ...patch }] });
      const snapshot = parseEngineLine(line, previous);
      return snapshot?.type === "tabs" && snapshot.tabs[0]?.favicon;
    };
    expect(read({ title: "Updated" })).toBe(icon);
    expect(read({ id: 6 })).toBe("");
    expect(read({ favicon: "" })).toBe("");
    expect(read({ favicon: "https://a.test/icon.png" })).toBe("");
  });

  test("reads Chrome's lines, and nothing malformed", () => {
    expect(parseEngineLine('{"type":"hello","version":1}')).toEqual({ type: "hello", version: 1, features: [] });
    expect(parseEngineLine('{"type":"hello","version":1,"features":["clearData",3]}')).toEqual({
      type: "hello",
      version: 1,
      features: ["clearData"],
    });
    const tabs = parseEngineLine(JSON.stringify({ type: "tabs", tabs: [tab(4, "https://example.com/", true)] }));
    expect(tabs).toEqual({ type: "tabs", tabs: [tab(4, "https://example.com/", true)] });
    expect(parseEngineLine('{"type":"tabs","tabs":[{"id":"4"}]}')).toBeNull();
    // Favicons and progress: kept when well-formed; an older Chrome sends neither.
    const icon = "data:image/png;base64,iVBORw==";
    const withIcon = parseEngineLine(
      JSON.stringify({ type: "tabs", tabs: [{ ...tab(5, "https://a.test/"), favicon: icon, progress: 0.4, loading: true }] }),
    );
    expect(withIcon?.type === "tabs" && withIcon.tabs[0]).toMatchObject({ favicon: icon, progress: 0.4 });
    const { favicon: _f, progress: _p, ...old } = tab(6, "https://b.test/");
    const older = parseEngineLine(JSON.stringify({ type: "tabs", tabs: [old] }));
    expect(older?.type === "tabs" && older.tabs[0]).toMatchObject({ favicon: "", progress: 1 });
    const sneaky = parseEngineLine(JSON.stringify({ type: "tabs", tabs: [{ ...tab(7, "https://c.test/"), favicon: "https://x/" }] }));
    expect(sneaky?.type === "tabs" && sneaky.tabs[0]?.favicon).toBe("");
    const oom = parseEngineLine(JSON.stringify({ type: "tabs", tabs: [{ ...tab(8, "https://d.test/"), crashed: "oom" }] }));
    expect(oom?.type === "tabs" && oom.tabs[0]?.crashed).toBe("oom");
    const odd = parseEngineLine(JSON.stringify({ type: "tabs", tabs: [{ ...tab(9, "https://e.test/"), crashed: "boom" }] }));
    expect(odd?.type === "tabs" && odd.tabs[0]?.crashed).toBe("");
    // Sound: a tab playing, muted; an older Chrome sends neither (no speaker).
    const loud = parseEngineLine(JSON.stringify({ type: "tabs", tabs: [{ ...tab(10, "https://f.test/"), audible: true, muted: true }] }));
    expect(loud?.type === "tabs" && loud.tabs[0]).toMatchObject({ audible: true, muted: true });
    const { audible: _a, muted: _m, ...silent } = tab(11, "https://g.test/");
    const quiet = parseEngineLine(JSON.stringify({ type: "tabs", tabs: [silent] }));
    expect(quiet?.type === "tabs" && quiet.tabs[0]).toMatchObject({ audible: false, muted: false });
    expect(encodeCommand({ type: "mute", tab: 10, muted: true })).toBe('{"type":"mute","tab":10,"muted":true}\n');
    expect(parseEngineLine('{"type":"downloadFolder","path":"/home/a/Downloads","managed":true}')).toEqual({
      type: "downloadFolder",
      path: "/home/a/Downloads",
      managed: true,
    });
    expect(parseEngineLine('{"type":"downloadFolder","path":"Downloads"}')).toBeNull();
    // The page's DevTools target: kept as given; an older Chrome sends none.
    const targeted = parseEngineLine(JSON.stringify({ type: "tabs", tabs: [{ ...tab(10, "https://f.test/"), target: "9A3F0C2E" }] }));
    expect(targeted?.type === "tabs" && targeted.tabs[0]?.target).toBe("9A3F0C2E");
    const { target: _t, ...untargeted } = tab(11, "https://g.test/");
    const noTarget = parseEngineLine(JSON.stringify({ type: "tabs", tabs: [untargeted] }));
    expect(noTarget?.type === "tabs" && noTarget.tabs[0]?.target).toBe("");
    expect(parseEngineLine("not json")).toBeNull();
    expect(parseEngineLine('{"type":"later"}')).toBeNull();
  });

  test("writes one line per command, and splits a stream into lines", () => {
    expect(encodeCommand({ type: "back", tab: 3 })).toBe('{"type":"back","tab":3}\n');
    expect(encodeCommand({ type: "go", url: "https://a.test/", background: true })).toBe('{"type":"go","url":"https://a.test/","background":true}\n');
    const reader = new LineReader();
    expect(reader.push('{"a":1}\n{"b"')).toEqual(['{"a":1}']);
    expect(reader.push(":2}\n\n")).toEqual(['{"b":2}']);
  });
});

describe("Chrome's tabs in Spaces", () => {
  test("new tabs join the current Space, and Chrome's active tab is shown", () => {
    let state = stubState(true);
    state = reduce(state, { type: "engineTabs", tabs: [tab(1, "https://a.example/", true, "A")] });
    expect(activeTab(state)).toMatchObject({ id: "e1", title: "A" });
    state = reduce(state, { type: "switchSpace", space: "weekend" });
    state = reduce(state, {
      type: "engineTabs",
      tabs: [tab(1, "https://a.example/"), tab(2, "https://b.example/", true)],
    });
    expect(state.space).toBe("weekend");
    expect(currentSpace(state).tabs.map((t) => t.id)).toEqual(["e2"]);
    expect(state.spaces.find((s) => s.id === "home")?.tabs.map((t) => t.id)).toEqual(["e1"]);
  });

  test("Chrome showing a tab of another Space goes to that Space", () => {
    let state = stubState(true);
    state = reduce(state, { type: "engineTabs", tabs: [tab(1, "https://a.example/", true), tab(2, "https://b.example/")] });
    state = reduce(state, { type: "switchSpace", space: "weekend" });
    state = reduce(state, { type: "engineTabs", tabs: [tab(1, "https://a.example/"), tab(2, "https://b.example/", true)] });
    expect(state.space).toBe("home");
    expect(currentSpace(state).active).toBe("e2");
  });

  test("an empty Space stays shown while the tab Chrome still shows changes (a title, its sound)", () => {
    let state = stubState(true);
    state = reduce(state, { type: "engineTabs", tabs: [tab(1, "https://a.example/", true)] });
    state = reduce(state, { type: "switchSpace", space: "weekend" });
    state = reduce(state, { type: "engineTabs", tabs: [{ ...tab(1, "https://a.example/", true), title: "Next song", audible: true }] });
    expect(state.space).toBe("weekend");
    expect(state.spaces.find((s) => s.id === "home")?.tabs[0]).toMatchObject({ title: "Next song", audible: true });
  });

  test("a Favorite saved before its icon loads keeps the exact page's latest image", () => {
    const url = "https://example.test/inbox";
    const pin = { id: "p1", url, title: "Inbox" };
    const original = { ...stubState(true), pins: [pin] };
    const favicon = "data:image/png;base64,iVBORw==";
    const other = { ...tab(2, url + "/other"), favicon: "data:image/png;base64,AAAA" };
    const pending = reduce(original, { type: "engineTabs", tabs: [tab(1, url, true), other] });
    expect(pending.pins).toBe(original.pins);
    const loaded = reduce(pending, { type: "engineTabs", tabs: [{ ...tab(1, url, true), favicon }, other] });
    expect(loaded.pins).toEqual([{ ...pin, favicon }]);
    expect(reduce(loaded, { type: "engineTabs", tabs: [other] }).pins).toBe(loaded.pins);
  });

  test("a closed tab leaves its Space, and an untitled one is named by its site", () => {
    let state = stubState(true);
    state = reduce(state, { type: "engineTabs", tabs: [tab(1, "https://a.example/", true), tab(2, "https://www.b.example/x")] });
    state = reduce(state, { type: "engineTabs", tabs: [tab(2, "https://www.b.example/x", true)] });
    expect(currentSpace(state).tabs).toHaveLength(1);
    expect(activeTab(state)).toMatchObject({ id: "e2", title: "www.b.example" });
  });
});

describe("commands for Chrome", () => {
  const withTabs = () =>
    reduce(
      { ...stubState(true), pins: stubState().pins },
      { type: "engineTabs", tabs: [tab(1, "https://a.example/", true), tab(2, "https://tides.example")] },
    );

  test("typing goes in the shown tab, or a new one", () => {
    const state = withTabs();
    expect(engineCommands(state, { type: "go", text: "example.com", newTab: false })).toEqual([
      { type: "go", url: "https://example.com", tab: 1 },
    ]);
    expect(engineCommands(state, { type: "go", text: "example.com", newTab: true })).toEqual([
      { type: "go", url: "https://example.com" },
    ]);
    expect(engineCommands(state, { type: "go", text: " ", newTab: false })).toEqual([]);
  });

  test("tabs, pins, Spaces and the page's buttons", () => {
    const state = withTabs();
    expect(engineCommands(state, { type: "close", tab: "e2" })).toEqual([{ type: "close", tab: 2 }]);
    // The shown tab: its Space's next is shown first, not the one Chrome would pick (maybe another Space's).
    const shown = activeTab(state)?.id as string;
    const after = nextInSpace(currentSpace(state), shown);
    expect(after).not.toBeNull();
    expect(engineCommands(state, { type: "close", tab: shown })).toEqual([
      { type: "activate", tab: Number(after?.slice(1)) },
      { type: "close", tab: Number(shown.slice(1)) },
    ]);
    // When the next is one of the shell's own pages, the nearest of Chrome's in the Space is shown instead.
    const space = currentSpace(state);
    const at = space.tabs.findIndex((t) => t.id === shown);
    const withPage = {
      ...state,
      spaces: state.spaces.map((s) =>
        s.id === space.id ? { ...s, tabs: [...s.tabs.slice(0, at + 1), { id: "toasti:settings#1", title: "Settings", url: "toasti:settings" }, ...s.tabs.slice(at + 1)] } : s,
      ),
    };
    const commands = engineCommands(withPage, { type: "close", tab: shown });
    expect(commands[0]?.type).toBe("activate");
    expect(commands.at(-1)).toEqual({ type: "close", tab: Number(shown.slice(1)) });
    expect(engineCommands(state, { type: "cycle", by: 1 })).toEqual([{ type: "activate", tab: 2 }]);
    expect(engineCommands(state, { type: "openPin", pin: "tide" })).toEqual([{ type: "activate", tab: 2 }]);
    expect(engineCommands(state, { type: "openPin", pin: "broth" })).toEqual([
      { type: "go", url: "https://brothnotes.org" },
    ]);
    expect(engineCommands(state, { type: "reload" })).toEqual([{ type: "reload", tab: 1 }]);
    expect(engineCommands(state, { type: "switchSpace", space: "weekend" })).toEqual([]);
    expect(engineCommands(stubState(), { type: "close", tab: "stock" })).toEqual([]);
  });

  test("closing Chrome's last tab turns it into the new tab page", () => {
    const one = reduce(stubState(true), { type: "engineTabs", tabs: [tab(1, "https://a.example/", true)] });
    expect(engineCommands(one, { type: "close", tab: "e1" })).toEqual([{ type: "go", url: ENGINE_NEW_TAB, tab: 1 }]);
    // Chrome reports it back on that address, and the shell shows Toasti's new tab page for it.
    const closed = reduce(one, { type: "close", tab: "e1" });
    const back = reduce(closed, { type: "engineTabs", tabs: [tab(1, ENGINE_NEW_TAB, true)] });
    expect(activeTab(back)).toMatchObject({ id: "e1", url: "toasti:newtab" });
  });

  test("with Chrome as the engine, the shell doesn't make tabs itself", () => {
    const state = reduce(withTabs(), { type: "go", text: "example.com", newTab: true });
    expect(currentSpace(state).tabs).toHaveLength(2);
  });
});

describe("how Chrome starts", () => {
  test("with core dumps off, exec'd so it keeps its pid and fds, its arguments untouched", async () => {
    const command = chromeCommand("/bin/sh", ["-c", 'ulimit -c; echo "$$ $1"', "it's", "a b"]);
    expect(command.slice(0, 2)).toEqual(["/bin/sh", "-c"]);
    const child = Bun.spawn(command, { stdout: "pipe" });
    const out = (await new Response(child.stdout).text()).trim().split("\n");
    expect(out[0]).toBe("0");
    // The pid the shell spawned is Chrome's own, and each argument arrives whole.
    expect(out[1]).toBe(`${child.pid} a b`);
  });
});

describe("sound", () => {
  const playing = (): BrowserState => {
    let state = stubState(true);
    state = reduce(state, {
      type: "engineTabs",
      tabs: [{ ...tab(1, "https://radio.example/", true), audible: true }, tab(2, "https://b.example/"), { ...tab(3, "https://c.example/"), muted: true }],
    });
    return state;
  };

  test("the speaker mutes and unmutes the tab in Chrome, shown at once", () => {
    const state = playing();
    expect(engineCommands(state, { type: "mute", tab: "e1", muted: true })).toEqual([{ type: "mute", tab: 1, muted: true }]);
    const muted = reduce(state, { type: "mute", tab: "e1", muted: true });
    expect(currentSpace(muted).tabs[0]?.muted).toBe(true);
  });

  test("Mute all tabs mutes the tabs playing; Unmute all tabs, the muted ones", () => {
    const state = playing();
    expect(engineCommands(state, { type: "muteAll", muted: true })).toEqual([{ type: "mute", tab: 1, muted: true }]);
    expect(engineCommands(state, { type: "muteAll", muted: false })).toEqual([{ type: "mute", tab: 3, muted: false }]);
  });

  test("the command bar offers to mute this tab, and all tabs while one plays", () => {
    const state = reduce(playing(), { type: "openCommand", newTab: false, query: "mute" });
    const labels = commandItems(state, "linux", 0).map((item) => item.label);
    expect(labels).toContain("Mute this tab");
    expect(labels).toContain("Mute all tabs");
    const quiet = reduce(state, { type: "muteAll", muted: true });
    const after = commandItems(reduce(quiet, { type: "openCommand", newTab: false, query: "mute" }), "linux", 0).map(
      (item) => item.label,
    );
    expect(after).toContain("Unmute this tab");
    expect(after).toContain("Unmute all tabs");
  });
});
