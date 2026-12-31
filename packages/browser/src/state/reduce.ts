/** How the shell's state changes. Pure, so tests drive it without a window. */
// conventions: >300 lines — one reducer; split when next touched
import { isLibraryAction, type LibraryAction, reduceLibrary } from "./library.ts";
import { dropEmptyAgentSpaces, placeAgentTab, takeOverAgentSpace } from "./agent-spaces.ts";
import { changeGlass, wearTheme } from "./space-appearance.ts";
import { goUrl, isSearch, titleFor } from "./address.ts";
import { applyEngineTabs, engineId } from "./engine-tabs.ts";
import { isFindAction, reduceFind, settleFind } from "./find.ts";
import { importHomes, importInto, sameUrl, undoImport } from "./import.ts";
import { importKept } from "./import-result.ts";
import { type InternalPage, internalId, internalPage, internalTitle, internalUrl } from "./internal.ts";
import { isStubPaneAction, keyedTab, paneToFocus, refitSplits, splitOf, stubFocus, stubPanes, toLayoutPage } from "./panes.ts";
import { resizeSplit, swapPages, wholePage } from "./split.ts";
import {
  deleteFolder,
  deleteSpace,
  draftFor,
  dropTab,
  leaveFolder,
  moveTabs,
  moveToFolder,
  newFolder,
  normalize,
  ownerOf,
  pinTab,
  renameFolder,
  renameTab,
  tabLabel,
  keepClosed,
  rememberClosed,
  reorderTab,
  rowOrder,
  saveDraft,
  selectTab,
  sweep,
  toggleFolder,
} from "./spaces.ts";
import { awayFromHome, bindFavorite, favoriteOf, favoriteTab, favoriteTarget, homeOf, pinHere, unfavorite } from "./favorites.ts";
import type { Action, BrowserState, FindAction, Space, Stamped, Tab } from "./types.ts";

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

/** One of Toasti's own pages, opened as a new tab in the current Space. */
function openInternal(state: BrowserState, page: InternalPage): BrowserState {
  const tab: Tab = { id: internalId(state.nextId), title: internalTitle(page), url: internalUrl(page) };
  const next = { ...state, nextId: state.nextId + 1 };
  return updateSpace(next, next.space, (space) => normalize({ ...space, tabs: [...space.tabs, tab], active: tab.id }));
}

/** The shown tab when it is the new tab page: going somewhere from it replaces it. */
export function blankTab(state: BrowserState): Tab | null {
  const tab = activeTab(state);
  return tab && internalPage(tab.url) === "newtab" ? tab : null;
}

/** Every tab, in every Space, through `change`. */
function mapTabs(state: BrowserState, change: (tab: Tab) => Tab): BrowserState {
  return { ...state, spaces: state.spaces.map((space) => ({ ...space, tabs: space.tabs.map(change) })) };
}

/** Whether "Mute all tabs" (`muted`) mutes `tab`: it plays sound; "Unmute all tabs" unmutes the muted ones. */
export function mutedByAll(tab: Tab, muted: boolean): boolean {
  return engineId(tab.id) !== null && (muted ? tab.audible === true && !tab.muted : tab.muted === true);
}

/** A tab gone from the shell: the tab after it is shown, or the one before at the end. */
function dropTabFrom(state: BrowserState, id: string): BrowserState {
  const owner = state.spaces.find((space) => space.tabs.some((tab) => tab.id === id));
  if (!owner) return state;
  return updateSpace(state, owner.id, (space) => {
    const tabs = space.tabs.filter((tab) => tab.id !== id);
    if (space.active !== id) return { ...space, tabs };
    return { ...space, tabs, active: nextInSpace(space, id) };
  });
}

/** The tab a Space shows once `id`, the one it shows, closes: the one after it, or before at the end. */
export function nextInSpace(space: Space, id: string): string | null {
  const index = space.tabs.findIndex((tab) => tab.id === id);
  const tabs = space.tabs.filter((tab) => tab.id !== id);
  return tabs[Math.min(index, tabs.length - 1)]?.id ?? null;
}

/** Overlays close once they've done their job. */
const settled = (state: BrowserState): BrowserState => ({ ...state, command: null, overlay: null });

/**
 * A floating sidebar goes back once nothing holds it out: the pointer is
 * off it and nothing opened from it is up (the command bar, the glass
 * panel, an extension's popup). Typing in those is not the pointer leaving, so it stays while one
 * types (mirin's hover hears only the pointer).
 */
export function settlePeek(state: BrowserState): BrowserState {
  if (state.sidebar !== "peek" || state.sidebarHovered || state.command !== null || state.customize) return state;
  if (state.overlay !== null || state.drag !== null || state.extensionPopup !== null) return state;
  return { ...state, sidebar: "hidden" };
}

export function reduce(state: BrowserState, action: Stamped): BrowserState {
  if (isFindAction(action)) return reduceFind(state, action, activeTab(state)?.id ?? null);
  if (isLibraryAction(action)) return reduceLibrary(state, action);
  const stepped = step(state, action as Exclude<Stamped, FindAction | LibraryAction>);
  const switched = state.space !== stepped.space && stepped.customize ? { ...stepped, customize: false as const } : stepped;
  const next = settlePeek(settleFind(switched, activeTab(switched)?.id ?? null));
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

function step(state: BrowserState, action: Exclude<Stamped, FindAction | LibraryAction>): BrowserState {
  switch (action.type) {
    case "activate": {
      const owner = ownerOf(state, action.tab);
      if (!owner) return state;
      // A pane of the split shown takes the keys rather than the page area.
      if (owner.id === state.space && owner.tabs.some((tab) => tab.id === action.tab && tab.pane?.role === "pane")) {
        return step(state, { type: "focusPane", tab: action.tab });
      }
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
    case "debugPrint":
      // From the command bar, which closes; the shell runs it (`bridge/print.ts`).
      return { ...state, command: null };
    case "openSpaces":
      return { ...state, command: null, customize: false, overlay: { kind: "spaces" } };
    case "openTabMenu":
      return { ...state, command: null, customize: false, overlay: { kind: "tabMenu", tab: action.tab, x: action.x, y: action.y, moving: false } };
    case "openPinMenu": {
      const pin = state.pins.find((p) => p.id === action.pin);
      const tab = pin && favoriteTab(currentSpace(state), pin);
      if (tab) return step({ ...state, selected: [] }, { ...action, type: "openTabMenu", tab: tab.id });
      return { ...state, command: null, customize: false, overlay: { kind: "pinMenu", pin: action.pin, x: action.x, y: action.y } };
    }
    case "openMenu":
      return { ...state, command: null, customize: false, overlay: { kind: action.menu, x: action.x, y: action.y } };
    case "openFolderMenu":
      return { ...state, command: null, customize: false, overlay: { kind: "folderMenu", folder: action.folder, x: action.x, y: action.y } };
    case "startRename": {
      const text =
        action.what === "tab"
          ? (() => {
              const tab = ownerOf(state, action.id)?.tabs.find((t) => t.id === action.id);
              return tab?.pinned ? tabLabel(tab) : null;
            })()
          : (state.spaces.flatMap((space) => space.folders).find((folder) => folder.id === action.id)?.name ?? null);
      if (text === null) return state;
      return { ...state, command: null, customize: false, overlay: { kind: "rename", what: action.what, id: action.id, text, x: action.x, y: action.y } };
    }
    case "renameText":
      return state.overlay?.kind === "rename" ? { ...state, overlay: { ...state.overlay, text: action.text } } : state;
    case "saveRename": {
      const naming = state.overlay;
      if (naming?.kind !== "rename") return state;
      const closed = { ...state, overlay: null };
      return naming.what === "tab" ? renameTab(closed, naming.id, naming.text) : renameFolder(closed, naming.id, naming.text);
    }
    case "pinHere":
      return settled(pinHere(state, action.tab));
    case "backToPinned": {
      const tab = ownerOf(state, action.tab)?.tabs.find((t) => t.id === action.tab);
      const home = tab && homeOf(tab, state.pins);
      if (!tab || home === undefined || !awayFromHome(tab, state.pins)) return settled(state);
      const shown = reduce(settled(state), { type: "activate", tab: tab.id });
      // Chrome loads it and reports the tab back; the stub goes at once.
      if (state.engine && engineId(tab.id) !== null) return shown;
      return mapTabs(shown, (t) => (t.id === tab.id ? { ...t, url: home, title: titleFor(home) } : t));
    }
    case "tabMenuMove":
      return state.overlay?.kind === "tabMenu" ? { ...state, overlay: { ...state.overlay, moving: true, splitting: false, folders: false } } : state;
    case "tabMenuSplit":
      return state.overlay?.kind === "tabMenu" ? { ...state, overlay: { ...state.overlay, moving: false, splitting: true, folders: false } } : state;
    case "tabMenuFolder":
      return state.overlay?.kind === "tabMenu" ? { ...state, overlay: { ...state.overlay, moving: false, splitting: false, folders: true } } : state;
    case "tabMenuBack":
      return state.overlay?.kind === "tabMenu" ? { ...state, overlay: { ...state.overlay, moving: false, splitting: false, folders: false } } : state;
    case "closeOverlay":
      return { ...state, overlay: null };
    case "openImport":
      return { ...settled(state), overlay: { kind: "import" } };
    case "importApply":
      return importInto(state, action.data, action.picks, action.request);
    case "importKept":
      return importKept(state, action);
    case "undoImport":
      return settled(undoImport(state));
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
    case "moveToFolder":
      return settled(moveToFolder(state, action.tabs, action.folder));
    case "editFolderIcon":
      return currentSpace(state).folders.some((folder) => folder.id === action.folder)
        ? { ...settled(state), customize: false, overlay: { kind: "folderIcon", folder: action.folder } }
        : state;
    case "setFolderIcon":
      return settled(updateSpace(state, state.space, (space) => ({
        ...space,
        folders: space.folders.map((folder) => {
          if (folder.id !== action.folder) return folder;
          const { icon: _, ...plain } = folder;
          return action.icon ? { ...plain, icon: action.icon } : plain;
        }),
      })));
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
      if (!tab || favoriteOf(tab, state.pins)) return settled(state);
      const same = state.pins.find((pin) => pin.url === tab.url);
      if (same) return settled(bindFavorite(state, tab.id, same));
      const pin = { id: `p${state.nextId}`, title: tab.title, url: tab.url, ...(tab.favicon ? { favicon: tab.favicon } : {}) };
      return settled(bindFavorite({ ...state, pins: [...state.pins, pin], nextId: state.nextId + 1 }, tab.id, pin));
    }
    case "unfavorite":
      return settled(unfavorite(state, action.pin));
    // Shown at once; Chrome reports the tab's sound back (`audible`, `muted`).
    case "mute":
      return settled(mapTabs(state, (tab) => (tab.id === action.tab ? { ...tab, muted: action.muted } : tab)));
    // The stub (no Chrome) zooms its own tabs, so the address's badge shows; Chrome reports its zoom
    // back. The site controls stay open through what they change (zoom, permissions, data).
    case "zoom": {
      const kept = { ...state, command: null };
      return state.engine ? kept : stubZoom(kept, action);
    }
    case "askSite":
    case "setSitePermission":
    case "clearSite":
      return { ...state, command: null };
    case "duplicateTab":
      // Chrome makes the copy; it goes beside the original when Chrome reports it (`engine-tabs.ts`).
      return settled(state.engine && engineId(action.tab) !== null ? { ...state, duplicating: [...(state.duplicating ?? []), action.tab] } : state);
    case "devtools":
      return settled(state);
    case "openInSpace": {
      if (!state.spaces.some((space) => space.id === action.space)) return state;
      // Chrome opens it behind and reports it; it goes to its Space then, as an import's tabs do (`importHomes`).
      if (state.engine) return { ...state, importWaiting: [...(state.importWaiting ?? []), { url: sameUrl(action.url), place: { space: action.space }, link: true }] };
      const [next, tab] = newTab(state, action.url);
      return updateSpace(next, action.space, (space) => ({ ...space, tabs: [...space.tabs, tab] }));
    }
    case "sleepTabs":
    case "splitWith":
    case "unsplit":
    case "glance":
    case "keepGlance":
    case "glanceToPane":
      // Chrome does them and reports back (its tabs, or `site`); the command bar closes. The stub
      // moves its own tabs (`stubPanes`).
      return settled(!state.engine && isStubPaneAction(action) ? stubPanes(state, action) : state);
    case "focusPane": {
      const space = currentSpace(state);
      const shown = activeTab(state);
      const tab = paneToFocus(space, shown, action);
      if (tab === null) return settled(state);
      const focused = { ...(state.engine ? state : stubFocus(state, tab)), paneFocus: { tab, n: (state.paneFocus?.n ?? 0) + 1 } };
      // With one page given the whole page area, the keys bring theirs into view.
      const layout = splitOf(space);
      if (layout?.whole === undefined) return settled(focused);
      const page = toLayoutPage(shown, tab);
      return settled(updateSpace(focused, space.id, (s) => ({ ...s, split: wholePage(layout, page) })));
    }
    case "swapPages":
    case "resizeSplit":
    case "wholePage": {
      const layout = splitOf(currentSpace(state));
      if (!layout) return settled(state);
      const next =
        action.type === "swapPages"
          ? swapPages(layout, action.a, action.b)
          : action.type === "resizeSplit"
            ? resizeSplit(layout, action.path, action.index, action.by)
            : wholePage(layout, action.page);
      // A drag's steps keep the command bar as it is; the others are the bar's own items.
      const changed = updateSpace(state, state.space, (space) => ({ ...space, split: next }));
      return action.type === "resizeSplit" ? changed : settled(changed);
    }
    case "restoreSplits":
      return refitSplits({ ...state, splitsWaiting: [...(state.splitsWaiting ?? []), ...action.splits] });
    case "muteAll":
      return settled(mapTabs(state, (tab) => (mutedByAll(tab, action.muted) ? { ...tab, muted: action.muted } : tab)));
    case "close": {
      const kept = rememberClosed(state, action.tab, action.at ?? Date.now());
      // Chrome closes its tabs and reports the tabs left; the shell's own pages close here.
      if (state.engine && engineId(action.tab) !== null) return settled(kept);
      return settled(dropTabFrom(kept, action.tab));
    }
    case "rememberClosed":
      return keepClosed(state, action.entry);
    case "cycle": {
      const space = currentSpace(state);
      if (space.tabs.length === 0) return state;
      const index = space.tabs.findIndex((tab) => tab.id === space.active);
      const next = space.tabs[(index + action.by + space.tabs.length) % space.tabs.length] as Tab;
      return updateSpace(state, space.id, (s) => ({ ...s, active: next.id }));
    }
    case "go": {
      // No engine picked yet (first run skipped): the first search asks for one, then goes.
      if (state.prefs.search === null && isSearch(action.text, action.search)) {
        return { ...settled(state), askEngine: { query: action.text.trim(), newTab: action.newTab, ...(action.search ? { search: true } : {}) } };
      }
      const url = goUrl(action.text, state.prefs.search ?? undefined, action.search);
      if (url === null) return settled(state);
      const blank = blankTab(state);
      const page = internalPage(url);
      if (page !== null) {
        // Chrome's new tab page stays Chrome's tab: Toasti's page opens beside it.
        if (!blank || engineId(blank.id) !== null) return settled(step(state, { type: "openPage", page }));
        // The new tab page becomes the page asked for, in place.
        return settled(
          updateSpace(state, state.space, (space) => ({
            ...space,
            tabs: space.tabs.map((t) => (t.id === blank.id ? { ...t, url: internalUrl(page), title: internalTitle(page) } : t)),
          })),
        );
      }
      // Chrome opens the page in a new tab and reports it, which takes the new tab page's place;
      // from Chrome's own new tab page, it loads there (`bridge/commands.ts`).
      if (state.engine) return settled(blank && engineId(blank.id) === null ? dropTabFrom(state, blank.id) : state);
      // In a split, the page with the keys goes there (`keyedTab`).
      const tab = keyedTab(state);
      if ((action.newTab && !blank) || tab === null) return settled(openInNewTab(state, url));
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
      const open = favoriteTarget(currentSpace(state), pin);
      if (open) return reduce(bindFavorite(state, open.id, pin), { type: "activate", tab: open.id });
      // Opened from the new tab page, the site takes its place (in Chrome's new tab page, it loads there).
      const blank = blankTab(state);
      if (state.engine) {
        if (blank && engineId(blank.id) !== null) return settled(bindFavorite(state, blank.id, pin));
        return settled({ ...(blank ? dropTabFrom(state, blank.id) : state), favoriteOpening: pin.id });
      }
      if (blank) {
        return settled(
          updateSpace(state, state.space, (space) => ({
            ...space,
            tabs: space.tabs.map((t) =>
              t.id === blank.id ? { ...t, url: pin.url, title: pin.title, favorite: pin.id, ...(pin.favicon ? { favicon: pin.favicon } : {}) } : t,
            ),
          })),
        );
      }
      const [next, tab] = newTab(state, pin.url, pin.title);
      const pinned = { ...tab, favorite: pin.id, ...(pin.favicon ? { favicon: pin.favicon } : {}) };
      return settled(
        updateSpace(next, next.space, (space) => ({ ...space, tabs: [...space.tabs, pinned], active: pinned.id })),
      );
    }
    case "switchSpace":
      return switchTo(state, action.space);
    case "openCommand": {
      // On the address, the query starts as the tab's whole address (the field selects it all);
      // the new tab page has none to edit: going from it replaces it.
      const blank = blankTab(state) !== null;
      const tab = action.address && !action.newTab && !blank ? keyedTab(state) : null;
      return {
        ...state,
        customize: false,
        overlay: null,
        command: {
          query: tab?.url ?? action.query ?? "",
          selected: 0,
          newTab: action.newTab || (blank && (action.mode ?? "go") === "go"),
          address: tab !== null,
          mode: action.mode ?? "go",
        },
      };
    }
    case "newTab": {
      // An empty new tab page already shown is used again rather than stacking another.
      const shown = blankTab(state) ? state : openInternal(state, "newtab");
      return { ...shown, customize: false, overlay: null, command: { query: "", selected: 0, newTab: true, address: false, mode: "go" } };
    }
    case "setPrefs":
      // From the command bar ("Move sidebar to the right"), the bar is put away as for every other action.
      return { ...state, command: null, prefs: { ...state.prefs, ...action.prefs } };
    case "pickEngine": {
      const asked = state.askEngine;
      const picked = { ...state, askEngine: null, prefs: { ...state.prefs, search: action.engine } };
      return asked ? step(picked, { type: "go", text: asked.query, newTab: asked.newTab, ...(asked.search ? { search: true } : {}) }) : picked;
    }
    case "cancelEngine":
      return { ...state, askEngine: null };
    case "welcomed":
      return { ...state, welcome: false };
    case "openPage": {
      const url = internalUrl(action.page);
      const open = currentSpace(state).tabs.find((tab) => tab.url === url);
      const key = action.page === "library" ? "libraryAt" : "settingsAt";
      // The Library opened plainly (❖⇧O) starts on All bookmarks again, not on the part last asked for.
      const plain = action.page === "library" && !action.section ? { ...state, libraryAt: undefined } : state;
      const at = action.section ? { ...state, [key]: { section: action.section, n: (state[key]?.n ?? 0) + 1 } } : plain;
      if (open && action.page !== "newtab") return reduce(at, { type: "activate", tab: open.id });
      return settled(openInternal(at, action.page));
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
    case "engineTabs": {
      // Tabs Chrome opened for an import go to their Spaces, as restored ones do.
      const imported = importHomes(state, action.tabs);
      const homes = { ...imported.homes, ...action.homes };
      return refitSplits(dropEmptyAgentSpaces(applyEngineTabs(imported.state, action.tabs, homes, action.at, action.start)));
    }
    case "agentTab":
      return placeAgentTab(state, action.tab, action.agent);
    case "takeOverAgentSpace":
      return settled(takeOverAgentSpace(state, action.agent));
    case "toggleSidebar":
      // In Zen mode the sidebar's key brings the sidebar back: Zen ends, the sidebar as it was.
      if (state.zen) return { ...state, command: null, zen: false };
      // From the command bar ("Hide sidebar"), the bar is put away as for every other action.
      return { ...state, command: null, sidebar: state.sidebar === "pinned" ? "hidden" : "pinned", sidebarHovered: false };
    case "extensionPopup":
      return state.extensionPopup === action.id ? state : { ...state, extensionPopup: action.id };
    case "peekSidebar":
      // Only a hidden sidebar floats out; leaving it puts it back unless something holds it (`settlePeek`).
      if (action.open) {
        return state.sidebar === "pinned" ? state : { ...state, sidebar: "peek", sidebarHovered: true };
      }
      return state.sidebar === "peek" ? { ...state, sidebarHovered: false } : state;
    case "setTheme":
      return settled({ ...state, theme: action.theme });
    case "setGlass":
      return changeGlass(state, action.space, action.glass);
    case "resetGlass":
      return changeGlass(state, action.space);
    case "wearTheme":
      return settled(wearTheme(state, action.theme, action.space));
    case "customize": {
      if (!action.open) return { ...state, customize: false };
      const scoped = action.scope === "space" && !currentSpace(state).agent;
      return { ...settled(state), customize: scoped ? { space: state.space } : true };
    }
    case "zen":
      return action.on ? { ...settled(state), customize: false, zen: true } : { ...state, zen: false };
  }
}

/** Chrome's zoom steps (`zoom::kPresetZoomFactors`), in percent, for the stub's tabs. */
const ZOOM_STEPS = [25, 33, 50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200, 250, 300, 400, 500];

/** The stub's own zoom: a step in or out, back to 100, or a percent; 100 is kept as none. */
function stubZoom(state: BrowserState, action: Extract<Action, { type: "zoom" }>): BrowserState {
  const target = action.tab ?? activeTab(state)?.id;
  return mapTabs(state, (tab) => {
    if (tab.id !== target) return tab;
    const now = tab.zoom ?? 100;
    const next =
      action.how === "reset"
        ? 100
        : action.how === "set"
          ? Math.min(500, Math.max(25, action.percent ?? 100))
          : action.how === "in"
            ? (ZOOM_STEPS.find((step) => step > now) ?? 500)
            : (ZOOM_STEPS.findLast((step) => step < now) ?? 25);
    const { zoom: _, ...rest } = tab;
    return next === 100 ? rest : { ...rest, zoom: next };
  });
}
