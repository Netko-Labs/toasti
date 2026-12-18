import { describe, expect, test } from "bun:test";
import { engineCommands } from "../src/bridge/commands.ts";
import { ENABLED_FEATURES } from "../src/bridge/engine.ts";
import { type EngineTab, parseEngineLine, type SiteData, type SiteInfo } from "../src/bridge/protocol.ts";
import { commandItems } from "../src/state/commands.ts";
import { fromEngine } from "../src/state/engine-tabs.ts";
import { reduce } from "../src/state/reduce.ts";
import { applySite, formatBytes, keepSites, securityLabel, type Sites, zoomBadge } from "../src/state/site.ts";
import { stubState } from "../src/state/stub.ts";
import type { BrowserState } from "../src/state/types.ts";

const engineTab = (id: number, url: string, active = false, more: Partial<EngineTab> = {}): EngineTab => ({
  id,
  window: 1,
  title: "",
  url,
  loading: false,
  back: false,
  forward: false,
  active,
  favicon: "",
  progress: 1,
  crashed: "",
  target: "",
  audible: false,
  muted: false,
  ...more,
});

/** Chrome's tabs in the shell, the first one shown. */
function withChrome(...tabs: EngineTab[]): BrowserState {
  const state: BrowserState = { ...stubState(), engine: true };
  return reduce(state, { type: "engineTabs", tabs });
}

describe("tabs' zoom, connection and sleep", () => {
  test("Chrome's tabs carry them; 100 % and awake say nothing", () => {
    const line = JSON.stringify({
      type: "tabs",
      tabs: [
        { ...engineTab(1, "https://example.com/", true), zoom: 110, security: "secure", sleep: "" },
        { ...engineTab(2, "http://example.org/"), zoom: 100, security: "insecure", sleep: "discarded" },
        { ...engineTab(3, "file:///tmp/a"), zoom: -3, security: "weird", sleep: "napping" },
      ],
    });
    const message = parseEngineLine(line);
    if (message?.type !== "tabs") throw new Error("not tabs");
    const [one, two, three] = message.tabs;
    expect(one).toMatchObject({ zoom: 110, security: "secure" });
    expect(one?.sleep).toBeUndefined();
    expect(two).toMatchObject({ security: "insecure", sleep: "discarded" });
    expect(two?.zoom).toBeUndefined();
    expect(three?.zoom).toBeUndefined();
    expect(three?.security).toBeUndefined();
    expect(three?.sleep).toBeUndefined();
  });

  test("the shell's tab keeps them, and the address's badge reads the zoom", () => {
    const tab = fromEngine(engineTab(4, "https://example.com/", true, { zoom: 125, security: "dangerous", sleep: "frozen" }));
    expect(tab).toMatchObject({ zoom: 125, security: "dangerous", sleep: "frozen" });
    expect(zoomBadge(tab)).toBe("125%");
    expect(zoomBadge(fromEngine(engineTab(5, "https://example.com/")))).toBeNull();
    expect(securityLabel("insecure")).toBe("Not secure");
    expect(securityLabel("local")).toBeNull();
  });
});

describe("zoom, sleep, duplicate and site controls go to Chrome", () => {
  const state = withChrome(engineTab(7, "https://a.example/", true), engineTab(8, "https://b.example/"));

  test("zoom acts on the shown tab unless one is named", () => {
    expect(engineCommands(state, { type: "zoom", how: "in" })).toEqual([{ type: "zoom", tab: 7, how: "in" }]);
    expect(engineCommands(state, { type: "zoom", tab: "e8", how: "set", percent: 150 })).toEqual([
      { type: "zoom", tab: 8, how: "set", percent: 150 },
    ]);
    expect(engineCommands(state, { type: "zoom", tab: "t1", how: "reset" })).toEqual([]);
  });

  test("sleep skips the shown tab, which Chrome won't discard", () => {
    expect(engineCommands(state, { type: "sleepTabs", tabs: ["e7", "e8", "t3"] })).toEqual([{ type: "sleep", tab: 8 }]);
  });

  test("duplicate, DevTools and the site's commands name the tab", () => {
    expect(engineCommands(state, { type: "duplicateTab", tab: "e8" })).toEqual([{ type: "duplicate", tab: 8 }]);
    expect(engineCommands(state, { type: "devtools", tab: "e7" })).toEqual([{ type: "devtools", tab: 7 }]);
    expect(engineCommands(state, { type: "devtools", tab: "t1" })).toEqual([]);
    expect(engineCommands(state, { type: "askSite", tab: "e7" })).toEqual([{ type: "site", tab: 7 }]);
    expect(engineCommands(state, { type: "clearSite", tab: "e7" })).toEqual([{ type: "clearSite", tab: 7 }]);
    expect(engineCommands(state, { type: "setSitePermission", tab: "e7", kind: "camera", setting: "block" })).toEqual([
      { type: "sitePermission", tab: 7, kind: "camera", setting: "block" },
    ]);
  });

  test("each closes the command bar and changes nothing else", () => {
    const open = reduce(state, { type: "openCommand", newTab: false });
    const after = reduce(open, { type: "zoom", how: "out" });
    expect(after.command).toBeNull();
    expect(after.spaces).toEqual(open.spaces);
  });

  test("the command bar offers zoom, actual size only when zoomed, a copy, and sleep for the others", () => {
    // A query keeps the list to these.
    const find = (s: BrowserState, query: string) =>
      commandItems(reduce(reduce(s, { type: "openCommand", newTab: false }), { type: "query", text: query }), "linux")
        .filter((i) => i.group === "Actions")
        .map((i) => i.label);
    expect(find(state, "zoom")).toEqual(["Zoom in", "Zoom out"]);
    const zoomed = withChrome(engineTab(7, "https://a.example/", true, { zoom: 110 }), engineTab(8, "https://b.example/"));
    expect(find(zoomed, "actual size")).toEqual(["Actual size"]);
    expect(find(state, "duplicate")).toEqual(["Duplicate tab"]);
    expect(find(state, "developer")).toEqual(["Open developer tools"]);
    expect(find(state, "sleep")).toEqual(["Put the other tab to sleep"]);
    const asleep = withChrome(engineTab(7, "https://a.example/", true), engineTab(8, "https://b.example/", false, { sleep: "discarded" }));
    expect(find(asleep, "sleep")).toEqual([]);
  });
});

describe("pickers", () => {
  test("a date, time or colour field's request, and nothing else", () => {
    const picker = {
      type: "picker",
      id: 12,
      tab: 7,
      kind: "date",
      value: "2026-12-14",
      min: "2026-01-01",
      max: "",
      step: 86_400_000,
      x: 40,
      y: 200,
      width: 160,
      height: 24,
    };
    expect(parseEngineLine(JSON.stringify(picker))).toEqual(picker as never);
    expect(parseEngineLine(JSON.stringify({ ...picker, kind: "color", value: "#2566ad", step: 0 }))).toMatchObject({ kind: "color" });
    expect(parseEngineLine(JSON.stringify({ ...picker, kind: "file" }))).toBeNull();
  });

  test("Chrome is asked for them", () => {
    expect(ENABLED_FEATURES).toContain("DashiShellPickers");
  });
});

describe("site controls", () => {
  const info: SiteInfo = {
    type: "site",
    tab: 7,
    url: "https://www.example.co.uk/a",
    origin: "https://www.example.co.uk",
    site: "example.co.uk",
    connection: {
      level: "secure",
      reasons: [],
      protocol: "TLS 1.3",
      certificate: { subject: "www.example.co.uk", issuer: "Some CA", validFrom: 1, validTo: 2 },
    },
    permissions: [
      { kind: "camera", setting: "ask", site: false, managed: false, options: ["ask", "allow", "block"] },
      { kind: "sound", setting: "block", site: true, managed: false, options: ["allow", "block"] },
    ],
  };
  const data: SiteData = { type: "siteData", tab: 7, site: "example.co.uk", cookies: 4, bytes: 2_400_000, entries: 2 };

  test("Chrome's answers read as sent; a bad permission is left out", () => {
    const line = JSON.stringify({
      ...info,
      permissions: [...info.permissions, { kind: "", setting: "allow" }, { kind: "usb", setting: "sometimes" }],
    });
    expect(parseEngineLine(line)).toEqual(info);
    expect(parseEngineLine(JSON.stringify({ type: "siteData", tab: 7, site: "example.co.uk", data: { cookies: 4, bytes: 2_400_000, entries: 2 } }))).toEqual(data);
    expect(parseEngineLine(JSON.stringify({ type: "site", tab: 7 }))).toBeNull();
  });

  test("each tab keeps its site; data for a site the tab left is dropped", () => {
    let sites: Sites = new Map();
    sites = applySite(sites, info);
    sites = applySite(sites, data);
    expect(sites.get("e7")).toEqual({ info, data });
    // A permission changed: the new answer keeps the same site's data.
    sites = applySite(sites, { ...info, permissions: [] });
    expect(sites.get("e7")?.data).toEqual(data);
    // Another site in that tab: the old data goes, and late data for the old site is ignored.
    sites = applySite(sites, { ...info, site: "example.org", origin: "https://example.org" });
    expect(sites.get("e7")?.data).toBeNull();
    expect(applySite(sites, data)).toBe(sites);
    expect(keepSites(sites, new Set(["e7"]))).toBe(sites);
    expect(keepSites(sites, new Set()).size).toBe(0);
  });

  test("sizes read briefly", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(2_400_000)).toBe("2.4 MB");
    expect(formatBytes(45_000_000)).toBe("45 MB");
    expect(formatBytes(999_999)).toBe("1.0 MB");
  });
});
