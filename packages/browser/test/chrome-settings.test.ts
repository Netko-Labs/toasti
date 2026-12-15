import { describe, expect, test } from "bun:test";
import { parseEngineLine } from "../src/bridge/protocol.ts";
import {
  addLanguage,
  type LanguagesState,
  moveLanguage,
  parseLanguages,
  removeLanguage,
  sortedSites,
  spellCheckable,
} from "../src/state/chrome-settings.ts";

const languages = {
  type: "languages",
  languages: ["fr", "en-US", "es"],
  forced: ["fr"],
  spellCheck: true,
  spellCheckManaged: false,
  spellCheckLanguages: ["en-US"],
  available: [
    { code: "en-US", name: "English (United States)", native: "English (United States)", spellCheck: true },
    { code: "es", name: "Spanish", native: "español", spellCheck: true },
    { code: "fr", name: "French", native: "français", spellCheck: true },
    { code: "ia", name: "Interlingua", native: "interlingua", spellCheck: false },
    { name: "no code" },
  ],
};

function state(): LanguagesState {
  const parsed = parseEngineLine(JSON.stringify(languages));
  if (parsed?.type !== "languages") throw new Error("not languages");
  const result = parseLanguages(parsed.value, null);
  if (!result) throw new Error("no state");
  return result;
}

describe("settings from Chrome", () => {
  test("sites with their data and their own permissions", () => {
    const parsed = parseEngineLine(
      JSON.stringify({
        type: "sites",
        sites: [
          { site: "bread.example", cookies: 3, bytes: 2048, entries: 2, permissions: [{ kind: "location", setting: "block", pattern: "https://bread.example:443", options: ["ask", "allow", "block", "maybe"] }, { kind: "camera", setting: "weird" }] },
          { site: "jam.example", cookies: 9, bytes: 4096, entries: 1, permissions: [] },
          { site: "", cookies: 1 },
          { site: "crumb.example", cookies: -1, bytes: "x" },
        ],
      }),
    );
    if (parsed?.type !== "sites") throw new Error("not sites");
    expect(parsed.sites).toEqual([
      { site: "bread.example", cookies: 3, bytes: 2048, entries: 2, permissions: [{ kind: "location", setting: "block", pattern: "https://bread.example:443", options: ["ask", "allow", "block"] }] },
      { site: "jam.example", cookies: 9, bytes: 4096, entries: 1, permissions: [] },
      { site: "crumb.example", cookies: 0, bytes: 0, entries: 0, permissions: [] },
    ]);
    expect(sortedSites(parsed.sites).map((site) => site.site)).toEqual(["jam.example", "bread.example", "crumb.example"]);
  });

  test("languages, and the list Chrome keeps when one leaves `available` out", () => {
    const now = state();
    expect(now.languages).toEqual(["fr", "en-US", "es"]);
    expect(now.available.map((language) => language.code)).toEqual(["en-US", "es", "fr", "ia"]);
    const again = parseLanguages({ languages: ["es"], spellCheck: false }, now);
    expect(again?.available.length).toBe(4);
    expect(again?.spellCheck).toBe(false);
    expect(parseLanguages({ spellCheck: true }, now)).toBeNull();
  });

  test("the order is changed without a policy's languages, which stay first", () => {
    const now = state();
    expect(moveLanguage(now, "es", -1)).toEqual(["es", "en-US"]);
    expect(moveLanguage(now, "en-US", -1)).toEqual(["en-US", "es"]);
    expect(moveLanguage(now, "fr", 1)).toEqual(["en-US", "es"]);
    expect(addLanguage(now, "ia")).toEqual(["en-US", "es", "ia"]);
    expect(addLanguage(now, "xx")).toEqual(["en-US", "es"]);
    expect(addLanguage(now, "es")).toEqual(["en-US", "es"]);
    expect(removeLanguage(now, "es")).toEqual(["en-US"]);
    expect(removeLanguage({ ...now, languages: ["en-US"], forced: [] }, "en-US")).toEqual(["en-US"]);
    expect(spellCheckable({ ...now, languages: ["ia", "es"] }).map((language) => language.code)).toEqual(["es"]);
  });

  test("ask where to save comes with the download folder", () => {
    expect(parseEngineLine(JSON.stringify({ type: "downloadFolder", path: "/home/x/Downloads", managed: false, ask: true, askManaged: false }))).toEqual({
      type: "downloadFolder",
      path: "/home/x/Downloads",
      managed: false,
      ask: true,
      askManaged: false,
    });
    // An older Chrome doesn't say.
    expect(parseEngineLine(JSON.stringify({ type: "downloadFolder", path: "/home/x/Downloads", managed: false }))).toEqual({
      type: "downloadFolder",
      path: "/home/x/Downloads",
      managed: false,
    });
  });
});
