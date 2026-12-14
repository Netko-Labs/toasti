import { describe, expect, test } from "bun:test";
import type { SiteData, SiteInfo, SitePermission } from "../src/bridge/protocol.ts";
import { cleanLink } from "../src/state/clean-link.ts";
import { reduce } from "../src/state/reduce.ts";
import { hasSiteControls, kindLook, shownPermissions, siteDataLine, stubSiteView, zoomBadge } from "../src/state/site.ts";
import { stubState } from "../src/state/stub.ts";
import { activeTab } from "../src/state/reduce.ts";

const permission = (kind: string, setting: SitePermission["setting"], site = false): SitePermission => ({
  kind,
  setting,
  site,
  managed: false,
  options: ["ask", "allow", "block"],
});

const info = (permissions: SitePermission[]): SiteInfo => ({
  type: "site",
  tab: 1,
  url: "https://example.com/",
  origin: "https://example.com",
  site: "example.com",
  connection: { level: "secure", reasons: [], protocol: "TLS 1.3", certificate: null },
  permissions,
});

describe("clean links", () => {
  test("trackers go, what the page needs stays", () => {
    expect(cleanLink("https://a.example/p?id=4&utm_source=x&utm_medium=mail&fbclid=abc#top")).toBe("https://a.example/p?id=4#top");
    expect(cleanLink("https://a.example/p?gclid=1")).toBe("https://a.example/p");
    expect(cleanLink("https://a.example/p?q=utm_source")).toBe("https://a.example/p?q=utm_source");
  });

  test("other addresses come back as they were", () => {
    expect(cleanLink("https://a.example/p?x=1&y=2")).toBe("https://a.example/p?x=1&y=2");
    expect(cleanLink("toasti:settings")).toBe("toasti:settings");
    expect(cleanLink("file:///tmp/a.html?utm_source=x")).toBe("file:///tmp/a.html?utm_source=x");
    expect(cleanLink("not a url")).toBe("not a url");
  });
});

describe("what the site controls list", () => {
  test("the main five in the board's order, then the site's own rules", () => {
    const listed = shownPermissions(
      info([
        permission("javascript", "allow"),
        permission("sound", "allow"),
        permission("camera", "block", true),
        permission("popups", "allow", true),
        permission("location", "ask"),
      ]),
    );
    expect(listed.map((p) => p.kind)).toEqual(["location", "camera", "sound", "popups"]);
  });

  test("kinds have names, and one Toasti doesn't know is spelled out", () => {
    expect(kindLook("notifications")).toEqual({ label: "Notifications", icon: "bell" });
    expect(kindLook("capturedSurfaceControl").label).toBe("Captured surface control");
  });

  test("the data line counts, or waits for Chrome", () => {
    const data = (cookies: number, bytes: number): SiteData => ({ type: "siteData", tab: 1, site: "example.com", cookies, bytes, entries: 1 });
    expect(siteDataLine(null)).toBe("Counting…");
    expect(siteDataLine(data(0, 0))).toBe("Nothing stored");
    expect(siteDataLine(data(1, 0))).toBe("1 cookie");
    expect(siteDataLine(data(14, 2_100_000))).toBe("14 cookies · 2.1 MB");
  });

  test("only web pages have them; the stub answers for its own", () => {
    expect(hasSiteControls({ id: "a", title: "", url: "https://a.example/" })).toBe(true);
    expect(hasSiteControls({ id: "a", title: "", url: "toasti:newtab" })).toBe(false);
    expect(stubSiteView({ id: "a", title: "", url: "toasti:newtab" })).toBeNull();
    expect(stubSiteView({ id: "a", title: "", url: "https://www.a.example/x" })?.info.site).toBe("a.example");
  });
});

describe("the site controls in the shell's state", () => {
  const open = reduce(stubState(), { type: "openMenu", menu: "siteControls", x: 12, y: 80 });

  test("they open under the address and stay open through what they change", () => {
    expect(open.overlay).toEqual({ kind: "siteControls", x: 12, y: 80 });
    const tab = activeTab(open);
    if (!tab) throw new Error("the stub shows a tab");
    for (const action of [
      { type: "setSitePermission", tab: tab.id, kind: "camera", setting: "allow" },
      { type: "clearSite", tab: tab.id },
      { type: "zoom", tab: tab.id, how: "in" },
    ] as const) {
      expect(reduce(open, action).overlay?.kind).toBe("siteControls");
    }
    expect(reduce(open, { type: "closeOverlay" }).overlay).toBeNull();
  });

  test("the stub zooms its own tab in Chrome's steps, and 100 % shows no badge", () => {
    const tab = activeTab(open);
    const once = reduce(open, { type: "zoom", how: "in" });
    expect(zoomBadge(activeTab(once))).toBe("110%");
    const twice = reduce(once, { type: "zoom", how: "in" });
    expect(zoomBadge(activeTab(twice))).toBe("125%");
    expect(zoomBadge(activeTab(reduce(twice, { type: "zoom", how: "reset" })))).toBeNull();
    expect(zoomBadge(activeTab(reduce(open, { type: "zoom", how: "out" })))).toBe("90%");
    expect(activeTab(reduce(twice, { type: "zoom", how: "reset" }))?.id).toBe(tab?.id);
  });
});
