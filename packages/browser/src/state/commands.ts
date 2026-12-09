/**
 * What the command bar offers for a query: where the text goes, the tabs
 * that match, and the browser's actions. The plan ranks Dashi's own results
 * (settings, agents, actions) here too; those come when the shell finds Dashi
 * at run time.
 */
import { type Platform, shortcutLabel } from "../platform.ts";
import { isSearch, toUrl } from "./address.ts";
import { activeTab, currentSpace } from "./reduce.ts";
import type { Action, BrowserState, Tab, ThemeSetting } from "./types.ts";

export type CommandGroup = "Go" | "Tabs" | "Actions";

export interface CommandItem {
  id: string;
  group: CommandGroup;
  label: string;
  /** Muted, on the right: where a tab lives, or the shortcut. */
  detail?: string;
  tab?: Tab;
  icon?: "search" | "globe" | "plus" | "close" | "split" | "sidebar" | "sun" | "moon" | "monitor" | "palette";
  action: Action;
}

const MOST = 8;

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

export function commandItems(state: BrowserState, platform: Platform): CommandItem[] {
  const command = state.command;
  const query = command?.query.trim() ?? "";
  const items: CommandItem[] = [];

  const url = toUrl(query);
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
      if (query !== "" && !matches(query, tab.title, tab.url)) continue;
      items.push({
        id: `tab:${tab.id}`,
        group: "Tabs",
        label: tab.title,
        detail: space.id === here.id ? "Switch to tab" : `In ${space.name}`,
        tab,
        action: { type: "activate", tab: tab.id },
      });
    }
  }

  const tab = activeTab(state);
  const actions: CommandItem[] = [
    {
      id: "new",
      group: "Actions",
      label: "New tab",
      detail: shortcutLabel(platform, "T"),
      icon: "plus",
      action: { type: "openCommand", newTab: true },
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
    ...state.spaces
      .filter((space) => space.id !== here.id)
      .map((space) => ({
        id: `space:${space.id}`,
        group: "Actions" as const,
        label: `Go to Space “${space.name}”`,
        action: { type: "switchSpace", space: space.id } as Action,
      })),
    {
      id: "sidebar",
      group: "Actions",
      label: state.sidebar === "pinned" ? "Hide sidebar" : "Show sidebar",
      detail: shortcutLabel(platform, "S"),
      icon: "sidebar",
      action: { type: "toggleSidebar" },
    },
    {
      id: "customize",
      group: "Actions",
      label: "Customize sidebar",
      detail: "Glass",
      icon: "palette",
      action: { type: "customize", open: true },
    },
    ...THEMES.map(({ theme, label, icon }) => ({
      id: `theme:${theme}`,
      group: "Actions" as const,
      label,
      detail: state.theme === theme ? "Current" : undefined,
      icon,
      action: { type: "setTheme", theme } as Action,
    })),
  ];
  items.push(...actions.filter((item) => query === "" || matches(query, item.label)));

  return items.slice(0, MOST);
}
