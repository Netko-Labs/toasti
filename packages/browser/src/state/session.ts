/**
 * Which Space each of Chrome's tabs is in, kept between runs and restored
 * with Chrome's own session (docs/settings.md, "The session").
 *
 * Chrome restores its tabs itself ("continue where you left off",
 * chromium/ui-bridge), but its tab ids are new in every Chrome process, so
 * the shell can't key its Spaces by them across a restart. It keeps each
 * tab's address and Space in Chrome's order instead, and gives each restored
 * tab the Space of the first kept tab with the same address, in order.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { internalPage } from "./internal.ts";
import type { ReopenedTab } from "../bridge/mac-tabs.ts";
import type { EngineTab } from "../bridge/protocol.ts";
import { parseFaviconUrl } from "../favicon-files.ts";
import { tabId } from "./engine-tabs.ts";
import { isSplitLayout, MAIN, renamePages, type SplitLayout } from "./split.ts";
import type { BrowserState, Place, WaitingSplit } from "./types.ts";

/** A tab's address and where it was: its Space, and its pin, folder and when it was last seen when it had them. */
export interface SavedTab extends Place {
  url: string;
  /** How it looked, kept where Chromium doesn't restore its own tabs (macOS). */
  title?: string;
  icon?: string;
}

export interface SavedSession {
  version: 1;
  /** The Space shown at the last save. */
  space: string;
  /** Every tab, Space by Space, each Space's tabs in Chrome's order. */
  tabs: SavedTab[];
  /**
   * Each Space's split (`state/split.ts`), its panes named by their addresses (`MAIN` stays the
   * page area's tab). Chrome keeps no pane windows across a restart: the shell makes them again.
   */
  splits?: { space: string; layout: SplitLayout }[];
}

export const EMPTY_SESSION: SavedSession = { version: 1, space: "", tabs: [] };

/** `session.json` beside the settings file; `TOASTI_SESSION` names another. */
export function sessionPath(settingsFile: string, env: Record<string, string | undefined> = process.env): string {
  return env.TOASTI_SESSION ?? join(dirname(settingsFile), "session.json");
}

export function parseSession(text: string): SavedSession {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return EMPTY_SESSION;
  }
  if (typeof value !== "object" || value === null) return EMPTY_SESSION;
  const { space, tabs, splits } = value as Record<string, unknown>;
  const kept = Array.isArray(tabs)
    ? tabs.filter(
        (tab): tab is SavedTab =>
          typeof tab === "object" &&
          tab !== null &&
          typeof (tab as SavedTab).url === "string" &&
          typeof (tab as SavedTab).space === "string",
      )
    : [];
  return {
    version: 1,
    space: typeof space === "string" ? space : "",
    tabs: kept.map(({ url, title, icon, space: home, pinned, name, home: page, favorite, folder, seen }) => ({
      url,
      space: home,
      ...(typeof title === "string" && title.length > 0 ? { title: title.slice(0, 4096) } : {}),
      ...(typeof icon === "string" && parseFaviconUrl(icon) ? { icon } : {}),
      ...(pinned === true ? { pinned: true } : {}),
      ...(pinned === true && typeof name === "string" && name.length > 0 ? { name } : {}),
      ...(pinned === true && typeof page === "string" && page.length > 0 ? { home: page } : {}),
      ...(typeof favorite === "string" && favorite.length > 0 ? { favorite } : {}),
      ...(typeof folder === "string" && folder.length > 0 ? { folder } : {}),
      ...(typeof seen === "number" && Number.isFinite(seen) ? { seen } : {}),
    })),
    ...savedSplits(splits),
  };
}

function savedSplits(value: unknown): Pick<SavedSession, "splits"> {
  if (!Array.isArray(value)) return {};
  const splits = value.filter(
    (split): split is { space: string; layout: SplitLayout } =>
      typeof split === "object" && split !== null && typeof split.space === "string" && isSplitLayout(split.layout),
  );
  return splits.length > 0 ? { splits: splits.map(({ space, layout }) => ({ space, layout })) } : {};
}

export function loadSession(path: string): SavedSession {
  try {
    return parseSession(readFileSync(path, "utf8"));
  } catch {
    return EMPTY_SESSION;
  }
}

export function writeSession(session: SavedSession, path: string): void {
  try {
    mkdirSync(dirname(path), { recursive: true });
    const temporary = `${path}.${process.pid}.tmp`;
    writeFileSync(temporary, `${JSON.stringify(session, null, 2)}\n`);
    renameSync(temporary, path);
  } catch (error) {
    console.error(`toasti: session not saved to ${path}: ${error instanceof Error ? error.message : error}`);
  }
}

/** What to keep of the shell's state: every tab's address and Space, and its title and icon `withLooks`. */
export function snapshotSession(state: BrowserState, withLooks = false): SavedSession {
  return {
    version: 1,
    space: state.space,
    // The shell's own pages (new tab, Settings) aren't Chrome's to restore.
    tabs: state.spaces.flatMap((space) =>
      space.tabs.filter((tab) => internalPage(tab.url) === null).map((tab) => ({
        url: tab.url,
        space: space.id,
        ...(withLooks && tab.title ? { title: tab.title } : {}),
        ...(withLooks && tab.favicon ? { icon: tab.favicon } : {}),
        ...(tab.pinned ? { pinned: true } : {}),
        ...(tab.pinned && tab.name ? { name: tab.name } : {}),
        ...(tab.pinned && tab.home ? { home: tab.home } : {}),
        ...(tab.favorite ? { favorite: tab.favorite } : {}),
        ...(tab.folder ? { folder: tab.folder } : {}),
        ...(tab.lastActive !== undefined ? { seen: tab.lastActive } : {}),
      })),
    ),
    ...snapshotSplits(state),
  };
}

/** Each Space's split, and those still waiting for their panes, by the pages' addresses. */
function snapshotSplits(state: BrowserState): Pick<SavedSession, "splits"> {
  const layouts: WaitingSplit[] = [
    ...state.spaces.flatMap((space) => (space.split ? [{ space: space.id, layout: space.split }] : [])),
    ...(state.splitsWaiting ?? []),
  ];
  const splits = layouts.flatMap(({ space: id, layout }) => {
    const space = state.spaces.find((s) => s.id === id);
    const byAddress = renamePages(layout, (page) => (page === MAIN ? MAIN : (space?.tabs.find((tab) => tab.id === page)?.url ?? null)));
    return byAddress ? [{ space: id, layout: byAddress }] : [];
  });
  return splits.length > 0 ? { splits } : {};
}

/**
 * The splits to make again after a restart: each saved one whose pages are among the restored
 * tabs of its Space (by address, each tab once), its pages renamed to their tab ids.
 */
export function restoredSplits(saved: SavedSession, tabs: EngineTab[], places: Record<string, Place>): WaitingSplit[] {
  const used = new Set<string>();
  return (saved.splits ?? []).flatMap(({ space, layout }) => {
    const renamed = renamePages(layout, (page) => {
      if (page === MAIN) return MAIN;
      const tab = tabs.find((t) => t.url === page && places[tabId(t.id)]?.space === space && !used.has(tabId(t.id)));
      if (!tab) return null;
      used.add(tabId(tab.id));
      return tabId(tab.id);
    });
    return renamed ? [{ space, layout: renamed }] : [];
  });
}

/**
 * The Space of each restored tab (by the shell's tab id): the first unused
 * kept tab with its address, so two tabs on one address keep their order.
 * Tabs with no match (new ones, an address that changed) get none.
 */
export function restoredHomes(saved: SavedSession, tabs: EngineTab[], spaces: readonly string[]): Record<string, string> {
  return Object.fromEntries(Object.entries(restoredPlaces(saved, tabs, spaces)).map(([id, place]) => [id, place.space]));
}

/** As `restoredHomes`, with each tab's pin, folder and when it was last seen. */
export function restoredPlaces(saved: SavedSession, tabs: EngineTab[], spaces: readonly string[]): Record<string, Place> {
  const waiting = new Map<string, Place[]>();
  for (const { url, title: _, icon: __, ...place } of saved.tabs) {
    if (!spaces.includes(place.space)) continue;
    const list = waiting.get(url) ?? [];
    list.push(place);
    waiting.set(url, list);
  }
  const places: Record<string, Place> = {};
  for (const tab of tabs) {
    const place = waiting.get(tab.url)?.shift();
    if (place !== undefined) places[tabId(tab.id)] = place;
  }
  return places;
}

/** The saved tabs for a Chromium that doesn't restore its own (macOS); its front one is the shown Space's last seen. */
export function reopenedTabs(saved: SavedSession): ReopenedTab[] {
  const web = saved.tabs.filter((tab) => /^(https?|file):/i.test(tab.url));
  const front = web
    .filter((tab) => tab.space === saved.space)
    .reduce<SavedTab | undefined>((best, tab) => (best && (best.seen ?? 0) >= (tab.seen ?? 0) ? best : tab), undefined);
  return web.map((tab) => ({ url: tab.url, title: tab.title, icon: tab.icon, front: tab === front }));
}

/** The session without its tabs' looks, which a page may change every second. */
const placesIn = (session: SavedSession): string =>
  JSON.stringify({ ...session, tabs: session.tabs.map(({ title: _, icon: __, ...tab }) => tab) });

/** Writes the session a moment after the last change (`looksDelay` when only looks changed), and never the same twice. */
export function sessionSaver(write: (session: SavedSession) => void, delay = 400, looksDelay = 30_000): {
  save(session: SavedSession): void;
  flush(): void;
} {
  let written = "";
  let places = "";
  let pending: SavedSession | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const flush = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    if (pending === null) return;
    const text = JSON.stringify(pending);
    const session = pending;
    pending = null;
    if (text === written) return;
    written = text;
    places = placesIn(session);
    write(session);
  };
  return {
    save(session) {
      pending = session;
      const isMoved = placesIn(session) !== places;
      if (timer !== null && !isMoved) return;
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(flush, isMoved ? delay : looksDelay);
    },
    flush,
  };
}
