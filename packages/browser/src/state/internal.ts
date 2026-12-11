/**
 * Toasti's own pages (new tab, Settings): tabs the shell owns, never
 * Chrome's, at a `toasti:` address. Metal draws them in the page area in
 * place of the page (`shell/Page.tsx`); with Chrome as the engine they sit
 * beside Chrome's tabs in the Spaces and Chrome never hears of them.
 */

export type InternalPage = "newtab" | "settings";

export const INTERNAL_SCHEME = "toasti:";

const TITLES: Record<InternalPage, string> = { newtab: "New tab", settings: "Settings" };

/** The address of one of Toasti's pages. */
export const internalUrl = (page: InternalPage): string => `${INTERNAL_SCHEME}${page}`;

/** Which of Toasti's pages an address is, or null for any other address. */
export function internalPage(url: string): InternalPage | null {
  if (!url.toLowerCase().startsWith(INTERNAL_SCHEME)) return null;
  const name = url.slice(INTERNAL_SCHEME.length).replace(/^\/+/, "").toLowerCase();
  return name === "newtab" || name === "settings" ? name : null;
}

export const internalTitle = (page: InternalPage): string => TITLES[page];

/**
 * Chrome's own new tab page (its WebUI, which Metal never shows): the tab
 * Chrome opens when it starts with nothing to restore. The shell shows
 * Toasti's new tab page for it (`engine-tabs.ts`), and going somewhere from
 * it loads in that same tab.
 */
export function isEngineNewTab(url: string): boolean {
  return /^chrome:\/\/(newtab|new-tab-page)\/?$/i.test(url.trim());
}

/** The shell's id for a page of its own: never `e<n>`, which are Chrome's tabs. */
export const internalId = (next: number): string => `toasti-${next}`;
