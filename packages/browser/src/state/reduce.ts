/** How the shell's state changes. Pure, so tests drive it without a window. */
import { clampOpacity, DEFAULT_GLASS } from "../glass.ts";
import { titleFor, toUrl } from "./address.ts";
import { applyEngineTabs } from "./engine-tabs.ts";
import type { Action, BrowserState, Space, Tab } from "./types.ts";

const FAVICON_COLORS = ["#3F8F5A", "#0087C7", "#C66F22", "#3D7AB0", "#6F8A2A", "#D0596F", "#2B8597"];

export function currentSpace(state: BrowserState): Space {
  return state.spaces.find((space) => space.id === state.space) ?? (state.spaces[0] as Space);
}

export function activeTab(state: BrowserState): Tab | null {
  const space = currentSpace(state);
  return space.tabs.find((tab) => tab.id === space.active) ?? null;
}

function updateSpace(state: BrowserState, id: string, change: (space: Space) => Space): BrowserState {
  return { ...state, spaces: state.spaces.map((space) => (space.id === id ? change(space) : space)) };
}

function newTab(state: BrowserState, url: string, title = titleFor(url)): [BrowserState, Tab] {
  const letter = (title.match(/[\p{L}\p{N}]/u)?.[0] ?? "·").toUpperCase();
  const tab: Tab = {
    id: `t${state.nextId}`,
    title,
    url,
    color: FAVICON_COLORS[state.nextId % FAVICON_COLORS.length] as string,
    letter,
  };
  return [{ ...state, nextId: state.nextId + 1 }, tab];
}

function openInNewTab(state: BrowserState, url: string, title?: string): BrowserState {
  const [next, tab] = newTab(state, url, title);
  return updateSpace(next, next.space, (space) => ({ ...space, tabs: [...space.tabs, tab], active: tab.id }));
}

/** Overlays close once they've done their job. */
const settled = (state: BrowserState): BrowserState => ({ ...state, command: null });

/**
 * A floating sidebar goes back once nothing holds it out: the pointer is
 * off it and nothing opened from it is up (the command bar, the glass
 * panel). Typing in those is not the pointer leaving, so it stays while one
 * types (mirin's hover hears only the pointer).
 */
export function settlePeek(state: BrowserState): BrowserState {
  if (state.sidebar !== "peek" || state.sidebarHovered || state.command !== null || state.customize) return state;
  return { ...state, sidebar: "hidden" };
}

export function reduce(state: BrowserState, action: Action): BrowserState {
  return settlePeek(step(state, action));
}

function step(state: BrowserState, action: Action): BrowserState {
  switch (action.type) {
    case "activate": {
      const owner = state.spaces.find((space) => space.tabs.some((tab) => tab.id === action.tab));
      if (!owner) return state;
      return settled(updateSpace({ ...state, space: owner.id }, owner.id, (space) => ({ ...space, active: action.tab })));
    }
    case "close": {
      // Chrome closes it and reports the tabs left.
      if (state.engine) return settled(state);
      const owner = state.spaces.find((space) => space.tabs.some((tab) => tab.id === action.tab));
      if (!owner) return state;
      return settled(
        updateSpace(state, owner.id, (space) => {
          const index = space.tabs.findIndex((tab) => tab.id === action.tab);
          const tabs = space.tabs.filter((tab) => tab.id !== action.tab);
          if (space.active !== action.tab) return { ...space, tabs };
          // The tab after it takes its place, or the one before at the end.
          const next = tabs[Math.min(index, tabs.length - 1)];
          return { ...space, tabs, active: next?.id ?? null };
        }),
      );
    }
    case "cycle": {
      const space = currentSpace(state);
      if (space.tabs.length === 0) return state;
      const index = space.tabs.findIndex((tab) => tab.id === space.active);
      const next = space.tabs[(index + action.by + space.tabs.length) % space.tabs.length] as Tab;
      return updateSpace(state, space.id, (s) => ({ ...s, active: next.id }));
    }
    case "go": {
      const url = toUrl(action.text);
      if (url === null || state.engine) return settled(state);
      const tab = activeTab(state);
      if (action.newTab || tab === null) return settled(openInNewTab(state, url));
      return settled(
        updateSpace(state, state.space, (space) => ({
          ...space,
          tabs: space.tabs.map((t) => (t.id === tab.id ? { ...t, url, title: titleFor(url) } : t)),
        })),
      );
    }
    case "openPin": {
      const pin = state.pins.find((p) => p.id === action.pin);
      if (!pin) return state;
      if (state.engine) return settled(state);
      const open = currentSpace(state).tabs.find((tab) => tab.url === pin.url);
      if (open) return reduce(state, { type: "activate", tab: open.id });
      const [next, tab] = newTab(state, pin.url, pin.title);
      const pinned = { ...tab, color: pin.color, letter: pin.letter };
      return settled(
        updateSpace(next, next.space, (space) => ({ ...space, tabs: [...space.tabs, pinned], active: pinned.id })),
      );
    }
    case "switchSpace":
      return state.spaces.some((space) => space.id === action.space) ? settled({ ...state, space: action.space }) : state;
    case "openCommand": {
      // On the address, the query starts as the tab's whole address (the field selects it all).
      const tab = action.address && !action.newTab ? activeTab(state) : null;
      return {
        ...state,
        customize: false,
        command: { query: tab?.url ?? "", selected: 0, newTab: action.newTab, address: tab !== null },
      };
    }
    case "closeCommand":
      return { ...state, command: null };
    case "query":
      return state.command ? { ...state, command: { ...state.command, query: action.text, selected: 0 } } : state;
    case "select": {
      if (!state.command || action.count === 0) return state;
      const selected = (state.command.selected + action.by + action.count) % action.count;
      return { ...state, command: { ...state.command, selected } };
    }
    case "back":
    case "forward":
    case "reload":
    case "stop":
      return state;
    case "engineTabs":
      return applyEngineTabs(state, action.tabs, action.homes);
    case "toggleSidebar":
      return { ...state, sidebar: state.sidebar === "pinned" ? "hidden" : "pinned", sidebarHovered: false };
    case "peekSidebar":
      // Only a hidden sidebar floats out; leaving it puts it back unless something holds it (`settlePeek`).
      if (action.open) {
        return state.sidebar === "pinned" ? state : { ...state, sidebar: "peek", sidebarHovered: true };
      }
      return state.sidebar === "peek" ? { ...state, sidebarHovered: false } : state;
    case "setTheme":
      return settled({ ...state, theme: action.theme });
    case "setGlass": {
      const change = action.glass;
      const glass = { ...state.glass, ...change };
      // A new tint starts at its own opacity, unless one comes with it.
      if (change.tint !== undefined && change.tint !== state.glass.tint && change.opacity === undefined) glass.opacity = null;
      if (glass.opacity !== null) glass.opacity = clampOpacity(glass.opacity);
      return { ...state, glass };
    }
    case "resetGlass":
      return { ...state, glass: DEFAULT_GLASS };
    case "customize":
      return action.open ? { ...settled(state), customize: true } : { ...state, customize: false };
  }
}
