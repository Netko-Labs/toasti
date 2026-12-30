import { describe, expect, test } from "bun:test";
import { engineCommands } from "../src/bridge/commands.ts";
import { parseEngineLine } from "../src/bridge/protocol.ts";
import { installWords, NEWS_KEPT, sitePattern, sortedExtensions } from "../src/state/extensions.ts";
import { activeTab, reduce } from "../src/state/reduce.ts";
import { stubState } from "../src/state/stub.ts";
import type { BrowserState } from "../src/state/types.ts";
import { shownRequests } from "../src/state/popups.ts";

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
      optionsPage: `chrome-extension://${ID}/options.html`,
      newPermissions: false,
      fromWebStore: false,
    },
    {
      id: "ponmlkjihgfedcbaponmlkjihgfedcba",
      name: "Asleep",
      enabled: false,
      icon: "relative.png",
      siteAccess: "bogus",
      newPermissions: true,
      fromWebStore: true,
    },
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

  test("its options open as a tab, and only a page of its own counts", () => {
    const optionsPage = `chrome-extension://${ID}/options.html`;
    expect(withExtensions().extensions?.extensions.map((each) => each.optionsPage)).toEqual([optionsPage, undefined]);
    expect(engineCommands(withExtensions(), { type: "go", text: optionsPage, newTab: true })).toEqual([{ type: "go", url: optionsPage }]);
    const elsewhere = { ...message, extensions: [{ ...message.extensions[0], optionsPage: "https://bread.example/" }] };
    expect(parseEngineLine(JSON.stringify(elsewhere))).not.toHaveProperty("extensions.0.optionsPage");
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

  test("an update that asks for more leaves it off until the person agrees", () => {
    const list = withExtensions().extensions?.extensions ?? [];
    expect(list.map((e) => [e.name, e.newPermissions, e.fromWebStore])).toEqual([
      ["Crumbs", false, false],
      ["Asleep", true, true],
    ]);
  });

  test("Chrome asks before an extension is added, in the request dialog", () => {
    const parsed = parseEngineLine(
      JSON.stringify({
        type: "extensionInstall",
        id: 9,
        tab: 7,
        kind: "install",
        extension: ID,
        name: "Crumbs",
        version: "1.2",
        icon: "data:image/png;base64,AAAA",
        webStore: false,
        permissions: [{ text: "Read your browsing history", details: ["On all your devices"] }, { text: "" }, "nope"],
      }),
    );
    expect(parsed).toEqual({
      type: "extensionInstall",
      id: 9,
      tab: 7,
      kind: "install",
      extension: ID,
      name: "Crumbs",
      version: "1.2",
      icon: "data:image/png;base64,AAAA",
      webStore: false,
      permissions: [{ text: "Read your browsing history", details: ["On all your devices"] }],
    });
    if (parsed?.type !== "extensionInstall") throw new Error("not a request");
    expect(installWords(parsed)).toEqual({ title: "Add “Crumbs”?", accept: "Add extension" });
    expect(installWords({ ...parsed, kind: "reEnable" })).toEqual({ title: "Turn “Crumbs” back on?", accept: "Turn on" });
    expect(installWords({ ...parsed, kind: "permissions" }).title).toBe("“Crumbs” asks for more");
    const removal = parseEngineLine(JSON.stringify({ ...parsed, kind: "remove", by: "Tidy", permissions: [] }));
    if (removal?.type !== "extensionInstall") throw new Error("not a request");
    expect([installWords(removal), removal.by]).toEqual([{ title: "Remove “Crumbs”?", accept: "Remove" }, "Tidy"]);
    // Toasti's own pages cover their tab, and extensions are added from one of them.
    expect(shownRequests([parsed], new Map(), String)).toEqual([parsed]);
    // A kind Toasti doesn't ask (an administrator's approval), or a file icon, isn't taken.
    expect(parseEngineLine(JSON.stringify({ type: "extensionInstall", id: 9, tab: 7, kind: "request", permissions: [] }))).toBeNull();
    const fileIcon = parseEngineLine(JSON.stringify({ type: "extensionInstall", id: 9, tab: 7, kind: "install", icon: "/etc/x.png", permissions: [] }));
    expect(fileIcon?.type === "extensionInstall" && fileIcon.icon).toBe("");
  });

  test("what was added, refused or updated is kept, newest first", () => {
    const news = (line: object) => {
      const parsed = parseEngineLine(JSON.stringify(line));
      if (parsed?.type !== "extensionNews") throw new Error("not news");
      return parsed.news;
    };
    let state = withExtensions();
    state = reduce(state, { type: "extensionNews", news: news({ type: "extensionInstalled", id: ID, name: "Crumbs" }) });
    state = reduce(state, { type: "extensionNews", news: news({ type: "extensionInstallFailed", message: "Package is invalid." }) });
    state = reduce(state, { type: "extensionNews", news: news({ type: "extensionUpdated", id: ID, name: "Crumbs", from: "1.2", to: "1.3" }) });
    expect(state.extensions?.news).toEqual([
      { kind: "updated", id: ID, name: "Crumbs", from: "1.2", to: "1.3" },
      { kind: "failed", message: "Package is invalid." },
      { kind: "installed", id: ID, name: "Crumbs" },
    ]);
    // The list after it keeps the news.
    state = reduce(state, { type: "engineExtensions", extensions: [], developerMode: true });
    expect(state.extensions?.news?.length).toBe(3);
    for (let i = 0; i < NEWS_KEPT + 5; i++) state = reduce(state, { type: "extensionNews", news: { kind: "failed", message: `${i}` } });
    expect(state.extensions?.news?.length).toBe(NEWS_KEPT);
  });

  test("one the person added says so, with its button pinned; Chrome's own update says nothing", () => {
    let state = withExtensions();
    state = reduce(state, { type: "extensionNews", news: { kind: "updated", id: ID, name: "Crumbs", from: "1.2", to: "1.3" } });
    expect(state.overlay).toBeNull();
    const added = { kind: "installed" as const, id: ID, name: "Crumbs" };
    state = reduce(reduce(state, { type: "extensionNews", news: added }), { type: "extensionNews", news: added });
    expect(state.overlay).toEqual({ kind: "extensionAdded", news: added });
    expect(state.prefs.pinnedExtensions).toEqual([ID]);
    const failed = { kind: "failed" as const, message: "Package is invalid." };
    expect(reduce(state, { type: "extensionNews", news: failed }).overlay).toEqual({ kind: "extensionAdded", news: failed });
  });

  test("a .crx is installed by Chrome, which asks first", () => {
    const state = withExtensions();
    expect(engineCommands(state, { type: "installExtensionFile", path: "/home/x/crumbs.crx" })).toEqual([{ type: "extensionInstallFile", path: "/home/x/crumbs.crx" }]);
    expect(engineCommands(state, { type: "installExtensionFile", path: "crumbs.crx" })).toEqual([]);
    expect(engineCommands(state, { type: "installExtensionFile", path: "/home/x/crumbs.zip" })).toEqual([]);
  });
});
