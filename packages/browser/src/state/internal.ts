/**
 * Toasti's own pages (new tab, Settings, History, Downloads, About, Library, Extensions): tabs the shell owns, never
 * Chrome's, at a `toasti:` address. Metal draws them in the page area in
 * place of the page (`shell/Page.tsx`); with Chrome as the engine they sit
 * beside Chrome's tabs in the Spaces and Chrome never hears of them.
 */

export type InternalPage = "newtab" | "settings" | "history" | "downloads" | "about" | "library" | "extensions";

const PAGES: readonly InternalPage[] = ["newtab", "settings", "history", "downloads", "about", "library", "extensions"];

export const INTERNAL_SCHEME = "toasti:";

const TITLES: Record<InternalPage, string> = {
  newtab: "New tab",
  settings: "Settings",
  history: "History",
  downloads: "Downloads",
  about: "About Toasti",
  library: "Library",
  extensions: "Extensions",
};

/** The address of one of Toasti's pages. */
export const internalUrl = (page: InternalPage): string => `${INTERNAL_SCHEME}${page}`;

/** Which of Toasti's pages an address is, or null for any other address. */
export function internalPage(url: string): InternalPage | null {
  if (!url.toLowerCase().startsWith(INTERNAL_SCHEME)) return null;
  const name = url.slice(INTERNAL_SCHEME.length).replace(/^\/+/, "").toLowerCase();
  return PAGES.find((page) => page === name) ?? null;
}

export const internalTitle = (page: InternalPage): string => TITLES[page];

/**
 * Chrome's own new tab: the tab Chrome opens when it starts with nothing to
 * restore. With the shell, Chrome loads it as a marked blank page
 * (`ENGINE_NEW_TAB`, from `kShellNewTabUrl` in the bridge), so its WebUI
 * and the requests it makes never load; an older Chrome loads its WebUI
 * (`chrome://newtab`). The shell shows Toasti's new tab page for either
 * (`engine-tabs.ts`), and going somewhere from it loads in that same tab.
 */
export const ENGINE_NEW_TAB = "about:blank#toasti-newtab";

export function isEngineNewTab(url: string): boolean {
  const trimmed = url.trim();
  return trimmed === ENGINE_NEW_TAB || /^chrome:\/\/(newtab|new-tab-page)\/?$/i.test(trimmed);
}

/** The shell's id for a page of its own: never `e<n>`, which are Chrome's tabs. */
export const internalId = (next: number): string => `toasti-${next}`;
