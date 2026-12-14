import { describe, expect, test } from "bun:test";
import {
  BODY_CONTRAST,
  contrast,
  DEFAULT_GLASS,
  floatingLook,
  type GlassSettings,
  glassLook,
  INK,
  inkFor,
  MAX_OPACITY,
  MIN_OPACITY,
  MUTE_CONTRAST,
  mix,
  parseGlass,
  raisedOpacity,
  solidColor,
  surfaceColor,
  TINTS,
} from "../src/glass.ts";
import { keyAction } from "../src/shell/Shell.tsx";
import { commandItems } from "../src/state/commands.ts";
import { reduce } from "../src/state/reduce.ts";
import { stubState } from "../src/state/stub.ts";

const drawing = { available: true, drawing: true };
const key = (k: string) => ({ key: k, ctrl: false, meta: false, alt: false, shift: false, repeat: false });

describe("the ink on the glass", () => {
  // Every swatch, in Light and Dark, at both ends of the slider, frosted and solid,
  // on the sidebar and on the raised surfaces (the command bar, the panel).
  for (const tint of TINTS) {
    for (const dark of [false, true]) {
      test(`${tint.name} in ${dark ? "Dark" : "Light"} keeps body text at 4.5:1 and secondary at 3:1`, () => {
        for (const opacity of [MIN_OPACITY, MAX_OPACITY]) {
          const glass: GlassSettings = { ...DEFAULT_GLASS, tint: tint.id, opacity };
          const surfaces = [
            surfaceColor(glass, dark, true),
            surfaceColor(glass, dark, true, raisedOpacity(glass, dark)),
            surfaceColor(glass, dark, false),
          ];
          for (const surface of surfaces) {
            const ink = inkFor(surface);
            expect(contrast(ink.ink, surface)).toBeGreaterThanOrEqual(BODY_CONTRAST);
            expect(contrast(ink.mute, surface)).toBeGreaterThanOrEqual(MUTE_CONTRAST);
          }
        }
      });
    }
  }

  // Untinted (Dashi draws no tint of its own under the person's): the ink is read over the
  // compositor's tone of the backdrop, and holds over a black, a white and a mid backdrop.
  for (const tone of ["#000000", "#FFFFFF", "#7F7F7F", "#3D7AB0"]) {
    test(`untinted over ${tone}, every swatch and opacity keeps body text at 4.5:1 and secondary at 3:1`, () => {
      for (const tint of TINTS) {
        for (const dark of [false, true]) {
          for (const opacity of [MIN_OPACITY, 58, 62, MAX_OPACITY]) {
            const glass: GlassSettings = { ...DEFAULT_GLASS, tint: tint.id, opacity };
            for (const raised of [false, true]) {
              const host = { ...drawing, untinted: true, tone };
              const look = glassLook(glass, dark, host, raised);
              const used = raised ? raisedOpacity(glass, dark) : opacity;
              const surface = surfaceColor(glass, dark, true, used, tone);
              expect(contrast(look.ink.ink, surface)).toBeGreaterThanOrEqual(BODY_CONTRAST);
              expect(contrast(look.ink.mute, surface)).toBeGreaterThanOrEqual(MUTE_CONTRAST);
            }
          }
        }
      }
    });
  }

  test("picks by contrast, not by the theme", () => {
    const host = drawing;
    expect(glassLook({ ...DEFAULT_GLASS, tint: "night" }, false, host).ink.light).toBe(true);
    expect(glassLook({ ...DEFAULT_GLASS, tint: "flour" }, true, host).ink.light).toBe(false);
    expect(glassLook({ ...DEFAULT_GLASS, tint: "crust", opacity: 95 }, false, host).ink.light).toBe(true);
    expect(glassLook({ ...DEFAULT_GLASS, tint: "sky", opacity: 35 }, true, host).ink.light).toBe(true);
  });

  test("keeps the soft inks where they read, deepens them where they don't", () => {
    expect(inkFor("#F6F6F6")).toEqual({ light: false, ...INK.dark });
    expect(inkFor("#1D1D1F")).toEqual({ light: true, ...INK.light });
    // Sky at 95% over Light's backdrop: the dark ink can't keep 4.5:1, the light one can.
    const sky = surfaceColor({ ...DEFAULT_GLASS, tint: "sky", opacity: 95 }, false, true);
    expect(contrast(INK.dark.ink, sky)).toBeLessThan(BODY_CONTRAST);
    expect(inkFor(sky).light).toBe(true);
    expect(contrast(inkFor(sky).ink, sky)).toBeGreaterThanOrEqual(BODY_CONTRAST);
    // A mid surface neither soft ink reads on: deepened toward black.
    expect(contrast(INK.dark.mute, "#7A8594")).toBeLessThan(MUTE_CONTRAST);
    expect(contrast(inkFor("#7A8594").mute, "#7A8594")).toBeGreaterThanOrEqual(MUTE_CONTRAST);
  });
});

describe("the glass's look", () => {
  test("Auto is a Flour frost in Light and a Night one in Dark", () => {
    const light = glassLook(DEFAULT_GLASS, false, drawing);
    expect(light).toMatchObject({ material: "regular", tint: "#FAF9F694", ink: { light: false } });
    const dark = glassLook(DEFAULT_GLASS, true, drawing);
    expect(dark).toMatchObject({ material: "regular", tint: "#171B209E", ink: { light: true } });
    // Colored tints start at 40%.
    expect(glassLook({ ...DEFAULT_GLASS, tint: "peppermint" }, false, drawing).tint).toBe("#16706E66");
  });

  test("untinted where the compositor can: the same tint is the whole tint", () => {
    const host = { ...drawing, untinted: true, tone: "#000000" };
    const light = glassLook(DEFAULT_GLASS, false, host);
    expect(light).toMatchObject({ material: "regular", materialTint: false, tint: "#FAF9F694", ink: { light: false } });
    // A white frost over a black backdrop: the words are read over what it comes out as.
    expect(contrast(light.ink.mute, surfaceColor(DEFAULT_GLASS, false, true, 58, "#000000"))).toBeGreaterThanOrEqual(
      MUTE_CONTRAST,
    );
    expect(glassLook(DEFAULT_GLASS, true, host, true)).toMatchObject({ material: "thick", materialTint: false });
    // An older Dashi tints under it: no materialTint, and the ink keeps the stand-in, whatever the tone.
    const old = glassLook(DEFAULT_GLASS, false, { ...drawing, tone: "#000000" });
    expect(old.materialTint).toBeUndefined();
    expect(old.ink).toEqual(glassLook(DEFAULT_GLASS, false, drawing).ink);
    // Glass off: nothing asked.
    expect(glassLook({ ...DEFAULT_GLASS, on: false }, false, host).materialTint).toBeUndefined();
  });

  test("the blur picks the level; raised surfaces are thick and denser", () => {
    expect(glassLook({ ...DEFAULT_GLASS, blur: "thin" }, false, drawing).material).toBe("thin");
    expect(glassLook({ ...DEFAULT_GLASS, blur: "thin" }, false, drawing, true)).toMatchObject({
      material: "thick",
      tint: "#FAF9F6C2",
    });
    expect(raisedOpacity({ ...DEFAULT_GLASS, opacity: 90 }, false)).toBe(92);
  });

  test("off, or with no glass drawn, it is solid: neutrals as they are, colors mixed 35%", () => {
    const off = glassLook({ ...DEFAULT_GLASS, on: false }, false, drawing);
    expect(off).toMatchObject({ material: undefined, tint: null, solid: "#FAF9F6" });
    expect(solidColor(DEFAULT_GLASS, true)).toBe("#171B20");
    expect(solidColor({ ...DEFAULT_GLASS, tint: "jam" }, false)).toBe(mix("#B02F4E", "#E8E6E1", 0.35));
    // The host takes glass but the compositor isn't drawing yet: the level is asked, the solid shows.
    const waiting = glassLook({ ...DEFAULT_GLASS, tint: "night" }, false, { available: true, drawing: false });
    expect(waiting).toMatchObject({ material: "regular", tint: null, solid: "#171B20", ink: { light: true } });
    // A host without glass gets no material at all.
    expect(glassLook(DEFAULT_GLASS, false, { available: false, drawing: false }).material).toBeUndefined();
  });

  test("settings from a file: what is valid, defaults for the rest, opacity held to its range", () => {
    expect(parseGlass(null)).toEqual(DEFAULT_GLASS);
    expect(parseGlass({ on: false, tint: "jam", opacity: 120, blur: "thick" })).toEqual({
      on: false,
      tint: "jam",
      opacity: 95,
      blur: "thick",
    });
    expect(parseGlass({ on: "yes", tint: "pink", opacity: "50", blur: 3 })).toEqual(DEFAULT_GLASS);
    // Tints saved under Dashi's names load as Toasti's.
    expect(["white", "graphite", "mizu", "kombu", "ume", "broth"].map((tint) => parseGlass({ tint }).tint)).toEqual([
      "flour",
      "night",
      "sky",
      "peppermint",
      "jam",
      "crust",
    ]);
    expect(parseGlass({ opacity: 10 }).opacity).toBe(35);
  });
});

describe("customizing the glass", () => {
  test("a tint takes its own opacity; the slider is held to 35–95; Reset goes back", () => {
    let state = reduce(stubState(), { type: "setGlass", glass: { opacity: 80 } });
    expect(state.glass.opacity).toBe(80);
    state = reduce(state, { type: "setGlass", glass: { tint: "sky" } });
    expect(state.glass).toMatchObject({ tint: "sky", opacity: null });
    expect(reduce(state, { type: "setGlass", glass: { opacity: 99.6 } }).glass.opacity).toBe(95);
    expect(reduce(state, { type: "setGlass", glass: { opacity: 12 } }).glass.opacity).toBe(35);
    state = reduce(state, { type: "setGlass", glass: { on: false, blur: "thick" } });
    expect(state.glass).toEqual({ on: false, tint: "sky", opacity: null, blur: "thick" });
    expect(reduce(state, { type: "resetGlass" }).glass).toEqual(DEFAULT_GLASS);
  });

  test("the panel opens from the command bar, closes with Escape, and gives way to the command bar", () => {
    let state = reduce(stubState(), { type: "openCommand", newTab: false });
    state = reduce(state, { type: "query", text: "customize" });
    const item = commandItems(state, "dashi").find((entry) => entry.label === "Customize sidebar");
    expect(item?.action).toEqual({ type: "customize", open: true });
    state = reduce(state, item?.action ?? { type: "closeCommand" });
    expect(state).toMatchObject({ customize: true, command: null });
    expect(keyAction(state, "dashi", key("escape"))).toEqual({ type: "customize", open: false });
    expect(reduce(state, { type: "openCommand", newTab: false }).customize).toBe(false);
    expect(reduce(state, { type: "customize", open: false }).customize).toBe(false);
  });
});

describe("what floats over the page inside the window", () => {
  // The compositor can't blur the window's own content, so these are an opaque frost:
  // their words hold whatever the page shows under them.
  test("is no pane and an opaque frost: the tint at its opacity over the backdrop", () => {
    const host = { ...drawing, untinted: true, tone: "#121313" };
    const look = floatingLook({ ...DEFAULT_GLASS, tint: "night" }, true, host);
    expect(look).toMatchObject({ material: undefined, materialTint: undefined, tint: null });
    expect(look.solid).toBe(surfaceColor({ ...DEFAULT_GLASS, tint: "night" }, true, true, 62, "#121313"));
    expect(look.solid).toMatch(/^#[0-9A-F]{6}$/);
    // Off, or with no glass drawn, it is the solid color.
    expect(floatingLook({ ...DEFAULT_GLASS, on: false }, false, host).solid).toBe(solidColor(DEFAULT_GLASS, false));
    expect(floatingLook(DEFAULT_GLASS, false, { available: true, drawing: false }).solid).toBe(
      solidColor(DEFAULT_GLASS, false),
    );
  });

  for (const tone of [null, "#000000", "#FFFFFF", "#3D7AB0"]) {
    test(`over ${tone ?? "no tone"}, every swatch and opacity keeps body text at 4.5:1 and secondary at 3:1`, () => {
      for (const tint of TINTS) {
        for (const dark of [false, true]) {
          for (const opacity of [MIN_OPACITY, 58, MAX_OPACITY]) {
            for (const on of [true, false]) {
              for (const raised of [false, true]) {
                const glass: GlassSettings = { ...DEFAULT_GLASS, tint: tint.id, opacity, on };
                const look = floatingLook(glass, dark, { ...drawing, untinted: true, tone }, raised);
                expect(contrast(look.ink.ink, look.solid)).toBeGreaterThanOrEqual(BODY_CONTRAST);
                expect(contrast(look.ink.mute, look.solid)).toBeGreaterThanOrEqual(MUTE_CONTRAST);
              }
            }
          }
        }
      }
    });
  }
});
