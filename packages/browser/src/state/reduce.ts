/** How the shell's state changes. Pure, so tests drive it without a window. */
import { dropEmptyAgentSpaces, placeAgentTab } from "./agent-spaces.ts";
import { clampOpacity, DEFAULT_GLASS } from "../glass.ts";
import { titleFor, toUrl } from "./address.ts";
import { applyEngineTabs } from "./engine-tabs.ts";
import { isFindAction, reduceFind, settleFind } from "./find.ts";
import {
  deleteFolder,
  deleteSpace,
  draftFor,
  dropTab,
  leaveFolder,
  moveTabs,
  newFolder,
  normalize,
  ownerOf,
  pinTab,
  reorderTab,
  rowOrder,
  saveDraft,
  selectTab,
  sweep,
  toggleFolder,
} from "./spaces.ts";
import type { BrowserState, FindAction, Space, Stamped, Tab } from "./types.ts";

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
  const tab: Tab = { id: `t${state.nextId}`, title, url };
  return [{ ...state, nextId: state.nextId + 1 }, tab];
}

function openInNewTab(state: BrowserState, url: string, title?: string): BrowserState {
  const [next, tab] = newTab(state, url, title);
  return updateSpace(next, next.space, (space) => ({ ...space, tabs: [...space.tabs, tab], active: tab.id }));
}

/** Overlays close once they've done their job. */
const settled = (state: BrowserState): BrowserState => ({ ...state, command: null, overlay: null });

/**
 * A floating sidebar goes back once nothing holds it out: the pointer is
 * off it and nothing opened from it is up (the command bar, the glass
 * panel). Typing in those is not the pointer leaving, so it stays while one
 * types (mirin's hover hears only the pointer).
 */
export function settlePeek(state: BrowserState): BrowserState {
  if (state.sidebar !== "peek" || state.sidebarHovered || state.command !== null || state.customize) return state;
  if (state.overlay !== null || state.drag !== null) return state;
  return { ...state, sidebar: "hidden" };
}

export function reduce(state: BrowserState, action: Stamped): BrowserState {
  if (isFindAction(action)) return reduceFind(state, action, activeTab(state)?.id ?? null);
  const stepped = step(state, action as Exclude<Stamped, FindAction>);
  const next = settlePeek(settleFind(stepped, activeTab(stepped)?.id ?? null));
  return action.at === undefined ? next : stamp(next, action.at);
}

/** The shown tab was seen now: idle time counts from here (`spaces.ts`, `sweep`). */
function stamp(state: BrowserState, at: number): BrowserState {
  const shown = activeTab(state);
  if (!shown || shown.lastActive === at) return state;
  return updateSpace(state, state.space, (space) => ({
    ...space,
    tabs: space.tabs.map((tab) => (tab.id === shown.id ? { ...tab, lastActive: at } : tab)),
  }));
}

function switchTo(state: BrowserState, space: string | undefined): BrowserState {
  return space !== undefined && state.spaces.some((s) => s.id === space)
    ? settled({ ...state, space, selected: [] })
    : state;
}

function step(state: BrowserState, action: Exclude<Stamped, FindAction>): BrowserState {
  switch (action.type) {
    case "activate": {
      const owner = ownerOf(state, action.tab);
      if (!owner) return state;
      const shown = updateSpace({ ...state, space: owner.id, selected: [] }, owner.id, (space) => ({ ...space, active: action.tab }));
      return settled(shown);
    }
    case "activateAt": {
      const tabs = currentSpace(state).tabs;
      const tab = action.index >= 8 ? tabs.at(-1) : tabs[action.index];
      return tab ? step(state, { type: "activate", tab: tab.id }) : state;
    }
    case "switchSpaceAt":
      return switchTo(state, state.spaces.filter((space) => !space.agent)[action.index]?.id);
    case "cycleSpace": {
      const row = rowOrder(state);
      const index = row.findIndex((space) => space.id === state.space);
      return switchTo(state, row[(index + action.by + row.length) % row.length]?.id);
    }
    case "openSpaces":
      return { ...state, command: null, customize: false, overlay: { kind: "spaces" } };
    case "openTabMenu":
      return { ...state, command: null, customize: false, overlay: { kind: "tabMenu", tab: action.tab, x: action.x, y: action.y, moving: false } };
    case "openPinMenu":
      return { ...state, command: null, customize: false, overlay: { kind: "pinMenu", pin: action.pin, x: action.x, y: action.y } };
    case "tabMenuMove":
      return state.overlay?.kind === "tabMenu" ? { ...state, overlay: { ...state.overlay, moving: true } } : state;
    case "closeOverlay":
      return { ...state, overlay: null };
    case "openPanel":
      return { ...state, command: null, customize: false, overlay: { kind: action.panel } };
    case "historyHits":
      return state.command && state.command.query.trim() === action.query
        ? { ...state, command: { ...state.command, history: action.hits } }
        : state;
    case "newSpace":
      return { ...state, command: null, customize: false, overlay: { kind: "sheet", draft: draftFor(state, null, action.tabs ?? []) } };
    case "editSpace":
      return state.spaces.some((space) => space.id === action.space)
        ? { ...state, command: null, customize: false, overlay: { kind: "sheet", draft: draftFor(state, action.space) } }
        : state;
    case "draft":
      return state.overlay?.kind === "sheet"
        ? { ...state, overlay: { kind: "sheet", draft: { ...state.overlay.draft, ...action.change } } }
        : state;
    case "saveSpace":
      return state.overlay?.kind === "sheet" ? saveDraft(state, state.overlay.draft) : state;
    case "askDeleteSpace":
      return { ...state, overlay: { kind: "confirmDelete", space: action.space } };
    case "deleteSpace":
      return deleteSpace(state, action.space, action.at ?? Date.now());
    case "moveTabs":
      return settled(moveTabs(state, action.tabs, action.space));
    case "reorderTab":
      return reorderTab(state, action.tab, action.index);
    case "pinTab":
      return settled(pinTab(state, action.tab, action.pinned));
    case "newFolder":
      return settled(newFolder(state, action.tabs));
    case "toggleFolder":
      return toggleFolder(state, action.folder);
    case "leaveFolder":
      return settled(leaveFolder(state, action.tab));
    case "deleteFolder":
      return settled(deleteFolder(state, action.folder));
    case "selectTab":
      return selectTab(state, action.tab, action.how);
    case "dragTab":
      return { ...state, drag: action.drag };
    case "dropTab":
      return dropTab(state, state.drag);
    case "sweep":
      return sweep(state, action.now);
    case "restoreCleaned": {
      const gone = state.cleaned.find((tab) => tab.id === action.id);
      if (!gone) return state;
      const home = state.spaces.some((space) => space.id === gone.space) ? gone.space : state.space;
      const rest = { ...state, cleaned: state.cleaned.filter((tab) => tab.id !== action.id), space: home };
      // Chrome opens it and reports it into the current Space.
      if (state.engine) return settled(rest);
      const [next, tab] = newTab(rest, gone.url, gone.title);
      const reopened = gone.favicon ? { ...tab, favicon: gone.favicon } : tab;
      return settled(updateSpace(next, home, (space) => normalize({ ...space, tabs: [...space.tabs, reopened], active: reopened.id })));
    }
    case "favorite": {
      const tab = ownerOf(state, action.tab)?.tabs.find((t) => t.id === action.tab);
      if (!tab || state.pins.some((pin) => pin.url === tab.url)) return settled(state);
      const pin = { id: `p${state.nextId}`, title: tab.title, url: tab.url, ...(tab.favicon ? { favicon: tab.favicon } : {}) };
      return settled({ ...state, pins: [...state.pins, pin], nextId: state.nextId + 1 });
    }
    case "unfavorite":
      return settled({ ...state, pins: state.pins.filter((pin) => pin.id !== action.pin) });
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
      const pinned = pin.favicon ? { ...tab, favicon: pin.favicon } : tab;
      return settled(
        updateSpace(next, next.space, (space) => ({ ...space, tabs: [...space.tabs, pinned], active: pinned.id })),
      );
    }
    case "switchSpace":
      return switchTo(state, action.space);
    case "openCommand": {
      // On the address, the query starts as the tab's whole address (the field selects it all).
      const tab = action.address && !action.newTab ? activeTab(state) : null;
      return {
        ...state,
        customize: false,
        overlay: null,
        command: { query: tab?.url ?? "", selected: 0, newTab: action.newTab, address: tab !== null, mode: action.mode ?? "go" },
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
      return dropEmptyAgentSpaces(applyEngineTabs(state, action.tabs, action.homes, action.at));
    case "agentTab":
      return placeAgentTab(state, action.tab, action.agent);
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
