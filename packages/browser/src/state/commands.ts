// conventions: >300 lines — one list, ranked in one place; split when next touched
/**
 * What the command bar offers for a query: where the text goes, the tabs
 * that match, and the browser's actions. The plan ranks Dashi's own results
 * (settings, agents, actions) here too; those come when the shell finds Dashi
 * at run time.
 */
import { tintName } from "../glass.ts";
import { ctrlShiftLabel, hasPageTools, type Platform, shiftShortcutLabel, shortcutLabel, spaceKeyLabel } from "../platform.ts";
import type { IconName } from "../shell/icons.tsx";
import { THEMES as SIDEBAR_THEMES } from "../themes.ts";
import { isSearch, toUrl } from "./address.ts";
import { searchShortcut } from "./search.ts";
import { cleanLink } from "./clean-link.ts";
import { engineId } from "./engine-tabs.ts";
import { internalPage } from "./internal.ts";
import { activeTab, currentSpace, mutedByAll } from "./reduce.ts";
import { focusPaneItems, paneItems, splitItems } from "./panes.ts";
import { bookmarkItems } from "./library.ts";
import { readingListItems } from "./reading-list.ts";
import { printDebugItems } from "./print.ts";
import { zoomBadge } from "./site.ts";
import { rowOrder, tabLabel } from "./spaces.ts";
import type { Action, BrowserState, CleanedTab, Space, Tab, ThemeSetting } from "./types.ts";

export type CommandGroup = "Go" | "Tabs" | "Cleaned up" | "History" | "Actions" | "Move to" | "Split with";

export interface CommandItem {
  id: string;
  group: CommandGroup;
  label: string;
  /** Muted, on the right: where a tab lives, or the shortcut. */
  detail?: string;
  tab?: Tab | CleanedTab;
  /** The Space it is tagged with (a tab elsewhere), or the Space it moves to. */
  space?: Space;
  /** Its icon (`shell/icons.tsx`, Phosphor's): regular at rest, filled when selected. */
  icon?: IconName;
  /** Text it copies as it runs (through the host's clipboard), before its action. */
  copy?: string;
  action: Action;
}

const MOST = 8;
const DEVTOOLS_LABEL = "⌥⌘I";

const THEMES: { theme: ThemeSetting; label: string; icon: "monitor" | "sun" | "moon" }[] = [
  { theme: "system", label: "Theme: System", icon: "monitor" },
  { theme: "light", label: "Theme: Light", icon: "sun" },
  { theme: "dark", label: "Theme: Dark", icon: "moon" },
];

function matches(query: string, ...fields: string[]): boolean {
  const haystack = fields.join(" ").toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => haystack.includes(word));
}

/** When a tab was cleaned up, said briefly. */
export function ago(at: number, now: number): string {
  const minutes = Math.max(0, Math.round((now - at) / 60_000));
  if (minutes < 60) return minutes <= 1 ? "Just now" : `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? "Yesterday" : `${days} days ago`;
}

/** The tabs ⌃⇧M moves: the selection, or the shown tab. */
export function movingTabs(state: BrowserState): string[] {
  if (state.selected.length > 0) return state.selected;
  const tab = activeTab(state);
  return tab ? [tab.id] : [];
}

function moveItems(state: BrowserState, query: string): CommandItem[] {
  const tabs = movingTabs(state);
  const here = currentSpace(state).id;
  const items: CommandItem[] = rowOrder(state)
    .filter((space) => space.id !== here && !space.agent)
    .filter((space) => query === "" || matches(query, space.name))
    .map((space) => ({
      id: `move:${space.id}`,
      group: "Move to" as const,
      label: space.name,
      detail: `${space.tabs.length} ${space.tabs.length === 1 ? "tab" : "tabs"}`,
      space,
      action: { type: "moveTabs", tabs, space: space.id } as Action,
    }));
  items.push({
    id: "move:new",
    group: "Move to",
    label: tabs.length > 1 ? "New Space with these…" : "New Space with this tab…",
    icon: "plus",
    action: { type: "newSpace", tabs },
  });
  return items;
}

function cleanedItems(state: BrowserState, query: string, now: number): CommandItem[] {
  return state.cleaned
    .filter((tab) => query === "" || matches(query, tab.title, tab.url))
    .map((tab) => {
      const space = state.spaces.find((s) => s.id === tab.space);
      return {
        id: `cleaned:${tab.id}`,
        group: "Cleaned up" as const,
        label: tab.title,
        detail: `${space ? `${space.name} · ` : ""}${ago(tab.at, now)}`,
        tab,
        ...(space ? { space } : {}),
        action: { type: "restoreCleaned", id: tab.id } as Action,
      };
    });
}

/** Mute the shown tab (one of Chrome's), and mute every tab playing, or unmute every muted one. */
function soundItems(state: BrowserState, tab: Tab | null): CommandItem[] {
  const items: CommandItem[] = [];
  if (tab && engineId(tab.id) !== null) {
    items.push({
      id: "mute",
      group: "Actions",
      label: tab.muted ? "Unmute this tab" : "Mute this tab",
      icon: tab.muted ? "sound" : "muted",
      action: { type: "mute", tab: tab.id, muted: !tab.muted },
    });
  }
  const tabs = state.spaces.flatMap((space) => space.tabs);
  if (tabs.some((t) => mutedByAll(t, true))) {
    items.push({ id: "muteAll", group: "Actions", label: "Mute all tabs", icon: "muted", action: { type: "muteAll", muted: true } });
  } else if (tabs.some((t) => mutedByAll(t, false))) {
    items.push({ id: "unmuteAll", group: "Actions", label: "Unmute all tabs", icon: "sound", action: { type: "muteAll", muted: false } });
  }
  return items;
}

/**
 * The shown page's zoom, a copy of it, and putting the Space's other tabs to sleep (Chrome's tabs).
 */
function pageItems(state: BrowserState, tab: Tab | null, platform: Platform): CommandItem[] {
  if (!tab || internalPage(tab.url) !== null) return [];
  const isMac = platform === "mac";
  const devtools: CommandItem = {
    id: "devtools",
    group: "Actions",
    label: tab.inspects ? "Close developer tools" : "Open developer tools",
    detail: isMac ? DEVTOOLS_LABEL : "Beside the page",
    icon: "terminal-window",
    action: { type: "devtools", tab: tab.id },
  };
  if (tab.inspects) return [devtools];
  // The page's address and what is in it: any page Chrome shows.
  const web = /^https?:/.test(tab.url);
  const page: CommandItem[] = [
    ...(web
      ? [{ id: "cleanLink", group: "Actions" as const, label: "Copy clean link", detail: "Without trackers", icon: "link" as const, copy: cleanLink(tab.url), action: { type: "closeCommand" } as Action }]
      : []),
    ...(hasPageTools(platform)
      ? [{ id: "find", group: "Actions" as const, label: "Find on page", detail: shortcutLabel(platform, "F"), icon: "search" as const, action: { type: "openFind" } as Action }]
      : []),
    ...(web || tab.url.startsWith("file:")
      ? [{ id: "source", group: "Actions" as const, label: "View page source", detail: "New tab", icon: "code" as const, action: { type: "go", text: `view-source:${tab.url}`, newTab: true } as Action }]
      : []),
  ];
  if (engineId(tab.id) === null) return page;
  if (!hasPageTools(platform)) return [...page, devtools];
  const badge = zoomBadge(tab);
  const items: CommandItem[] = [
    { id: "zoomIn", group: "Actions", label: "Zoom in", detail: badge ?? shortcutLabel(platform, "+"), icon: "search", action: { type: "zoom", how: "in" } },
    { id: "zoomOut", group: "Actions", label: "Zoom out", detail: badge ?? shortcutLabel(platform, "−"), icon: "search", action: { type: "zoom", how: "out" } },
    ...(badge
      ? [{ id: "zoomReset", group: "Actions" as const, label: "Actual size", detail: badge, icon: "search" as const, action: { type: "zoom", how: "reset" } as Action }]
      : []),
    { id: "duplicate", group: "Actions", label: "Duplicate tab", icon: "copy", action: { type: "duplicateTab", tab: tab.id } },
    devtools,
  ];
  const sleepy = currentSpace(state).tabs.filter((t) => t.id !== tab.id && engineId(t.id) !== null && t.sleep !== "discarded" && !t.audible);
  items.unshift(...page);
  if (sleepy.length > 0) {
    items.push({
      id: "sleep",
      group: "Actions",
      label: sleepy.length === 1 ? "Put the other tab to sleep" : `Put ${sleepy.length} other tabs to sleep`,
      detail: "Frees memory",
      icon: "moon",
      action: { type: "sleepTabs", tabs: sleepy.map((t) => t.id) },
    });
  }
  return items;
}

/** History's pages for the command bar: those that match and aren't open in a tab. */
function historyItems(state: BrowserState, query: string): CommandItem[] {
  const open = new Set(state.spaces.flatMap((space) => space.tabs.map((tab) => tab.url)));
  const newTab = state.command?.newTab ?? false;
  return (state.command?.history ?? [])
    .filter((hit) => !open.has(hit.url) && matches(query, hit.title, hit.url))
    .map((hit) => ({
      id: `history:${hit.url}`,
      group: "History" as const,
      label: hit.title || hit.url,
      detail: hostOf(hit.url),
      icon: "clock" as const,
      action: { type: "go", text: hit.url, newTab } as Action,
    }));
}

function hostOf(url: string): string {
  try {
    return new URL(url).host || url;
  } catch {
    return url;
  }
}

export function commandItems(state: BrowserState, platform: Platform, now = Date.now()): CommandItem[] {
  const command = state.command;
  const query = command?.query.trim() ?? "";
  if (command?.mode === "move") return moveItems(state, query).slice(0, MOST);
  if (command?.mode === "cleaned") return cleanedItems(state, query, now).slice(0, MOST);
  if (command?.mode === "split") return splitItems(currentSpace(state), activeTab(state), state.engine, query).slice(0, MOST);
  const items: CommandItem[] = [];

  const shortcut = searchShortcut(query);
  if (shortcut) {
    const { engine, words } = shortcut;
    const url = words ? engine.url + encodeURIComponent(words) : new URL(engine.url).origin;
    return [{
      id: "go",
      group: "Go",
      label: words ? `Search ${engine.name} for “${words}”` : `Open ${engine.name}`,
      detail: command?.newTab || activeTab(state) === null ? "New tab" : "This tab",
      icon: "search",
      action: { type: "go", text: url, newTab: command?.newTab ?? false },
    }];
  }
  const url = toUrl(query, state.prefs.search ?? undefined);
  if (url !== null) {
    const search = isSearch(query);
    items.push({
      id: "go",
      group: "Go",
      label: search ? `Search for “${query}”` : `Open ${url}`,
      detail: command?.newTab || activeTab(state) === null ? "New tab" : "This tab",
      icon: search ? "search" : "globe",
      action: { type: "go", text: query, newTab: command?.newTab ?? false },
    });
  }

  const here = currentSpace(state);
  for (const space of state.spaces) {
    for (const tab of space.tabs) {
      if (query === "" && space.id !== here.id) continue;
      if (query !== "" && !matches(query, tabLabel(tab), tab.title, tab.url)) continue;
      items.push({
        id: `tab:${tab.id}`,
        group: "Tabs",
        label: tabLabel(tab),
        // Tabs in every Space, each tagged with its Space.
        detail: space.id === here.id ? "Switch to tab" : space.name,
        tab,
        ...(space.id === here.id ? {} : { space }),
        action: { type: "activate", tab: tab.id },
      });
    }
  }
  if (query !== "") items.push(...cleanedItems(state, query, now).slice(0, 3));
  // Then history, after the open tabs: pages not open now that match (Chrome's answer, `historyHits`).
  if (query !== "") items.push(...historyItems(state, query).slice(0, 4));

  const tab = activeTab(state);
  const actions: CommandItem[] = [
    {
      id: "new",
      group: "Actions",
      label: "New tab",
      detail: shortcutLabel(platform, "T"),
      icon: "plus",
      action: { type: "newTab" },
    },
    ...(tab
      ? [
          {
            id: "close",
            group: "Actions" as const,
            label: `Close “${tab.title}”`,
            detail: shortcutLabel(platform, "W"),
            icon: "close" as const,
            action: { type: "close", tab: tab.id } as Action,
          },
        ]
      : []),
    ...(tab || state.selected.length > 0
      ? [
          {
            id: "move",
            group: "Actions" as const,
            label: state.selected.length > 1 ? `Move ${state.selected.length} tabs to…` : "Move this tab to…",
            detail: ctrlShiftLabel(platform, "M"),
            icon: "move" as const,
            action: { type: "openCommand", newTab: false, mode: "move" } as Action,
          },
        ]
      : []),
    ...soundItems(state, tab),
    ...pageItems(state, tab, platform),
    ...paneItems(here, tab, process.env.TOASTI_TRACE === "1", state.engine, platform),
    ...focusPaneItems(here, tab, platform),
    ...bookmarkItems(state, tab),
    ...readingListItems(state.readingList, tab),
    ...printDebugItems(process.env, state.engine),
    ...rowOrder(state)
      .filter((space) => space.id !== here.id)
      .map((space) => {
        const number = state.spaces.filter((s) => !s.agent).indexOf(space);
        return {
          id: `space:${space.id}`,
          group: "Actions" as const,
          label: `Go to Space “${space.name}”`,
          ...(number >= 0 && number < 9 ? { detail: spaceKeyLabel(platform, number + 1) } : {}),
          space,
          action: { type: "switchSpace", space: space.id } as Action,
        };
      }),
    {
      id: "newSpace",
      group: "Actions",
      label: "New Space…",
      detail: ctrlShiftLabel(platform, "N"),
      icon: "plus",
      action: { type: "newSpace", tabs: state.selected },
    },
    {
      id: "editSpace",
      group: "Actions",
      label: `Edit Space “${here.name}”…`,
      icon: "edit",
      action: { type: "editSpace", space: here.id },
    },
    ...(state.cleaned.length > 0
      ? [
          {
            id: "cleaned",
            group: "Actions" as const,
            label: "Cleaned up tabs",
            detail: String(state.cleaned.length),
            icon: "sweep" as const,
            action: { type: "openCommand", newTab: false, mode: "cleaned" } as Action,
          },
        ]
      : []),
    {
      id: "library",
      group: "Actions",
      label: "Bookmarks",
      detail: shiftShortcutLabel(platform, "O"),
      icon: "bookmark",
      action: { type: "openPage", page: "library" },
    },
    {
      id: "extensions",
      group: "Actions",
      label: "Extensions",
      icon: "puzzle-piece",
      action: { type: "openPage", page: "extensions" },
    },
    {
      id: "history",
      group: "Actions",
      label: "History",
      detail: shortcutLabel(platform, "Y"),
      icon: "clock",
      action: { type: "openPage", page: "history" },
    },
    {
      id: "downloads",
      group: "Actions",
      label: "Downloads",
      detail: shortcutLabel(platform, "J"),
      icon: "download",
      action: { type: "openPage", page: "downloads" },
    },
    {
      id: "settings",
      group: "Actions",
      label: "Settings",
      detail: shortcutLabel(platform, ","),
      icon: "palette",
      action: { type: "openPage", page: "settings" },
    },
    {
      id: "about",
      group: "Actions",
      label: "About Toasti",
      icon: "info",
      action: { type: "openPage", page: "about" },
    },
    {
      id: "sidebar",
      group: "Actions",
      label: state.sidebar === "pinned" ? "Hide sidebar" : "Show sidebar",
      detail: shortcutLabel(platform, "S"),
      icon: "sidebar",
      action: { type: "toggleSidebar" },
    },
    {
      id: "zen",
      group: "Actions",
      label: state.zen ? "Leave Zen mode" : "Zen mode",
      detail: "Only the page",
      icon: "eye",
      action: { type: "zen", on: !state.zen } as Action,
    },
    {
      id: "sidebarSide",
      group: "Actions",
      label: state.prefs.sidebarSide === "right" ? "Move sidebar to the left" : "Move sidebar to the right",
      detail: "Sidebar",
      icon: "sidebar",
      action: { type: "setPrefs", prefs: { sidebarSide: state.prefs.sidebarSide === "right" ? "left" : "right" } },
    },
    ...(state.prefs.sidebarWidth === null
      ? []
      : [
          {
            id: "sidebarWidth",
            group: "Actions" as const,
            label: "Reset sidebar width",
            detail: `Now ${state.prefs.sidebarWidth} px`,
            icon: "sidebar" as const,
            action: { type: "setPrefs", prefs: { sidebarWidth: null } } as Action,
          },
        ]),
    {
      id: "import",
      group: "Actions",
      label: "Import from another browser",
      detail: "Arc, Chrome, Firefox, Zen",
      icon: "download",
      action: { type: "openImport" },
    },
    ...(state.lastImport
      ? [
          {
            id: "undoImport",
            group: "Actions" as const,
            label: `Undo import from ${state.lastImport.from}`,
            icon: "close" as const,
            action: { type: "undoImport" } as Action,
          },
        ]
      : []),
    {
      id: "customize",
      group: "Actions",
      label: "Sidebar colour",
      detail: `Colour and glass for ${here.name}`,
      icon: "palette",
      action: { type: "customize", open: true, scope: "space" },
    },
    ...THEMES.map(({ theme, label, icon }) => ({
      id: `theme:${theme}`,
      group: "Actions" as const,
      label,
      detail: state.theme === theme ? "Current" : undefined,
      icon,
      action: { type: "setTheme", theme } as Action,
    })),
    ...(here.agent ? [] : ["auto", ...SIDEBAR_THEMES.map((theme) => theme.id)]).map((id) => ({
      id: `sidebarTheme:${id}`,
      group: "Actions" as const,
      label: `Sidebar theme: ${tintName(id)}`,
      detail: (here.glass ?? state.glass).tint === id ? "Current" : `For ${here.name}`,
      icon: "palette" as const,
      action: { type: "wearTheme", theme: id, space: here.id } as Action,
    })),
  ];
  items.push(...actions.filter((item) => query === "" || matches(query, item.label)));

  return items.slice(0, MOST);
}
