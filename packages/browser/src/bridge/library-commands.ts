/**
 * What Chrome is asked for the Library's actions (`state/library.ts`): bookmarks and extensions,
 * which Chrome owns and reports back whole. Null for any other action.
 */
import { keyedTab } from "../state/panes.ts";
import { bookmarksOfShown, canMoveInto, isLibraryAction, isPermanent, newBookmarkFolder } from "../state/library.ts";
import { engineId } from "../state/engine-tabs.ts";
import { readable } from "../state/reading-list.ts";
import { activeTab } from "../state/reduce.ts";
import type { Action, BrowserState } from "../state/types.ts";
import type { EngineCommand } from "./protocol.ts";

export function libraryCommands(state: BrowserState, action: Action): EngineCommand[] | null {
  if (!isLibraryAction(action)) return null;
  const tree = state.bookmarks;
  switch (action.type) {
    case "addBookmark": {
      const parent = action.parent ?? tree?.other.id;
      if (!parent) return [];
      return [{ type: "bookmarkAdd", parent, title: action.title, ...(action.url !== undefined ? { url: action.url } : {}), ...(action.index !== undefined ? { index: action.index } : {}) }];
    }
    case "editBookmark":
      if (action.title === undefined && action.url === undefined) return [];
      return [{ type: "bookmarkEdit", id: action.id, ...(action.title !== undefined ? { title: action.title } : {}), ...(action.url !== undefined ? { url: action.url } : {}) }];
    case "moveBookmark":
      if (!tree || !canMoveInto(tree, action.id, action.parent)) return [];
      return [{ type: "bookmarkMove", id: action.id, parent: action.parent, ...(action.index !== undefined ? { index: action.index } : {}) }];
    case "removeBookmark":
      return tree && isPermanent(tree, action.id) ? [] : [{ type: "bookmarkRemove", id: action.id }];
    case "bookmarkPage": {
      const tab = activeTab(state);
      if (!tree || !tab) return [];
      const marked = bookmarksOfShown(state, tab);
      if (action.remove) return marked.map((bookmark) => ({ type: "bookmarkRemove" as const, id: bookmark.id }));
      // One already: the "Bookmarked" card shows where it is, and nothing changes.
      if (marked.length > 0 || !/^https?:\/\//.test(tab.url)) return [];
      return [{ type: "bookmarkAdd", parent: newBookmarkFolder(state) ?? tree.other.id, title: tab.title || tab.url, url: tab.url }];
    }
    case "readLater":
      return readable(action.url) ? [{ type: "readingListAdd", url: action.url, title: action.title }] : [];
    case "removeReadLater":
      return readable(action.url) ? [{ type: "readingListRemove", url: action.url }] : [];
    case "markRead":
      return readable(action.url) ? [{ type: "readingListRead", url: action.url, read: action.read }] : [];
    case "enableExtension":
      return [{ type: "extensionEnable", id: action.id, enabled: action.enabled }];
    case "removeExtension":
      return [{ type: "extensionRemove", id: action.id }];
    case "reloadExtension":
      return [{ type: "extensionReload", id: action.id }];
    case "extensionSiteAccess":
      return [{ type: "extensionSiteAccess", id: action.id, access: action.access }];
    case "extensionSite":
      return [{ type: "extensionSiteAccess", id: action.id, site: action.site, granted: action.granted }];
    case "developerMode":
      return [{ type: "extensionDeveloperMode", on: action.on }];
    case "loadUnpacked":
      return action.path.startsWith("/") ? [{ type: "extensionLoadUnpacked", path: action.path }] : [];
    case "installExtensionFile":
      return action.path.startsWith("/") && /\.crx$/i.test(action.path) ? [{ type: "extensionInstallFile", path: action.path }] : [];
    case "runExtension": {
      // The page with the keys: a split's pane too (`keyedTab`).
      const tab = keyedTab(state);
      const id = tab ? engineId(tab.id) : null;
      return id === null ? [] : [{ type: "extensionAction", id: action.id, tab: id }];
    }
    default:
      return [];
  }
}
