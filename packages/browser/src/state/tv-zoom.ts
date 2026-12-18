/**
 * How large pages start on a TV (docs/decisions.md, "Toasti on a TV"): a screen across the room
 * shows a page at 150 % unless the person set another (`tvZoom`, docs/settings.md). Chrome keeps
 * zoom by site, so the shell asks once a run for each site it shows at 100 %: a size the person
 * picked for a site (the menu's Smaller and Larger) is Chrome's to keep, and is left alone.
 * Until the bridge can set Chrome's default zoom itself, a site set back to exactly 100 % on a TV
 * starts at the TV's size again the next run.
 */
import { engineId } from "./engine-tabs.ts";
import { internalPage } from "./internal.ts";
import { activeTab } from "./reduce.ts";
import { hostOf } from "./tv-start.ts";
import type { Action, BrowserState } from "./types.ts";

/** The sizes the setting takes: Chrome's own steps from 100 % to 200 %. */
export const TV_ZOOMS: readonly number[] = [100, 125, 150, 175, 200];

/**
 * The zoom to ask for the page shown, and the site it is for; null when there is nothing to ask:
 * not one of Chrome's pages, still loading, already at another size, or a site asked this run.
 */
export function tvZoomAsk(state: BrowserState, asked: ReadonlySet<string>): { host: string; action: Action } | null {
  const percent = state.prefs.tvZoom;
  const tab = activeTab(state);
  if (percent === 100 || !tab || engineId(tab.id) === null || internalPage(tab.url) !== null) return null;
  const host = hostOf(tab.url);
  if (host === null || asked.has(host) || tab.loading || tab.zoom !== undefined) return null;
  return { host, action: { type: "zoom", tab: tab.id, how: "set", percent } };
}
