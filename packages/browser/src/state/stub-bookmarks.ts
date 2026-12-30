/**
 * The stub's bookmarks and extensions (`bin/toasti --stub`, no Chrome): a tree of the stub's own
 * invented sites and a few made-up extensions, so the Library and Extensions pages show their look
 * and work without a Chrome; and what Chrome would do with each change, done here in their place.
 * Never used with Chrome, which owns both and sends them back whole.
 */
import type { Bookmark, BookmarkTree } from "./bookmarks.ts";
import { findBookmark, isInside, placeOf } from "./bookmarks.ts";
import type { ExtensionInfo, ExtensionsState } from "./extensions.ts";
import type { LibraryAction } from "./library.ts";

const DAY = 86_400_000;

const mark = (id: string, title: string, url: string, days: number, now: number): Bookmark => ({ id, title, url, added: now - days * DAY });
const folder = (id: string, title: string, days: number, now: number, children: Bookmark[]): Bookmark => ({ id, title, added: now - days * DAY, children });

/** Chrome's three folders, with the stub's sites in a few folders of their own. */
export function stubBookmarks(now: number): BookmarkTree {
  return {
    bar: folder("1", "Bookmarks bar", 90, now, []),
    other: folder("2", "Other bookmarks", 90, now, [
      folder("10", "Stocks and broths", 60, now, [
        mark("11", "A clear stock, start to finish", "https://brothnotes.org/stock", 2, now),
        mark("12", "Kombu: what to buy", "https://kombu.shop/guide", 5, now),
        mark("13", "Miso, light and dark", "https://misoworks.example/light-and-dark", 9, now),
        mark("14", "Dashi in ten minutes", "https://brothnotes.org/quick-dashi", 30, now),
      ]),
      folder("20", "Kettle", 50, now, [
        mark("21", "Release notes draft", "https://kettle.example/release-notes", 1, now),
        mark("22", "Roadmap, spring", "https://kettle.example/roadmap", 12, now),
        mark("23", "Team directory", "https://intranet.example/people", 40, now),
        folder("24", "Runbooks", 45, now, [mark("25", "Stock rotation runbook", "https://wiki.example/runbook", 20, now)]),
      ]),
      folder("30", "Trip to Wakayama", 25, now, [
        mark("31", "Ume plum season", "https://umediary.jp/season", 3, now),
        mark("32", "Noodle bars near the market", "https://noodlemap.example/market", 7, now),
        mark("33", "Tide tables, this week", "https://tides.example/week", 8, now),
      ]),
      mark("40", "Knife sharpening basics", "https://whetstone.example/basics", 4, now),
      mark("41", "Price per gram, 6 shops", "https://pantry.example/prices", 6, now),
    ]),
    mobile: folder("3", "Mobile bookmarks", 90, now, []),
  };
}

const extension = (id: string, name: string, description: string, change: Partial<ExtensionInfo> = {}): ExtensionInfo => ({
  id,
  name,
  description,
  version: "1.0.0",
  icon: "",
  enabled: true,
  unpacked: false,
  path: "",
  canDisable: true,
  canRemove: true,
  siteAccess: "onClick",
  sites: [],
  siteAccessChangeable: true,
  newPermissions: false,
  fromWebStore: !(change.unpacked ?? false),
  ...change,
});

/** Made-up extensions, one of them off and one loaded unpacked. */
export function stubExtensions(): ExtensionsState {
  return {
    developerMode: false,
    extensions: [
      extension("aaaabbbbccccddddeeeeffffgggghhhh", "Tab Counter", "Counts the tabs in each window.", { siteAccess: "none", action: { title: "Tab Counter" } }),
      extension("bbbbccccddddeeeeffffgggghhhhiiii", "Readable", "Turns long articles into plain, wide-margin text.", {
        siteAccess: "onAllSites",
        version: "3.2.1",
        action: { title: "Readable" },
        optionsPage: "chrome-extension://bbbbccccddddeeeeffffgggghhhhiiii/options.html",
      }),
      extension("ccccddddeeeeffffgggghhhhiiiijjjj", "Price Notes", "Notes the price per gram on shop pages.", {
        siteAccess: "onSpecificSites",
        sites: ["https://pantry.example/*", "https://kombu.shop/*"],
        action: { title: "Price Notes" },
      }),
      extension("ddddeeeeffffgggghhhhiiiijjjjkkkk", "Keys Everywhere", "Moves around pages from the keyboard.", { enabled: false, siteAccess: "onAllSites", newPermissions: true }),
      extension("eeeeffffgggghhhhiiiijjjjkkkkllll", "Kettle tools", "The team's own helpers for the release dashboard.", {
        unpacked: true,
        path: "/home/dashi/Developer/kettle-tools",
        version: "0.4.0",
        siteAccess: "onSpecificSites",
        sites: ["https://kettle.example/*"],
      }),
    ],
  };
}

function nextId(tree: BookmarkTree): string {
  let max = 0;
  const walk = (node: Bookmark): void => {
    max = Math.max(max, Number(node.id) || 0);
    for (const child of node.children ?? []) walk(child);
  };
  for (const root of [tree.bar, tree.other, tree.mobile]) walk(root);
  return String(max + 1);
}

/** The tree with `fn` applied to the folder `id`'s children (a copy along the way). */
function withChildren(tree: BookmarkTree, id: string, fn: (children: Bookmark[]) => Bookmark[]): BookmarkTree {
  const map = (node: Bookmark): Bookmark => {
    if (!node.children) return node;
    const children = node.id === id ? fn(node.children) : node.children;
    return { ...node, children: children.map(map) };
  };
  return { bar: map(tree.bar), other: map(tree.other), mobile: map(tree.mobile) };
}

function edited(tree: BookmarkTree, id: string, fn: (node: Bookmark) => Bookmark): BookmarkTree {
  const map = (node: Bookmark): Bookmark => {
    const self = node.id === id ? fn(node) : node;
    return self.children ? { ...self, children: self.children.map(map) } : self;
  };
  return { bar: map(tree.bar), other: map(tree.other), mobile: map(tree.mobile) };
}

const isRoot = (tree: BookmarkTree, id: string): boolean => id === tree.bar.id || id === tree.other.id || id === tree.mobile.id;

/** What Chrome would make of a bookmark change, for the stub; the tree as it was for anything else. */
export function stubBookmarkChange(tree: BookmarkTree, action: LibraryAction, now: number, page?: { url: string; title: string }, into?: string): BookmarkTree {
  switch (action.type) {
    case "addBookmark": {
      const parent = action.parent ?? tree.other.id;
      const node: Bookmark = action.url !== undefined ? { id: nextId(tree), title: action.title, url: action.url, added: now } : { id: nextId(tree), title: action.title, added: now, children: [] };
      return withChildren(tree, parent, (children) => {
        const at = action.index ?? children.length;
        return [...children.slice(0, at), node, ...children.slice(at)];
      });
    }
    case "bookmarkPage": {
      if (page && action.remove) {
        let left = tree;
        const walk = (node: Bookmark): void => {
          if (node.url === page.url) left = stubRemove(left, node.id);
          for (const child of node.children ?? []) walk(child);
        };
        for (const root of [tree.bar, tree.other, tree.mobile]) walk(root);
        return left;
      }
      if (!page) return tree;
      const parent = into && findBookmark(tree, into)?.children ? into : tree.other.id;
      return stubBookmarkChange(tree, { type: "addBookmark", parent, title: page.title || page.url, url: page.url }, now);
    }
    case "editBookmark":
      return edited(tree, action.id, (node) => ({
        ...node,
        ...(action.title !== undefined ? { title: action.title } : {}),
        ...(action.url !== undefined && node.url !== undefined ? { url: action.url } : {}),
      }));
    case "moveBookmark": {
      const node = findBookmark(tree, action.id);
      const target = findBookmark(tree, action.parent);
      if (!node || !target?.children || isRoot(tree, action.id) || isInside(tree, action.parent, action.id)) return tree;
      // Chrome's index counts the children before the move (`BookmarkModel::Move`).
      const from = placeOf(tree, action.id);
      const later = from?.parent.id === action.parent && action.index !== undefined && action.index > from.index;
      const without = stubRemove(tree, action.id);
      return withChildren(without, action.parent, (children) => {
        const at = Math.min(action.index === undefined ? children.length : later ? action.index - 1 : action.index, children.length);
        return [...children.slice(0, at), node, ...children.slice(at)];
      });
    }
    case "removeBookmark":
      return isRoot(tree, action.id) ? tree : stubRemove(tree, action.id);
    default:
      return tree;
  }
}

function stubRemove(tree: BookmarkTree, id: string): BookmarkTree {
  const parent = placeOf(tree, id)?.parent.id;
  return parent ? withChildren(tree, parent, (children) => children.filter((child) => child.id !== id)) : tree;
}

/** What Chrome would make of an extension change, for the stub. */
export function stubExtensionChange(state: ExtensionsState, action: LibraryAction): ExtensionsState {
  const each = (id: string, fn: (extension: ExtensionInfo) => ExtensionInfo): ExtensionsState => ({
    ...state,
    extensions: state.extensions.map((extension) => (extension.id === id ? fn(extension) : extension)),
  });
  switch (action.type) {
    case "enableExtension":
      // Chrome would ask first for one whose update asks for more; the stub takes the yes.
      return each(action.id, (extension) => (extension.canDisable ? { ...extension, enabled: action.enabled, newPermissions: action.enabled ? false : extension.newPermissions } : extension));
    case "removeExtension":
      return { ...state, extensions: state.extensions.filter((extension) => extension.id !== action.id || !extension.canRemove) };
    case "extensionSiteAccess":
      return each(action.id, (extension) => ({ ...extension, siteAccess: action.access }));
    case "extensionSite":
      return each(action.id, (extension) => {
        const sites = action.granted ? [...new Set([...extension.sites, action.site])] : extension.sites.filter((site) => site !== action.site);
        return { ...extension, sites, siteAccess: sites.length > 0 ? "onSpecificSites" : "onClick" };
      });
    case "developerMode":
      return { ...state, developerMode: action.on };
    case "loadUnpacked":
      return { ...state, loaded: { path: action.path, id: "", error: "The stub has no Chrome to load it into." } };
    default:
      return state;
  }
}
