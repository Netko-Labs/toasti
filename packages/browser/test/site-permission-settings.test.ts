import { describe, expect, test } from "bun:test";
import { parseEngineLine } from "../src/bridge/protocol.ts";
import { type ChromeSettings, stubSetSitePermission } from "../src/state/chrome-settings.ts";
import { type Row, type SettingsContext, NO_LOCAL, settingsSections } from "../src/state/settings-page.ts";
import { stubChromeSettings } from "../src/state/stub-chrome-settings.ts";
import { stubState } from "../src/state/stub.ts";

function sitesRows(settings: ChromeSettings): Row[] {
  const context: SettingsContext = {
    platform: "linux",
    features: new Set(["sites"]),
    agents: null,
    chromium: "1",
    chrome: settings,
    downloadFolder: { path: "/home/me/Downloads", managed: false },
    home: "/home/me",
    local: NO_LOCAL,
    setLocal: () => {},
  };
  const sites = settingsSections({ ...stubState(), bookmarks: undefined, extensions: undefined }, context).find((s) => s.id === "sites");
  return sites?.groups.flatMap((g) => g.rows) ?? [];
}

const base = (): ChromeSettings => ({
  ...stubChromeSettings(),
  refreshSites: () => {},
  forgetSite: () => {},
  setLanguages: () => {},
  setSpellCheck: () => {},
  setAskWhereToSave: () => {},
});

describe("a site's permissions from Settings › Sites", () => {
  test("each shows under its site with the site controls' chip, and its choice asks Chrome by the rule's pattern", () => {
    const asked: string[] = [];
    const rows = sitesRows({ ...base(), setSitePermission: (pattern, kind, setting) => asked.push(`${pattern} ${kind} ${setting}`) });
    const at = rows.findIndex((r) => r.id === "site:misoworks.example");
    expect(rows.slice(at, at + 3).map((r) => [r.name, r.icon ?? null, r.control.kind])).toEqual([
      ["misoworks.example", null, "button"],
      ["Camera", "camera", "permission"],
      ["Microphone", "microphone", "permission"],
    ]);
    // The site's own line no longer repeats them.
    expect(rows[at]?.note).toBe("3 cookies · 96 kB");
    const camera = rows[at + 1]?.control;
    if (camera?.kind !== "permission") throw new Error("a chip");
    expect([camera.setting, camera.options]).toEqual(["allow", ["ask", "allow", "block"]]);
    camera.set("block");
    camera.set("default");
    expect(asked).toEqual(["https://misoworks.example:443 camera block", "https://misoworks.example:443 camera default"]);
    // A rule for every page of a site says so; Sound takes no Ask.
    const sound = rows.find((r) => r.id.startsWith("site:noodle.example:sound"));
    expect(sound?.note).toBe("Every page of noodle.example");
    expect(sound?.control.kind === "permission" && sound.control.options).toEqual(["allow", "block"]);
  });

  test("with a Chrome that can't, the site's line names them and there are no chips", () => {
    const rows = sitesRows(base());
    expect(rows.some((r) => r.control.kind === "permission")).toBe(false);
    expect(rows.find((r) => r.id === "site:kombu.shop")?.note).toContain("Location: Blocked");
  });

  test("the stub changes the rule as Chrome would, and Default takes it away", () => {
    const sites = stubChromeSettings().sites ?? [];
    const blocked = stubSetSitePermission(sites, "https://brothnotes.org:443", "notifications", "block");
    expect(blocked.find((s) => s.site === "brothnotes.org")?.permissions[0]?.setting).toBe("block");
    // A setting the kind doesn't take changes nothing.
    expect(stubSetSitePermission(sites, "[*.]noodle.example", "sound", "ask").find((s) => s.site === "noodle.example")?.permissions[0]?.setting).toBe("block");
    expect(stubSetSitePermission(blocked, "https://brothnotes.org:443", "notifications", "default").find((s) => s.site === "brothnotes.org")?.permissions).toEqual([]);
  });

  test("Chrome's rule says what it may be given", () => {
    const parsed = parseEngineLine(
      JSON.stringify({ type: "sites", sites: [{ site: "a.example", permissions: [{ kind: "sound", setting: "block", pattern: "[*.]a.example", options: ["allow", "block"] }] }] }),
    );
    if (parsed?.type !== "sites") throw new Error("sites");
    expect(parsed.sites[0]?.permissions[0]?.options).toEqual(["allow", "block"]);
  });
});
