/**
 * Bookmarks and extensions in the shell's state (docs/bridge.md, "Bookmarks", "Extensions"):
 * the actions a Library or Extensions page dispatches, what they do to the state, and the
 * command bar's items for them. Chrome owns both: it sends them whole after every change,
 * whoever made it, so the actions that change them only ask (`bridge/library-commands.ts`).
 */
import type { CommandItem } from "./commands.ts";
import { type Bookmark, type BookmarkTree, bookmarksOf, findBookmark, isInside } from "./bookmarks.ts";
import { type ExtensionInfo, type ExtensionNews, NEWS_KEPT, type SiteAccess } from "./extensions.ts";
import type { BrowserState, Tab } from "./types.ts";

export type LibraryAction =
  /** Chrome's bookmarks, after a change. */
  | { type: "engineBookmarks"; tree: BookmarkTree }
  /** Chrome's extensions and developer mode, after a change. */
  | { type: "engineExtensions"; extensions: ExtensionInfo[]; developerMode: boolean }
  /** What the last "Load unpacked" made: `id`, or `error`. */
  | { type: "extensionLoaded"; path: string; id: string; error: string }
  /** An extension added, one that couldn't be, or one Chrome updated by itself. */
  | { type: "extensionNews"; news: ExtensionNews }
  /** A bookmark (with `url`) or a folder, in `parent` (other bookmarks when left out). */
  | { type: "addBookmark"; parent?: string; index?: number; title: string; url?: string }
  | { type: "editBookmark"; id: string; title?: string; url?: string }
  | { type: "moveBookmark"; id: string; parent: string; index?: number }
  | { type: "removeBookmark"; id: string }
  /** The shown page: bookmarked into other bookmarks, or, when it is, every bookmark of it removed. */
  | { type: "bookmarkPage" }
  | { type: "enableExtension"; id: string; enabled: boolean }
  | { type: "removeExtension"; id: string }
  | { type: "reloadExtension"; id: string }
  | { type: "extensionSiteAccess"; id: string; access: Exclude<SiteAccess, "none"> }
  | { type: "extensionSite"; id: string; site: string; granted: boolean }
  | { type: "developerMode"; on: boolean }
  /** An unpacked extension's folder (absolute), in developer mode. */
  | { type: "loadUnpacked"; path: string }
  /** A `.crx` file (absolute), in developer mode: Chrome reads it and the person is asked first. */
  | { type: "installExtensionFile"; path: string }
  /** The extension's button, on the shown tab: its popup opens in a Glance. */
  | { type: "runExtension"; id: string };

const TYPES = new Set<string>([
  "engineBookmarks",
  "engineExtensions",
  "extensionLoaded",
  "extensionNews",
  "addBookmark",
  "editBookmark",
  "moveBookmark",
  "removeBookmark",
  "bookmarkPage",
  "enableExtension",
  "removeExtension",
  "reloadExtension",
  "extensionSiteAccess",
  "extensionSite",
  "developerMode",
  "loadUnpacked",
  "installExtensionFile",
  "runExtension",
]);

export function isLibraryAction(action: { type: string }): action is LibraryAction {
  return TYPES.has(action.type);
}

/** Chrome's three folders that can't be moved or removed. */
export function isPermanent(tree: BookmarkTree, id: string): boolean {
  return id === tree.bar.id || id === tree.other.id || id === tree.mobile.id;
}

/** Whether a bookmark or folder may go into `parent`: a folder, and not itself or inside itself. */
export function canMoveInto(tree: BookmarkTree, id: string, parent: string): boolean {
  const folder = findBookmark(tree, parent);
  if (!folder || folder.url !== undefined || isPermanent(tree, id) || !findBookmark(tree, id)) return false;
  return !isInside(tree, parent, id);
}

/** A page the shell may bookmark: a web page's (Toasti's own pages aren't Chrome's). */
export function bookmarkable(tab: Tab | null): tab is Tab {
  return tab !== null && /^https?:\/\//.test(tab.url);
}

export function reduceLibrary(state: BrowserState, action: LibraryAction): BrowserState {
  switch (action.type) {
    case "engineBookmarks":
      return { ...state, bookmarks: action.tree };
    case "engineExtensions": {
      const { loaded, news } = state.extensions ?? {};
      return {
        ...state,
        extensions: { extensions: action.extensions, developerMode: action.developerMode, ...(loaded ? { loaded } : {}), ...(news ? { news } : {}) },
      };
    }
    case "extensionLoaded": {
      const now = state.extensions ?? { extensions: [], developerMode: false };
      return { ...state, extensions: { ...now, loaded: { path: action.path, id: action.id, error: action.error } } };
    }
    case "extensionNews": {
      const now = state.extensions ?? { extensions: [], developerMode: false };
      return { ...state, extensions: { ...now, news: [action.news, ...(now.news ?? [])].slice(0, NEWS_KEPT) } };
    }
    case "bookmarkPage":
    case "runExtension":
    case "loadUnpacked":
    case "installExtensionFile":
      // From the command bar, which closes; Chrome reports what changed.
      return { ...state, command: null };
    default:
      return state;
  }
}

/** "Bookmark this page", or "Remove bookmark" when it is one; with Chrome's bookmarks only. */
export function bookmarkItems(state: BrowserState, tab: Tab | null): CommandItem[] {
  if (!state.bookmarks || !bookmarkable(tab)) return [];
  const marked = bookmarksOf(state.bookmarks, tab.url).length > 0;
  return [{ id: "bookmarkPage", group: "Actions", label: marked ? "Remove bookmark" : "Bookmark this page", action: { type: "bookmarkPage" } }];
}

/**
 * Extensions from the command bar until the Extensions page is drawn: with TOASTI_TRACE=1 only,
 * each extension's switch, site access and button, and developer mode; with
 * TOASTI_DEBUG_EXTENSION set to a folder, loading it unpacked; with TOASTI_DEBUG_CRX set to a
 * `.crx`, installing it (the person is asked in the request dialog).
 */
export function extensionDebugItems(state: BrowserState, tab: Tab | null, env: Record<string, string | undefined>): CommandItem[] {
  if (env.TOASTI_TRACE !== "1" || !state.extensions) return [];
  const { extensions, developerMode } = state.extensions;
  const items: CommandItem[] = [
    {
      id: "developerMode",
      group: "Actions",
      label: `Debug: developer mode ${developerMode ? "off" : "on"}`,
      action: { type: "developerMode", on: !developerMode },
    },
  ];
  const folder = env.TOASTI_DEBUG_EXTENSION;
  if (developerMode && folder?.startsWith("/")) {
    items.push({ id: "loadUnpacked", group: "Actions", label: `Debug: load unpacked ${folder}`, action: { type: "loadUnpacked", path: folder } });
  }
  const crx = env.TOASTI_DEBUG_CRX;
  if (developerMode && crx?.startsWith("/")) {
    items.push({ id: "installExtensionFile", group: "Actions", label: `Debug: install ${crx}`, action: { type: "installExtensionFile", path: crx } });
  }
  for (const extension of extensions) {
    const name = extension.name || extension.id;
    if (extension.canDisable) {
      items.push({
        id: `extension:${extension.id}:enable`,
        group: "Actions",
        label: `Debug: turn “${name}” ${extension.enabled ? "off" : "on"}`,
        action: { type: "enableExtension", id: extension.id, enabled: !extension.enabled },
      });
    }
    if (extension.enabled && extension.siteAccessChangeable) {
      const access = extension.siteAccess === "onAllSites" ? "onClick" : "onAllSites";
      items.push({
        id: `extension:${extension.id}:access`,
        group: "Actions",
        label: `Debug: “${name}” ${access === "onAllSites" ? "on all sites" : "when clicked"}`,
        action: { type: "extensionSiteAccess", id: extension.id, access },
      });
    }
    if (extension.enabled && extension.action && tab && /^https?:\/\//.test(tab.url)) {
      items.push({ id: `extension:${extension.id}:run`, group: "Actions", label: `Debug: run “${name}”`, action: { type: "runExtension", id: extension.id } });
    }
    if (extension.unpacked && extension.canRemove) {
      items.push({ id: `extension:${extension.id}:remove`, group: "Actions", label: `Debug: remove “${name}”`, action: { type: "removeExtension", id: extension.id } });
    }
  }
  return items;
}

/** The bookmarks of the shown page, for the command bar's "Remove bookmark". */
export function bookmarksOfShown(state: BrowserState, tab: Tab | null): Bookmark[] {
  return state.bookmarks && bookmarkable(tab) ? bookmarksOf(state.bookmarks, tab.url) : [];
}
