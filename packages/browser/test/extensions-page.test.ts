import { describe, expect, test } from "bun:test";
import { engineCommands } from "../src/bridge/commands.ts";
import { accessChoices, accessLabel, pinnedButtons, pinToggled, shownExtensions, siteOfPattern } from "../src/state/extensions-page.ts";
import { reduce } from "../src/state/reduce.ts";
import { stubExtensions } from "../src/state/stub-bookmarks.ts";
import { stubState } from "../src/state/stub.ts";

const list = stubExtensions().extensions;
const byName = (name: string) => {
  const found = list.find((extension) => extension.name === name);
  if (!found) throw new Error(name);
  return found;
};

describe("the Extensions page", () => {
  test("each card's pill says where it runs, or Off", () => {
    expect(accessLabel(byName("Readable"))).toBe("On all sites");
    expect(accessLabel(byName("Tab Counter"))).toBe("No site access");
    expect(accessLabel(byName("Price Notes"))).toBe("On 2 sites");
    expect(accessLabel(byName("Kettle tools"))).toBe("On kettle.example");
    expect(accessLabel(byName("Keys Everywhere"))).toBe("Off");
    expect(siteOfPattern("https://*.bread.example/*")).toBe("bread.example");
  });

  test("its menu offers a click, the sites it was granted, and all sites", () => {
    expect(accessChoices(byName("Price Notes")).map((choice) => choice.label)).toEqual(["When clicked", "On 2 sites", "On all sites"]);
    expect(accessChoices(byName("Readable")).map((choice) => choice.access)).toEqual(["onClick", "onAllSites"]);
  });

  test("on first, by name; searched by name and what it does", () => {
    expect(shownExtensions(list, "").map((extension) => extension.name)).toEqual(["Kettle tools", "Price Notes", "Readable", "Tab Counter", "Keys Everywhere"]);
    expect(shownExtensions(list, "ARTICLES plain").map((extension) => extension.name)).toEqual(["Readable"]);
  });

  test("pinned ones the site controls show: still there, on, with a button, in the order pinned", () => {
    const ids = [byName("Readable").id, byName("Keys Everywhere").id, "gone", byName("Tab Counter").id];
    expect(pinnedButtons(list, ids).map((extension) => extension.name)).toEqual(["Readable", "Tab Counter"]);
    expect(pinToggled(["a", "b"], "a")).toEqual(["b"]);
    expect(pinToggled(["b"], "a")).toEqual(["b", "a"]);
  });

  test("the menu's choices reach Chrome, and the menu closes once one is asked", () => {
    const id = byName("Readable").id;
    let state = reduce(stubState(), { type: "openExtensionMenu", id, x: 1, y: 2, step: "access" });
    expect(state.overlay).toEqual({ kind: "extensionMenu", id, x: 1, y: 2, step: "access" });
    expect(engineCommands(state, { type: "extensionSiteAccess", id, access: "onClick" })).toEqual([{ type: "extensionSiteAccess", id, access: "onClick" }]);
    state = reduce(state, { type: "extensionSiteAccess", id, access: "onClick" });
    expect(state.overlay).toBeNull();
    // The stub does what Chrome would.
    expect(state.extensions?.extensions.find((extension) => extension.id === id)?.siteAccess).toBe("onClick");
    state = reduce(state, { type: "enableExtension", id, enabled: false });
    expect(state.extensions?.extensions.find((extension) => extension.id === id)?.enabled).toBe(false);
    state = reduce(reduce(state, { type: "openExtensionMenu", id, x: 1, y: 2, step: "more" }), { type: "extensionMenuStep", step: "remove" });
    expect(state.overlay).toMatchObject({ step: "remove" });
    state = reduce(state, { type: "removeExtension", id });
    expect(state.overlay).toBeNull();
    expect(state.extensions?.extensions.some((extension) => extension.id === id)).toBe(false);
  });

  test("the stub turns on one its update kept off, as Chrome does once the person agrees", () => {
    const keys = byName("Keys Everywhere");
    expect([keys.enabled, keys.newPermissions, keys.fromWebStore]).toEqual([false, true, true]);
    expect(byName("Kettle tools").fromWebStore).toBe(false);
    const state = reduce(stubState(), { type: "enableExtension", id: keys.id, enabled: true });
    const after = state.extensions?.extensions.find((extension) => extension.id === keys.id);
    expect([after?.enabled, after?.newPermissions]).toEqual([true, false]);
  });
});
