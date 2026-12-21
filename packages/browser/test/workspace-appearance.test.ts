import { describe, expect, test } from "bun:test";
import { contrast, inkOnFill } from "../src/colour.ts";
import { DEFAULT_GLASS, glassLook } from "../src/glass.ts";
import { commandItems } from "../src/state/commands.ts";
import { DEFAULT_SETTINGS, parseSettings, serializeSettings } from "../src/settings.ts";
import { currentSpace, reduce } from "../src/state/reduce.ts";
import { parseSavedSpaces, snapshot, withSaved } from "../src/state/saved.ts";
import { spaceAppearance } from "../src/state/space-appearance.ts";
import { stubState } from "../src/state/stub.ts";
import type { Action, BrowserState } from "../src/state/types.ts";
import { themeFor } from "../src/theme.ts";

const run = (state: BrowserState, ...actions: Action[]): BrowserState => actions.reduce(reduce, state);
const reload = (state: BrowserState): BrowserState => {
  const saved = serializeSettings({ ...DEFAULT_SETTINGS, ...state.prefs, glass: state.glass, spaces: snapshot(state) });
  const settings = parseSettings(saved);
  return withSaved({ ...stubState(true), prefs: state.prefs, glass: settings.glass }, settings.spaces);
};

describe("Space colours", () => {
  test("the Mac material saves independently for each Space and inherits again on reset", () => {
    const state = run(stubState(true),
      { type: "setGlass", glass: { macStyle: "liquid" } },
      { type: "switchSpace", space: "work" },
      { type: "setGlass", glass: { macStyle: "frosted" }, space: "work" },
      { type: "switchSpace", space: "home" },
    );
    const saved = reload(state);
    expect(spaceAppearance(saved).glass.macStyle).toBe("liquid");
    const work = reduce(saved, { type: "switchSpace", space: "work" });
    expect(spaceAppearance(work).glass.macStyle).toBe("frosted");
    const solid = reload(reduce(work, { type: "setGlass", glass: { on: false }, space: "work" }));
    expect(spaceAppearance(solid).glass.on).toBe(false);
    expect(spaceAppearance(reduce(solid, { type: "resetGlass", space: "work" })).glass).toEqual(state.glass);
  });

  const glass = { ...DEFAULT_GLASS, tint: "#383563", opacity: 91 };

  test("preview never saves a draft, even for another Space", () => {
    const base = stubState(true);
    const preview = run(base, { type: "editSpace", space: "work" }, { type: "draft", change: { accent: "jam", glass } });
    expect(spaceAppearance(preview)).toEqual({ accent: "jam", glass });
    expect(snapshot(preview)).toEqual(snapshot(base));
    expect(spaceAppearance(reduce(preview, { type: "closeOverlay" }))).toEqual(spaceAppearance(base));
    const saved = reload(reduce(preview, { type: "saveSpace" }));
    expect(spaceAppearance(saved)).toEqual(spaceAppearance(base));
    expect(spaceAppearance(reduce(saved, { type: "switchSpace", space: "work" }))).toEqual({ accent: "jam", glass });
  });

  test("an accent and a sidebar can each return to the current defaults", () => {
    const created = run(stubState(true), { type: "newSpace" }, {
      type: "draft", change: { name: "Studio", accent: "#f14eac", color: "basil", glass },
    }, { type: "saveSpace" });
    const studio = created.space;
    const changed = run(reload(created), { type: "setPrefs", prefs: { accent: "sky" } }, { type: "setGlass", glass: { tint: "fig" } });
    expect(spaceAppearance(changed)).toEqual({ accent: "#F14EAC", glass });
    expect(currentSpace(changed).color).toBe("basil");
    const partial = run(changed, { type: "editSpace", space: studio }, { type: "draft", change: { accent: undefined } }, { type: "saveSpace" });
    expect(spaceAppearance(reload(partial))).toEqual({ accent: "sky", glass });
    const reset = reload(reduce(partial, { type: "resetGlass", space: studio }));
    expect(spaceAppearance(reset)).toEqual({ accent: "sky", glass: { ...DEFAULT_GLASS, tint: "fig" } });
    const next = run(reset, { type: "newSpace" }, { type: "saveSpace" });
    expect(next.space).not.toBe(studio);
  });

  test("local glass edits stay local, including when switching mid-edit", () => {
    const base = run(stubState(), { type: "setGlass", glass: { blur: "thin", opacity: 65 } });
    const changed = run(base, { type: "customize", open: true, scope: "space" },
      { type: "setGlass", space: "home", glass: { tint: "sky", on: false, opacity: 99 } });
    expect(changed.customize).toEqual({ space: "home" });
    expect(spaceAppearance(changed).glass).toEqual({ blur: "thin", opacity: 95, tint: "sky", on: false });
    expect(changed.glass).toEqual(base.glass);
    expect(spaceAppearance(reduce(changed, { type: "customize", open: true })).glass).toEqual(base.glass);
    const away = reduce(changed, { type: "switchSpace", space: "work" });
    expect(away.customize).toBe(false);
    expect(spaceAppearance(away).glass).toEqual(base.glass);
    expect(reduce(away, { type: "setGlass", space: "home", glass: { opacity: 44 } })).toEqual(away);
  });

  test("a theme sets a Space's sidebar and accent together, and leaves with both", () => {
    const base = run(stubState(true), { type: "setGlass", glass: { macStyle: "frosted", opacity: 70 } });
    const worn = reload(reduce(base, { type: "wearTheme", theme: "orchid", space: "home" }));
    expect(spaceAppearance(worn)).toEqual({ accent: "jam", glass: { ...DEFAULT_GLASS, tint: "orchid", macStyle: "frosted", opacity: 70 } });
    expect(spaceAppearance(reduce(worn, { type: "switchSpace", space: "work" }))).toEqual(spaceAppearance(base));
    const off = reduce(worn, { type: "resetGlass", space: "home" });
    expect(spaceAppearance(off)).toEqual(spaceAppearance(base));
    // An accent picked since is the person's: it stays.
    const picked = run(worn, { type: "editSpace", space: "home" }, { type: "draft", change: { accent: "sky" } }, { type: "saveSpace" }, { type: "resetGlass", space: "home" });
    expect(spaceAppearance(picked)).toEqual({ accent: "sky", glass: base.glass });
  });

  test("a gradient of the person's own survives a relaunch; the next theme drops its direction and grain", () => {
    const own = reload(reduce(stubState(true), { type: "setGlass", space: "home", glass: { tint: "#112233", blend: ["jam"], angle: 400, grain: 33.4 } }));
    expect(spaceAppearance(own).glass).toEqual({ ...DEFAULT_GLASS, tint: "#112233", blend: ["jam"], angle: 40, grain: 33 });
    expect(spaceAppearance(reduce(own, { type: "wearTheme", theme: "ink", space: "home" })).glass).toEqual({ ...DEFAULT_GLASS, tint: "ink" });
  });

  test("the default wears a theme too, and Reset goes back to black and white", () => {
    const worn = reload(reduce(stubState(true), { type: "wearTheme", theme: "aurora" }));
    expect([worn.glass.tint, worn.prefs.accent]).toEqual(["aurora", "peppermint"]);
    const reset = reduce(worn, { type: "resetGlass" });
    expect([reset.glass, reset.prefs.accent]).toEqual([DEFAULT_GLASS, "pepper"]);
  });

  test("the command bar puts a theme on this Space, never on an agent's", () => {
    const state = run(stubState(true), { type: "openCommand", newTab: false }, { type: "query", text: "theme neon" });
    expect(commandItems(state, "mac").find((item) => item.label === "Sidebar theme: Neon")?.action).toEqual({ type: "wearTheme", theme: "neon", space: state.space });
  });

  test("colours stay legible across light, dark and glass", () => {
    for (const dark of [false, true]) {
      for (const tint of ["auto", "fig", "sky", "#767676", "#FFFFFF", "#000000"]) {
        for (const accent of ["#FFFFFF", "#000000", "#848484", "#F31D72", "pepper", "basil"]) {
          const look = glassLook({ ...DEFAULT_GLASS, tint }, dark, { available: true, drawing: true });
          for (const theme of [themeFor(dark, look, false, { accent }), themeFor(dark, undefined, false, { accent })]) {
            expect(contrast(theme.accent, "#FFFFFF")).toBeGreaterThanOrEqual(4.5);
            expect(contrast(theme.accentInk, theme.glassGround ?? theme.panel)).toBeGreaterThanOrEqual(4.5);
            expect(contrast(theme.accentInk, inkOnFill(theme.accentInk))).toBeGreaterThanOrEqual(4.5);
            expect(contrast(theme.accentControl, inkOnFill(theme.accentControl))).toBeGreaterThanOrEqual(4.5);
            expect(contrast(theme.accentControl, theme.glassGround ?? theme.panel)).toBeGreaterThanOrEqual(3);
          }
        }
      }
    }
  });
});

describe("folder icons", () => {
  test("a glyph belongs to its folder across rename, collapse and relaunch, and can be removed", () => {
    const base = reduce(stubState(true), { type: "newFolder", tabs: [] });
    const folder = currentSpace(base).folders[0]!.id;
    const edit = reduce(base, { type: "editFolderIcon", folder });
    expect(edit.overlay).toEqual({ kind: "folderIcon", folder });
    expect(snapshot(reduce(edit, { type: "closeOverlay" }))).toEqual(snapshot(base));
    const changed = reload(run(edit, { type: "setFolderIcon", folder, icon: "guitar" }, { type: "toggleFolder", folder },
      { type: "startRename", what: "folder", id: folder, x: 1, y: 1 }, { type: "renameText", text: "Music" }, { type: "saveRename" }));
    const another = reduce(changed, { type: "newFolder", tabs: [] });
    const [first, second] = currentSpace(another).folders;
    expect(first).toEqual({ id: folder, name: "Music", open: false, icon: "guitar" });
    expect(second?.id).not.toBe(folder);
    expect(second?.icon).toBeUndefined();
    const plain = reload(reduce(another, { type: "setFolderIcon", folder, icon: null }));
    expect(currentSpace(plain).folders[0]).toEqual({ id: folder, name: "Music", open: false });
  });

  test("malformed optional colours and icons never discard the folder or Space", () => {
    const folder = { id: "f2", name: "Docs", icon: "__proto__" };
    const space = { id: "home", name: "Home", color: "sky", folders: [folder], accent: "#00", glass: { tint: "bad" } };
    const restored = parseSavedSpaces({ spaces: [space] })?.spaces[0];
    expect(restored?.folders).toEqual([{ id: "f2", name: "Docs", open: true }]);
    expect(restored?.accent).toBeUndefined();
    expect(restored?.glass).toBeUndefined();
  });
});
