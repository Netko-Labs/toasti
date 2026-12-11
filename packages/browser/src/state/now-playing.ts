/**
 * The now-playing widget's model (docs/decisions.md, 2026-12-11, "Now playing"): which tabs it
 * shows, in what order, and for how long. It shows any tab playing sound or media that isn't the
 * one in front, in any Space; the one that started playing last is in front, and the others are
 * counted under it. A paused media session stays 10 minutes (`LINGER_MS`), then goes; a tab that
 * closes goes at once. Sound without a media session (a game's, a call's) shows while it plays.
 */
import type { TabMedia } from "../bridge/protocol.ts";
import { showAddress } from "./address.ts";
import { activeTab } from "./reduce.ts";
import type { BrowserState, Space, Tab } from "./types.ts";

/** How long a paused source stays in the widget. */
export const LINGER_MS = 10 * 60_000;
/** How long the pill shows, with the sidebar hidden, when playback starts or changes. */
export const PILL_MS = 6_000;

/** What the shell remembers of a tab's sound. */
export interface Heard {
  /** When it last started playing: the widget's order, newest first. */
  started: number;
  /** When it stopped playing; null while it plays. */
  stopped: number | null;
}

/** Keyed by the shell's tab id. */
export type Heards = ReadonlyMap<string, Heard>;
export type MediaByTab = ReadonlyMap<string, TabMedia>;

/** A source the widget shows. */
export interface Source {
  tab: Tab;
  space: Space;
  media: TabMedia | null;
  playing: boolean;
  started: number;
}

/** Whether a tab plays: its media session says so, or Chrome hears it (muted or not). */
export function plays(tab: Tab, media: TabMedia | null): boolean {
  return media?.state === "playing" || tab.audible === true;
}

/**
 * The tabs' sound as of `now`: when each started and stopped playing. Tabs that never played,
 * and tabs that are gone, aren't kept.
 */
export function hear(previous: Heards, spaces: Space[], media: MediaByTab, now: number): Heards {
  const next = new Map<string, Heard>();
  for (const space of spaces) {
    for (const tab of space.tabs) {
      const old = previous.get(tab.id);
      if (plays(tab, media.get(tab.id) ?? null)) {
        next.set(tab.id, old && old.stopped === null ? old : { started: now, stopped: null });
      } else if (old) {
        next.set(tab.id, old.stopped === null ? { started: old.started, stopped: now } : old);
      }
    }
  }
  return next;
}

/** Whether a stopped source still shows: a paused media session, for `LINGER_MS`. */
function lingers(heard: Heard, media: TabMedia | null, now: number): boolean {
  return heard.stopped !== null && media?.state === "paused" && now - heard.stopped < LINGER_MS;
}

/** What the widget shows as of `now`, the latest to start first; never the tab in front. */
export function sources(state: BrowserState, heards: Heards, media: MediaByTab, now: number): Source[] {
  const shown = activeTab(state)?.id;
  const out: Source[] = [];
  for (const space of state.spaces) {
    for (const tab of space.tabs) {
      const heard = heards.get(tab.id);
      if (!heard || tab.id === shown) continue;
      const tabMedia = media.get(tab.id) ?? null;
      const playing = heard.stopped === null;
      if (!playing && !lingers(heard, tabMedia, now)) continue;
      out.push({ tab, space, media: tabMedia, playing, started: heard.started });
    }
  }
  return out.sort((a, b) => b.started - a.started);
}

/** When the next paused source goes (ms since the epoch), or null when none waits. */
export function nextExpiry(heards: Heards, now: number): number | null {
  let next: number | null = null;
  for (const heard of heards.values()) {
    if (heard.stopped === null) continue;
    const at = heard.stopped + LINGER_MS;
    if (at > now && (next === null || at < next)) next = at;
  }
  return next;
}

/** What the pill says for the front source: its tab and title while it plays; null otherwise. */
export function pillKey(front: Source | undefined): string | null {
  return front?.playing ? `${front.tab.id}\n${titleOf(front)}` : null;
}

/** The source's title: the track's, or its tab's. */
export function titleOf(source: Source): string {
  return source.media?.title || source.tab.title;
}

/** Under the title: the artist, or the site. */
export function subtitleOf(source: Source): string {
  return source.media?.artist || showAddress(source.tab.url).host;
}

/** The label over the row: what it does, and where ("Playing in Home", "Muted in Claude's Space"). */
export function stateLabel(source: Source): string {
  const verb = source.tab.muted ? "Muted" : source.playing ? "Playing" : "Paused";
  return `${verb} in ${source.space.name}`;
}

/** The buttons a source's card shows (play or pause, and skips only when the page offers them). */
export function controlsOf(source: Source): { toggle: "play" | "pause" | null; previous: boolean; next: boolean } {
  const media = source.media;
  if (!media || media.state === "none") return { toggle: null, previous: false, next: false };
  const toggle = media.state === "playing" ? "pause" : "play";
  return {
    toggle: media.actions.includes(toggle) ? toggle : null,
    previous: media.actions.includes("previousTrack"),
    next: media.actions.includes("nextTrack"),
  };
}
