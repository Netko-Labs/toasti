import { describe, expect, test } from "bun:test";
import { engineCommands } from "../src/bridge/commands.ts";
import { parseEngineLine } from "../src/bridge/protocol.ts";
import { sitePattern, sortedExtensions } from "../src/state/extensions.ts";
import { extensionDebugItems } from "../src/state/library.ts";
import { activeTab, reduce } from "../src/state/reduce.ts";
import { stubState } from "../src/state/stub.ts";
import type { BrowserState } from "../src/state/types.ts";

const ID = "abcdefghijklmnopabcdefghijklmnop";
const message = {
  type: "extensions",
  developerMode: true,
  extensions: [
    {
      id: ID,
      name: "Crumbs",
      description: "Sweeps the page",
      version: "1.2",
      icon: "/home/x/icon.png",
      enabled: true,
      unpacked: true,
      path: "/home/x/crumbs",
      canDisable: true,
      canRemove: true,
      siteAccess: "onClick",
      sites: [],
      siteAccessChangeable: true,
      action: { title: "Crumbs" },
    },
    { id: "ponmlkjihgfedcbaponmlkjihgfedcba", name: "Asleep", enabled: false, icon: "relative.png", siteAccess: "bogus" },
    { name: "no id" },
  ],
};

function withExtensions(): BrowserState {
  const parsed = parseEngineLine(JSON.stringify(message));
  if (parsed?.type !== "extensions") throw new Error("not extensions");
  const state = reduce(stubState(), { type: "engineExtensions", extensions: parsed.extensions, developerMode: parsed.developerMode });
  const shown = activeTab(state);
  return { ...state, spaces: state.spaces.map((space) => ({ ...space, tabs: space.tabs.map((tab) => (tab.id === shown?.id ? { ...tab, id: "e7", url: "https://bread.example/" } : tab)), ...(space.active === shown?.id ? { active: "e7" } : {}) })) };
}

describe("extensions", () => {
  test("Chrome's list is read with what the page needs", () => {
    const state = withExtensions();
    const list = state.extensions?.extensions ?? [];
    expect(list.map((e) => [e.name, e.enabled, e.siteAccess, e.icon])).toEqual([
      ["Crumbs", true, "onClick", "/home/x/icon.png"],
      ["Asleep", false, "none", ""],
    ]);
    expect(state.extensions?.developerMode).toBe(true);
    expect(sortedExtensions([...list].reverse()).map((e) => e.name)).toEqual(["Crumbs", "Asleep"]);
    expect(sitePattern("https://bread.example/loaf?x=1")).toBe("https://bread.example/*");
    expect(sitePattern("toasti:settings")).toBeNull();
  });

  test("each change asks Chrome", () => {
    const state = withExtensions();
    expect(engineCommands(state, { type: "enableExtension", id: ID, enabled: false })).toEqual([{ type: "extensionEnable", id: ID, enabled: false }]);
    expect(engineCommands(state, { type: "removeExtension", id: ID })).toEqual([{ type: "extensionRemove", id: ID }]);
    expect(engineCommands(state, { type: "extensionSiteAccess", id: ID, access: "onAllSites" })).toEqual([{ type: "extensionSiteAccess", id: ID, access: "onAllSites" }]);
    expect(engineCommands(state, { type: "extensionSite", id: ID, site: "https://bread.example/", granted: true })).toEqual([
      { type: "extensionSiteAccess", id: ID, site: "https://bread.example/", granted: true },
    ]);
    expect(engineCommands(state, { type: "developerMode", on: false })).toEqual([{ type: "extensionDeveloperMode", on: false }]);
    expect(engineCommands(state, { type: "loadUnpacked", path: "relative" })).toEqual([]);
    expect(engineCommands(state, { type: "loadUnpacked", path: "/home/x/crumbs" })).toEqual([{ type: "extensionLoadUnpacked", path: "/home/x/crumbs" }]);
    expect(activeTab(state)?.id).toBe("e7");
    expect(engineCommands(state, { type: "runExtension", id: ID })).toEqual([{ type: "extensionAction", id: ID, tab: 7 }]);
  });

  test("a load's answer is kept beside the list", () => {
    const state = reduce(withExtensions(), { type: "extensionLoaded", path: "/home/x/bad", id: "", error: "Manifest file is missing." });
    expect(state.extensions?.loaded).toEqual({ path: "/home/x/bad", id: "", error: "Manifest file is missing." });
    const after = reduce(state, { type: "engineExtensions", extensions: [], developerMode: false });
    expect(after.extensions?.loaded?.error).toBe("Manifest file is missing.");
  });

  test("the command bar's debug items show with TOASTI_TRACE=1 only", () => {
    const state = withExtensions();
    const tab = activeTab(state);
    expect(extensionDebugItems(state, tab, {})).toEqual([]);
    const labels = extensionDebugItems(state, tab, { TOASTI_TRACE: "1", TOASTI_DEBUG_EXTENSION: "/home/x/new" }).map((item) => item.label);
    expect(labels).toEqual([
      "Debug: developer mode off",
      "Debug: load unpacked /home/x/new",
      "Debug: turn “Crumbs” off",
      "Debug: “Crumbs” on all sites",
      "Debug: run “Crumbs”",
      "Debug: remove “Crumbs”",
    ]);
  });
});
