/**
 * What Chrome is asked to do for a shell action, read against the state
 * before it. The reducer moves the shell's own state (Spaces, overlays, the
 * shown tab); Chrome changes the tabs and reports them back.
 */
import { goUrl, isSearch } from "../state/address.ts";
import { engineId } from "../state/engine-tabs.ts";
import { ENGINE_NEW_TAB, internalPage } from "../state/internal.ts";
import { activeTab, blankTab, currentSpace, mutedByAll, nextInSpace, reduce } from "../state/reduce.ts";
import { importOpens, importTabs } from "../state/import.ts";
import { keyedTab } from "../state/panes.ts";
import { awayFromHome, favoriteTarget, homeOf } from "../state/favorites.ts";
import { idleTabs, ownerOf } from "../state/spaces.ts";
import type { Action, BrowserState, Space } from "../state/types.ts";
import type { EngineCommand } from "./protocol.ts";
import { libraryCommands } from "./library-commands.ts";
import { browserName } from "../import/types.ts";
import type { Imported } from "../import/types.ts";
import { bookmarkItems } from "../state/bookmarks.ts";
import type { ImportPicks } from "../state/import.ts";

/** An import's bookmarks, in a folder "Imported from …" in other bookmarks, and its history. */
export function importLibrary(data: Imported, picks: ImportPicks, request?: number): EngineCommand[] {
  const commands: EngineCommand[] = [];
  const asked = request === undefined ? {} : { request };
  if (picks.bookmarks !== false && data.bookmarks.length > 0) {
    commands.push({ type: "bookmarkImport", title: `Imported from ${browserName(data.browser)}`, items: bookmarkItems(data.bookmarks), ...asked });
  }
  if (picks.history !== false && (data.historyPages?.length ?? 0) > 0) {
    commands.push({ type: "historyImport", from: data.browser, entries: data.historyPages ?? [], ...asked });
  }
  return commands;
}

export function engineCommands(state: BrowserState, action: Action): EngineCommand[] {
  const shown = activeTab(state);
  const shownId = shown ? engineId(shown.id) : null;
  const finding = state.find ? engineId(state.find.tab) : null;
  const find = findCommands(state, action, finding);
  if (find !== null) return find;
  const library = libraryCommands(state, action);
  if (library !== null) return library;
  // Showing another tab closes the find bar (`settleFind`): Chrome stops finding in the old one.
  const stop: EngineCommand[] = finding !== null ? [{ type: "stopFind", tab: finding }] : [];
  const leaving = (commands: EngineCommand[]): EngineCommand[] =>
    commands.some((c) => c.type === "activate" && c.tab !== finding) ? [...stop, ...commands] : commands;
  // The address and its buttons follow the page with the keys, a split's pane too (`keyedTab`).
  const keyed = keyedTab(state);
  return leaving(tabCommands(state, action, shownId, keyed ? engineId(keyed.id) : shownId));
}

function findCommands(state: BrowserState, action: Action, finding: number | null): EngineCommand[] | null {
  const find = state.find;
  switch (action.type) {
    case "findQuery":
      if (!find || finding === null) return [];
      return action.text === "" ? [{ type: "stopFind", tab: finding }] : [{ type: "find", tab: finding, text: action.text }];
    case "findStep":
      if (!find || finding === null || find.query === "") return [];
      return [{ type: "find", tab: finding, text: find.query, forward: action.by === 1 }];
    case "closeFind":
      return finding === null ? [] : [{ type: "stopFind", tab: finding }];
    case "openFind":
    case "findResult":
      return [];
    default:
      return null;
  }
}

function tabCommands(state: BrowserState, action: Action, shownId: number | null, keyedId: number | null): EngineCommand[] {
  // Chrome's new tab page, shown as Toasti's (`isEngineNewTab`): going somewhere from it loads there.
  const blank = blankTab(state);
  const engineBlank = blank ? engineId(blank.id) : null;
  const on = (type: "activate" | "close", id: string | null | undefined): EngineCommand[] => {
    const tab = id ? engineId(id) : null;
    return tab === null ? [] : [{ type, tab }];
  };
  switch (action.type) {
    case "activate":
      // A pane of the split shown takes the keys instead (`focusPane`): Chrome isn't asked.
      if (currentSpace(state).tabs.some((tab) => tab.id === action.tab && tab.pane?.role === "pane")) return [];
      return on("activate", action.tab);
    case "close": {
      // Closing the shown tab, Chrome would show the one beside it in its own strip, maybe another
      // Space's or an agent's: the shell's next in this Space is shown first.
      const space = currentSpace(state);
      const closing = engineId(action.tab);
      const shownHere = closing !== null && closing === shownId && space.active === action.tab;
      // Chrome keeps its last tab (closing it would close Chrome) and would blank it as a plain
      // `about:blank`: it becomes Chrome's new tab page instead, which the shell shows as Toasti's.
      if (closing !== null && !otherChromeTab(state, action.tab)) {
        return [{ type: "go", url: ENGINE_NEW_TAB, tab: closing }];
      }
      return [...on("activate", shownHere ? nextChromeTab(space, action.tab) : null), ...on("close", action.tab)];
    }
    case "go":
    case "pickEngine": {
      const go = action.type === "go" ? action : state.askEngine && { ...state.askEngine, text: state.askEngine.query };
      if (!go) return [];
      // No engine yet: the search waits for one to be picked (`pickEngine`).
      const engine = action.type === "pickEngine" ? action.engine : state.prefs.search;
      if (engine === null && isSearch(go.text, go.search)) return [];
      const url = goUrl(go.text, engine ?? undefined, go.search);
      // Toasti's own pages are the shell's: Chrome never hears of them.
      if (url === null || internalPage(url) !== null) return [];
      // From Chrome's own new tab page (shown as Toasti's), the page loads in that tab.
      if (engineBlank !== null) return [{ type: "go", url, tab: engineBlank }];
      return go.newTab || keyedId === null ? [{ type: "go", url }] : [{ type: "go", url, tab: keyedId }];
    }
    case "openPin": {
      const pin = state.pins.find((p) => p.id === action.pin);
      if (!pin) return [];
      const open = favoriteTarget(currentSpace(state), pin);
      if (open) return on("activate", open.id);
      return engineBlank !== null ? [{ type: "go", url: pin.url, tab: engineBlank }] : [{ type: "go", url: pin.url }];
    }
    case "backToPinned": {
      const tab = ownerOf(state, action.tab)?.tabs.find((t) => t.id === action.tab);
      const id = engineId(action.tab);
      const home = tab && homeOf(tab, state.pins);
      if (!tab || home === undefined || id === null || !awayFromHome(tab, state.pins)) return [];
      return [...on("activate", tab.id), { type: "go", url: home, tab: id }];
    }
    case "switchSpace":
      return on("activate", state.spaces.find((space) => space.id === action.space)?.active);
    case "cycle": {
      const space = currentSpace(state);
      const index = space.tabs.findIndex((tab) => tab.id === space.active);
      if (space.tabs.length < 2 || index === -1) return [];
      return on("activate", space.tabs[(index + action.by + space.tabs.length) % space.tabs.length]?.id);
    }
    case "mute": {
      const tab = engineId(action.tab);
      return tab === null ? [] : [{ type: "mute", tab, muted: action.muted }];
    }
    case "zoom": {
      const tab = action.tab === undefined ? shownId : engineId(action.tab);
      if (tab === null) return [];
      return [{ type: "zoom", tab, how: action.how, ...(action.how === "set" ? { percent: action.percent ?? 100 } : {}) }];
    }
    case "sleepTabs":
      // Chrome won't discard the tab it shows.
      return action.tabs.flatMap((id) => {
        const tab = engineId(id);
        return tab === null || tab === shownId ? [] : [{ type: "sleep" as const, tab }];
      });
    case "duplicateTab":
    case "devtools":
    case "askSite":
    case "clearSite": {
      const tab = engineId(action.tab);
      const type = action.type === "duplicateTab" ? "duplicate" : action.type === "askSite" ? "site" : action.type === "devtools" ? "devtools" : "clearSite";
      return tab === null ? [] : [{ type, tab }];
    }
    // Split view and Glance: Chrome moves the tab between its windows (docs/bridge.md).
    case "splitWith":
    case "glanceToPane": {
      const tab = engineId(action.tab);
      return tab === null ? [] : [{ type: "pane", tab }];
    }
    case "keepGlance": {
      const tab = engineId(action.tab);
      return tab === null ? [] : [{ type: "unpane", tab, activate: true }];
    }
    case "unsplit":
      return action.tabs.flatMap((id) => {
        const tab = engineId(id);
        return tab === null ? [] : [{ type: "unpane" as const, tab }];
      });
    case "glance": {
      const tab = action.from === undefined ? null : engineId(action.from);
      return [{ type: "glance", url: action.url, ...(tab === null ? {} : { tab }) }];
    }
    case "setSitePermission": {
      const tab = engineId(action.tab);
      return tab === null ? [] : [{ type: "sitePermission", tab, kind: action.kind, setting: action.setting }];
    }
    case "muteAll":
      return state.spaces.flatMap((space) =>
        space.tabs
          .filter((tab) => mutedByAll(tab, action.muted))
          .flatMap((tab) => {
            const id = engineId(tab.id);
            return id === null ? [] : [{ type: "mute" as const, tab: id, muted: action.muted }];
          }),
      );
    case "back":
    case "forward":
    case "reload":
    case "stop":
      return keyedId === null ? [] : [{ type: action.type, tab: keyedId }];
    case "sweep":
      // Cleaned up tabs close in Chrome; the Cleaned up list keeps their addresses.
      return idleTabs(state, action.now).flatMap(({ tab }) => on("close", tab.id));
    case "restoreCleaned": {
      const gone = state.cleaned.find((tab) => tab.id === action.id);
      if (!gone) return [];
      // Its Space first, so the tab Chrome opens joins it.
      return [...showAfter(state, action), { type: "go", url: gone.url }];
    }
    case "openInSpace":
      return state.spaces.some((space) => space.id === action.space) ? [{ type: "go", url: action.url, background: true }] : [];
    case "importApply":
      // Behind the shown tab and asleep: Chrome reports each, and the shell places it (`importHomes`).
      // Bookmarks and history go into Chrome's own, as its importer writes them.
      return [
        ...importOpens(state, reduce(state, action)).map((url) => ({ type: "go" as const, url, background: true, asleep: true })),
        ...importLibrary(action.data, action.picks, action.request),
      ];
    case "undoImport":
      return [...importTabs(state).flatMap((tab) => on("close", tab)), ...showAfter(state, action)];
    case "deleteSpace": {
      const space = state.spaces.find((s) => s.id === action.space);
      if (!space) return [];
      return [...space.tabs.flatMap((tab) => on("close", tab.id)), ...showAfter(state, action)];
    }
    case "activateAt":
    case "switchSpaceAt":
    case "cycleSpace":
    case "moveTabs":
    case "dropTab":
    case "saveSpace":
      return showAfter(state, action);
    default:
      return [];
  }
}

/** Whether Chrome has a tab besides `id`, in any Space. */
function otherChromeTab(state: BrowserState, id: string): boolean {
  return state.spaces.some((space) => space.tabs.some((tab) => tab.id !== id && engineId(tab.id) !== null));
}

/**
 * The Chrome tab to show when `id` closes: the Space's next (`nextInSpace`), or, when that is one
 * of the shell's own pages, the nearest of Chrome's in the Space, so Chrome never picks another Space's.
 */
function nextChromeTab(space: Space, id: string): string | null {
  const next = nextInSpace(space, id);
  if (next === null || engineId(next) !== null) return next;
  const index = space.tabs.findIndex((tab) => tab.id === id);
  const chrome = space.tabs.filter((tab) => tab.id !== id && engineId(tab.id) !== null);
  const after = chrome.find((tab) => space.tabs.indexOf(tab) > index);
  return (after ?? chrome.at(-1))?.id ?? null;
}

/** When the action changes the tab the page area shows, Chrome activates the new one. */
function showAfter(state: BrowserState, action: Action): EngineCommand[] {
  const before = activeTab(state)?.id ?? null;
  const after = activeTab(reduce(state, action))?.id ?? null;
  if (after === null || after === before) return [];
  const tab = engineId(after);
  return tab === null ? [] : [{ type: "activate", tab }];
}
