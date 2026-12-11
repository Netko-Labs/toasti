import { describe, expect, test } from "bun:test";
import { engineCommands } from "../src/bridge/commands.ts";
import type { EngineTab } from "../src/bridge/protocol.ts";
import { activeTab, blankTab, reduce } from "../src/state/reduce.ts";
import { isEngineNewTab } from "../src/state/internal.ts";
import { stubState } from "../src/state/stub.ts";
import type { BrowserState } from "../src/state/types.ts";

const tab = (id: number, url: string, active = false): EngineTab => ({
  id,
  window: 1,
  title: "New Tab",
  url,
  loading: true,
  back: false,
  forward: false,
  active,
  favicon: "data:image/png;base64,iVBORw==",
  progress: 0.1,
  crashed: "",
  target: "",
});

/** Chrome started with nothing to restore: its one tab is its own new tab page. */
function fresh(): BrowserState {
  const state: BrowserState = { ...stubState(true), prefs: { ...stubState().prefs, search: "duckduckgo" } };
  return reduce(state, { type: "engineTabs", tabs: [tab(7, "chrome://newtab/", true)] });
}

describe("Chrome's own new tab page", () => {
  test("is recognised in its spellings, and nothing else is", () => {
    for (const url of ["chrome://newtab/", "chrome://newtab", "chrome://new-tab-page/", "CHROME://NEWTAB/"]) expect(isEngineNewTab(url)).toBe(true);
    for (const url of ["chrome://settings/", "about:blank", "https://newtab.example/", "toasti:newtab"]) expect(isEngineNewTab(url)).toBe(false);
  });

  test("is shown as Toasti's new tab page, never Chrome's WebUI", () => {
    const shown = activeTab(fresh());
    expect(shown).toMatchObject({ id: "e7", url: "toasti:newtab", title: "New tab", loading: false });
    expect(shown?.favicon).toBeUndefined();
    expect(blankTab(fresh())?.id).toBe("e7");
  });

  test("going somewhere from it loads in that tab, which stays", () => {
    let state = fresh();
    state = reduce(state, { type: "openCommand", newTab: false, address: true });
    const go = { type: "go", text: "en.wikipedia.org", newTab: true } as const;
    expect(engineCommands(state, go)).toEqual([{ type: "go", url: "https://en.wikipedia.org", tab: 7 }]);
    const after = reduce(state, go);
    expect(after.spaces.flatMap((space) => space.tabs.map((t) => t.id))).toEqual(["e7"]);
    // Chrome then reports the page in the same tab.
    const loaded = reduce(after, { type: "engineTabs", tabs: [{ ...tab(7, "https://en.wikipedia.org/", true), title: "Wikipedia" }] });
    expect(activeTab(loaded)).toMatchObject({ id: "e7", url: "https://en.wikipedia.org/" });
  });

  test("Toasti's own pages open beside it", () => {
    const state = fresh();
    const after = reduce(state, { type: "go", text: "toasti:settings", newTab: true });
    expect(engineCommands(state, { type: "go", text: "toasti:settings", newTab: true })).toEqual([]);
    expect(after.spaces.flatMap((space) => space.tabs.map((t) => t.url))).toEqual(["toasti:newtab", "toasti:settings"]);
  });
});
