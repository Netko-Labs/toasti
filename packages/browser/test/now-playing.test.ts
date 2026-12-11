import { describe, expect, test } from "bun:test";
import { engineCommands } from "../src/bridge/commands.ts";
import { type EngineTab, encodeCommand, parseEngineLine, type TabMedia } from "../src/bridge/protocol.ts";
import {
  controlsOf,
  hear,
  LINGER_MS,
  type MediaByTab,
  nextExpiry,
  pillKey,
  sources,
  stateLabel,
  subtitleOf,
  titleOf,
} from "../src/state/now-playing.ts";
import { reduce } from "../src/state/reduce.ts";
import { stubState } from "../src/state/stub.ts";
import type { BrowserState } from "../src/state/types.ts";

const tab = (id: number, url: string, extra: Partial<EngineTab> = {}): EngineTab => ({
  id,
  window: 1,
  title: `Tab ${id}`,
  url,
  loading: false,
  back: false,
  forward: false,
  active: false,
  favicon: "",
  progress: 1,
  crashed: "",
  target: "",
  audible: false,
  muted: false,
  ...extra,
});

const media = (id: number, extra: Partial<TabMedia> = {}): TabMedia => ({
  type: "media",
  tab: id,
  state: "playing",
  title: "Ume season",
  artist: "Nights on the coast",
  album: "",
  artwork: "",
  actions: ["play", "pause"],
  video: false,
  pip: false,
  ...extra,
});

function withTabs(tabs: EngineTab[]): BrowserState {
  return reduce(stubState(true), { type: "engineTabs", tabs });
}

describe("the bridge's media", () => {
  test("reads a tab's media session, and nothing malformed", () => {
    const line = JSON.stringify({ ...media(4, { actions: ["pause", "nextTrack", "teleport" as never] }) });
    const parsed = parseEngineLine(line);
    expect(parsed).toMatchObject({ type: "media", tab: 4, state: "playing", actions: ["pause", "nextTrack"] });
    expect(parseEngineLine(JSON.stringify({ type: "media", tab: 4, state: "loud" }))).toBeNull();
    expect(parseEngineLine(JSON.stringify({ type: "media", state: "paused" }))).toBeNull();
    // Artwork is only ever an image's data.
    const odd = parseEngineLine(JSON.stringify(media(4, { artwork: "https://x.test/a.png" })));
    expect(odd?.type === "media" && odd.artwork).toBe("");
  });

  test("asks Chrome to play, pause and skip", () => {
    expect(encodeCommand({ type: "media", tab: 3, action: "nextTrack" })).toBe('{"type":"media","tab":3,"action":"nextTrack"}\n');
  });
});

describe("now playing", () => {
  const front = tab(1, "https://a.test/", { active: true });

  test("shows a tab playing that isn't in front, never the one in front", () => {
    const state = withTabs([front, tab(2, "https://radio.test/listen", { audible: true })]);
    const heards = hear(new Map(), state.spaces, new Map(), 1000);
    const list = sources(state, heards, new Map(), 1000);
    expect(list.map((s) => s.tab.id)).toEqual(["e2"]);
    expect(subtitleOf(list[0]!)).toBe("radio.test");
    expect(stateLabel(list[0]!)).toMatch(/^Playing in /);
    // The tab in front playing is not in the widget.
    const loudFront = withTabs([{ ...front, audible: true }]);
    expect(sources(loudFront, hear(new Map(), loudFront.spaces, new Map(), 0), new Map(), 0)).toEqual([]);
  });

  test("the latest to start is in front; the others follow", () => {
    let state = withTabs([front, tab(2, "https://a.test/", { audible: true })]);
    let heards = hear(new Map(), state.spaces, new Map(), 1000);
    state = withTabs([front, tab(2, "https://a.test/", { audible: true }), tab(3, "https://b.test/", { audible: true })]);
    heards = hear(heards, state.spaces, new Map(), 2000);
    expect(sources(state, heards, new Map(), 2000).map((s) => s.tab.id)).toEqual(["e3", "e2"]);
  });

  test("a paused session stays ten minutes; sound without one goes when it stops", () => {
    const playing: MediaByTab = new Map([["e2", media(2)]]);
    const paused: MediaByTab = new Map([["e2", media(2, { state: "paused" })]]);
    const state = withTabs([front, tab(2, "https://a.test/"), tab(3, "https://b.test/", { audible: true })]);
    let heards = hear(new Map(), state.spaces, playing, 0);
    const quiet = withTabs([front, tab(2, "https://a.test/"), tab(3, "https://b.test/")]);
    heards = hear(heards, quiet.spaces, paused, 1000);
    expect(sources(quiet, heards, paused, 1000).map((s) => [s.tab.id, s.playing])).toEqual([["e2", false]]);
    expect(nextExpiry(heards, 1000)).toBe(1000 + LINGER_MS);
    expect(sources(quiet, heards, paused, 1000 + LINGER_MS)).toEqual([]);
    // Playing again brings it to the front again.
    heards = hear(heards, quiet.spaces, playing, 5000);
    expect(sources(quiet, heards, playing, 5000)[0]).toMatchObject({ playing: true, started: 5000 });
  });

  test("a closed tab goes at once", () => {
    const state = withTabs([front, tab(2, "https://a.test/")]);
    const paused: MediaByTab = new Map([["e2", media(2, { state: "paused" })]]);
    let heards = hear(new Map(), state.spaces, new Map([["e2", media(2)]]), 0);
    heards = hear(heards, state.spaces, paused, 10);
    const closed = withTabs([front]);
    heards = hear(heards, closed.spaces, paused, 20);
    expect(sources(closed, heards, paused, 20)).toEqual([]);
  });

  test("the card's buttons are what the page offers", () => {
    const state = withTabs([front, tab(2, "https://a.test/")]);
    const offered: MediaByTab = new Map([["e2", media(2, { actions: ["play", "pause", "nextTrack"] })]]);
    const [source] = sources(state, hear(new Map(), state.spaces, offered, 0), offered, 0);
    expect(controlsOf(source!)).toEqual({ toggle: "pause", previous: false, next: true });
    expect(titleOf(source!)).toBe("Ume season");
    expect(subtitleOf(source!)).toBe("Nights on the coast");
    // Sound with no player: no play or pause (the widget offers mute).
    const loud = withTabs([front, tab(3, "https://game.test/", { audible: true })]);
    const [game] = sources(loud, hear(new Map(), loud.spaces, new Map(), 0), new Map(), 0);
    expect(controlsOf(game!)).toEqual({ toggle: null, previous: false, next: false });
    expect(titleOf(game!)).toBe("Tab 3");
  });

  test("the pill follows what plays in front, and a muted tab says so", () => {
    const state = withTabs([front, tab(2, "https://a.test/", { audible: true, muted: true })]);
    const [source] = sources(state, hear(new Map(), state.spaces, new Map(), 0), new Map(), 0);
    expect(pillKey(source)).toBe("e2\nTab 2");
    expect(stateLabel(source!)).toMatch(/^Muted in /);
    expect(pillKey(undefined)).toBeNull();
  });

  test("going to a playing tab in another Space shows it there", () => {
    let state = withTabs([front, tab(2, "https://a.test/", { audible: true })]);
    const other = state.spaces.find((space) => space.tabs.some((t) => t.id === "e2"))!;
    state = reduce(state, { type: "moveTabs", tabs: ["e2"], space: state.spaces.find((s) => s.id !== other.id)!.id });
    expect(engineCommands(state, { type: "activate", tab: "e2" })).toEqual([{ type: "activate", tab: 2 }]);
  });
});
