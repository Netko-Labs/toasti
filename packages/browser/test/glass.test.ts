import { describe, expect, test } from "bun:test";
import {
  ACTIVE_BACKING,
  BODY_CONTRAST,
  contrast,
  DEFAULT_GLASS,
  floatingLook,
  frostOpacity,
  glassFloor,
  type GlassSettings,
  glassLook,
  type HostGlass,
  INK,
  inkFor,
  MAX_OPACITY,
  MIN_OPACITY,
  MUTE_CONTRAST,
  mix,
  opacityRange,
  PATTERN_CONTRAST,
  parseGlass,
  pickedOpacity,
  sharpBackdrop,
  solidColor,
  tintChoices,
  tintHex,
} from "../src/glass.ts";
import { PALETTE } from "../src/palette.ts";
import { keyAction } from "../src/shell/Shell.tsx";
import { commandItems } from "../src/state/commands.ts";
import { hsvToRgb, toHex } from "../src/state/pickers.ts";
import { reduce } from "../src/state/reduce.ts";
import { stubState } from "../src/state/stub.ts";
import { themeFor } from "../src/theme.ts";

const drawing = { available: true, drawing: true };
const key = (k: string) => ({ key: k, ctrl: false, meta: false, alt: false, shift: false, repeat: false });

/** A `#RRGGBBAA` laid over `under`: what is painted. */
const over = (rgba: string, under: string): string =>
  mix(rgba.slice(0, 7), under, Number.parseInt(rgba.slice(7, 9), 16) / 255);

/**
 * What can be behind the window, pixel by pixel: black and white (a dark
 * wallpaper, a white document; a sharp high-contrast pattern is both), a
 * saturated photo's colours, and greys between.
 */
const BACKDROPS = [
  "#000000",
  "#FFFFFF",
  "#FF0000",
  "#00FF00",
  "#0000FF",
  "#FFFF00",
  "#00FFFF",
  "#FF00FF",
  "#E0833D",
  "#25A39E",
  "#40506A",
  "#808080",
  "#C0C0C0",
  "#202020",
];

/** Any colour the panel can pick: every hue, saturation and brightness on a grid, the dots, and Flour and Night. */
const ANY_COLOUR = [
  "auto",
  ...PALETTE.map((entry) => entry.id),
  "#FAF9F6",
  "#171B20",
  ...[0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].flatMap((h) =>
    [0, 0.25, 0.5, 0.75, 1].flatMap((s) =>
      [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.9, 1].map((v) => toHex(hsvToRgb({ h, s, v })).toUpperCase()),
    ),
  ),
];

const HOSTS: HostGlass[] = [
  // Drawing, no tone ever said (the owner's laptop, 2026-12-15): the blur isn't confirmed.
  { ...drawing, untinted: false, tone: null },
  { ...drawing, untinted: true, tone: null },
  // A compositor that says the blurred backdrop's tone.
  { ...drawing, untinted: true, tone: "#000000" },
  { ...drawing, untinted: true, tone: "#FFFFFF" },
  { ...drawing, untinted: true, tone: "#3D7AB0" },
  { ...drawing, untinted: false, tone: "#E0833D" },
];

describe("words on the sidebar's glass read on any backdrop", () => {
  // The property: whatever colour, opacity, blur, theme and host, every word drawn on the
  // frost keeps 4.5:1, secondary text included, over each backdrop, on a row and on the selected
  // row's fill; and where the blur isn't confirmed, the backdrop's own edges stay under 2:1.
  test("any colour, any opacity, light and dark, with and without tone", () => {
    let checked = 0;
    for (const tint of ANY_COLOUR) {
      for (const dark of [false, true]) {
        for (const host of HOSTS) {
          for (let opacity = MIN_OPACITY; opacity <= MAX_OPACITY; opacity += 5) {
            const glass: GlassSettings = { ...DEFAULT_GLASS, tint, opacity, blur: opacity % 2 ? "thin" : "thick" };
            const look = glassLook(glass, dark, host);
            const theme = themeFor(dark, look);
            const pane = look.tint;
            if (pane === null) throw new Error("drawing glass has a tint");
            for (const backdrop of BACKDROPS) {
              const surface = over(pane, backdrop);
              const row = over(theme.active, surface);
              const body = contrast(look.ink.ink, surface);
              const mute = contrast(look.ink.mute, surface);
              const selected = contrast(theme.activeInk, row);
              if (body < BODY_CONTRAST || mute < MUTE_CONTRAST || selected < BODY_CONTRAST) {
                throw new Error(`${tint} at ${opacity}% (${dark ? "Dark" : "Light"}, tone ${host.tone}) over ${backdrop}: ${body.toFixed(2)} / ${mute.toFixed(2)} / selected ${selected.toFixed(2)}`);
              }
              checked++;
            }
            if (sharpBackdrop(host)) {
              const edges = contrast(over(pane, "#000000"), over(pane, "#FFFFFF"));
              expect(edges).toBeLessThanOrEqual(PATTERN_CONTRAST + 0.05);
            }
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(500_000);
  });

  test("solid, and on the surfaces that float over the page, every colour keeps its words", () => {
    for (const tint of ANY_COLOUR) {
      for (const dark of [false, true]) {
        for (const opacity of [MIN_OPACITY, 60, MAX_OPACITY]) {
          const glass: GlassSettings = { ...DEFAULT_GLASS, tint, opacity };
          const looks = [
            glassLook({ ...glass, on: false }, dark, drawing),
            glassLook(glass, dark, { available: true, drawing: false }),
            floatingLook(glass, dark, { ...drawing, untinted: true, tone: "#000000" }),
            floatingLook(glass, dark, { ...drawing, tone: null }),
          ];
          for (const look of looks) {
            expect(contrast(look.ink.ink, look.solid)).toBeGreaterThanOrEqual(BODY_CONTRAST);
            expect(contrast(look.ink.mute, look.solid)).toBeGreaterThanOrEqual(MUTE_CONTRAST);
          }
        }
      }
    }
  });

  // What the worst case costs in transparency: the lowest opacity each colour draws at (docs/research-glass.md).
  test("the floors: Toasti's colours from 58%, Auto from 48% by day and 59% after dark, denser unblurred", () => {
    const floors = Object.fromEntries(PALETTE.map(({ id, tint }) => [id, [glassFloor(tint.light, false), glassFloor(tint.dark, false)]]));
    expect(floors).toEqual({
      sky: [85, 83], peppermint: [63, 90], basil: [63, 90], avocado: [58, 91], tangerine: [71, 94],
      marmalade: [93, 84], jam: [88, 81], fig: [90, 81], crust: [82, 81], pepper: [69, 79],
    });
    const day = tintHex("auto", false);
    const night = tintHex("auto", true);
    expect([glassFloor(day, false), glassFloor(day, true)]).toEqual([48, 73]);
    expect([glassFloor(night, false), glassFloor(night, true)]).toEqual([59, 80]);
    // A colour between light and dark words reads only when nearly solid.
    expect(glassFloor("#777777", false)).toBe(98);
    // Slate at 42% draws at its 81% floor when blur is unconfirmed.
    const owner = parseGlass({ on: true, tint: "crust", opacity: 42 });
    expect(owner).toEqual({ on: true, tint: "crust", opacity: 42, blur: "regular" });
    expect(frostOpacity(owner, true, true)).toBe(81);
    expect(glassLook(owner, true, drawing).tint).toBe("#4540E5CF");
    expect(opacityRange(owner, true, true)).toEqual({ min: 81, max: 95 });
    expect(opacityRange({ ...DEFAULT_GLASS, tint: "#777777" }, false, false)).toEqual({ min: 98, max: 98 });
  });

  test("the blur is confirmed only by a compositor that says the backdrop's tone", () => {
    expect(sharpBackdrop({ ...drawing, tone: null })).toBe(true);
    expect(sharpBackdrop({ ...drawing, tone: "#123456" })).toBe(false);
    expect(sharpBackdrop({ available: true, drawing: false, tone: "#123456" })).toBe(true);
    const thin: GlassSettings = { ...DEFAULT_GLASS, opacity: MIN_OPACITY };
    expect([frostOpacity(thin, true, false), frostOpacity(thin, true, true)]).toEqual([59, 80]);
    expect([frostOpacity(thin, false, false), frostOpacity(thin, false, true)]).toEqual([48, 73]);
  });

  test("where the selected row's white lift would break light words, it takes a darker backing", () => {
    const look = glassLook({ ...DEFAULT_GLASS, tint: "sky" }, false, { ...drawing, tone: "#FFFFFF" });
    expect(look.ink.light).toBe(true);
    expect(look.backing).toBe(true);
    expect(themeFor(false, look).active).toBe(ACTIVE_BACKING);
    // Night after dark keeps the lift.
    expect(glassLook(DEFAULT_GLASS, true, drawing).backing).toBeUndefined();
  });

  test("keeps the soft inks where they read, deepens them where they don't", () => {
    expect(inkFor("#F6F6F6")).toEqual({ light: false, ...INK.dark });
    expect(inkFor("#1D1D1F")).toEqual({ light: true, ...INK.light });
    // A mid surface neither soft ink reads on: deepened toward black.
    expect(contrast(INK.dark.mute, "#7A8594")).toBeLessThan(MUTE_CONTRAST);
    expect(contrast(inkFor("#7A8594").mute, "#7A8594")).toBeGreaterThanOrEqual(MUTE_CONTRAST);
  });
});

describe("the glass's look", () => {
  test("Liquid Glass selects a root veil only when supported and enabled", () => {
    const host = { available: true, drawing: true, untinted: true, liquid: true };
    expect(glassLook(DEFAULT_GLASS, true, host).material).toBe("veil");
    expect(glassLook({ ...DEFAULT_GLASS, macStyle: "frosted" }, true, host).material).toBe("regular");
    expect(glassLook({ ...DEFAULT_GLASS, macStyle: "liquid", blur: "thick" }, true, { ...host, liquid: false }).material).toBe("thick");
    expect(glassLook({ ...DEFAULT_GLASS, on: false }, true, host).material).toBeUndefined();
    expect(glassLook(DEFAULT_GLASS, false, { ...host, drawing: false }).tint).toBeNull();
    expect(parseGlass({ ...DEFAULT_GLASS, macStyle: "unknown" })).toEqual(DEFAULT_GLASS);
  });

  test("Auto is neutral in Light and Dark, at least at their floors", () => {
    const blurred = { ...drawing, tone: "#808080" };
    expect(glassLook(DEFAULT_GLASS, false, blurred)).toMatchObject({ material: "regular", tint: "#F7F7F7EB", ink: { light: false } });
    expect(glassLook(DEFAULT_GLASS, true, blurred)).toMatchObject({ material: "regular", tint: "#151515D9", ink: { light: true, ink: INK.light.ink } });
    // Secondary text stays quieter than a title.
    const { ink, mute } = glassLook(DEFAULT_GLASS, true, blurred).ink;
    expect(contrast(ink, mute)).toBeGreaterThan(1.4);
    // Unconfirmed blur: the thinnest setting is denser.
    expect(glassLook({ ...DEFAULT_GLASS, opacity: MIN_OPACITY }, false, drawing).tint).toBe("#F7F7F7BA");
    // Colours start dense enough to stay themselves over a dark desktop.
    expect(pickedOpacity({ ...DEFAULT_GLASS, tint: "peppermint" }, false)).toBe(92);
    expect(glassLook({ ...DEFAULT_GLASS, tint: "peppermint" }, false, drawing).tint).toBe("#00D2C5EB");
    // Any HEX, as picked.
    expect(tintHex("#7a3f8f", false)).toBe("#7A3F8F");
    expect(glassLook({ ...DEFAULT_GLASS, tint: "#7A3F8F" }, true, drawing).tint?.slice(0, 7)).toBe("#7A3F8F");
  });

  test("untinted where the compositor can: the same tint is the whole tint", () => {
    const host = { ...drawing, untinted: true, tone: "#000000" };
    expect(glassLook(DEFAULT_GLASS, false, host)).toMatchObject({ material: "regular", materialTint: false, tint: "#F7F7F7EB" });
    expect(glassLook({ ...DEFAULT_GLASS, blur: "thick" }, true, host)).toMatchObject({ material: "thick", materialTint: false });
    // An older Dashi tints under it: no materialTint.
    expect(glassLook(DEFAULT_GLASS, false, { ...drawing, tone: "#000000" }).materialTint).toBeUndefined();
    // Glass off: nothing asked.
    expect(glassLook({ ...DEFAULT_GLASS, on: false }, false, host).materialTint).toBeUndefined();
  });

  test("the blur level does not change the tint", () => {
    const blurred = { ...drawing, tone: "#808080" };
    expect(glassLook({ ...DEFAULT_GLASS, blur: "thin" }, false, blurred).material).toBe("thin");
    expect(glassLook({ ...DEFAULT_GLASS, blur: "thick" }, false, blurred)).toMatchObject({ material: "thick", tint: "#F7F7F7EB" });
  });

  test("off, or with no glass drawn, it is solid, in the colour picked", () => {
    const off = glassLook({ ...DEFAULT_GLASS, on: false }, false, drawing);
    expect(off).toMatchObject({ material: undefined, tint: null, solid: "#F7F7F7" });
    expect(solidColor({ ...DEFAULT_GLASS, tint: "jam" }, false)).toBe(tintHex("jam", false));
    expect(solidColor({ ...DEFAULT_GLASS, tint: "#171B20" }, false)).toBe("#171B20");
    // The host takes glass but the compositor isn't drawing yet: the level is asked, the solid shows.
    const waiting = glassLook({ ...DEFAULT_GLASS, tint: "#171B20" }, false, { available: true, drawing: false });
    expect(waiting).toMatchObject({ material: "regular", tint: null, solid: "#171B20", ink: { light: true } });
    // A host without glass gets no material at all.
    expect(glassLook(DEFAULT_GLASS, false, { available: false, drawing: false }).material).toBeUndefined();
  });

  test("settings from a file: what is valid, defaults for the rest; old names and any HEX load", () => {
    expect(parseGlass(null)).toEqual(DEFAULT_GLASS);
    expect(parseGlass({ on: false, tint: "jam", opacity: 120, blur: "thick" })).toEqual({ on: false, tint: "jam", opacity: 95, blur: "thick" });
    expect(parseGlass({ on: "yes", tint: "pink", opacity: "50", blur: 3 })).toEqual(DEFAULT_GLASS);
    // Toasti's first seven names and Dashi's load as today's colours.
    expect(
      ["flour", "night", "sky", "peppermint", "jam", "crust", "white", "graphite", "mizu", "kombu", "ume", "broth"].map((tint) => parseGlass({ tint }).tint),
    ).toEqual(["#FAF9F6", "#171B20", "sky", "peppermint", "jam", "crust", "#FAF9F6", "#171B20", "sky", "peppermint", "jam", "crust"]);
    // The picker and compositor agree, independent of the button or text shade.
    for (const dark of [false, true]) {
      const choices = tintChoices(dark);
      for (const entry of PALETTE) {
        const shade = dark ? entry.tint.dark : entry.tint.light;
        expect(choices.find((dot) => dot.id === entry.id)?.hex).toBe(shade);
        expect(tintHex(entry.id, dark)).toBe(shade);
        expect(shade).not.toBe(entry.light);
      }
    }
    expect(parseGlass({ tint: "#7a3f8f" }).tint).toBe("#7A3F8F");
    expect(parseGlass({ tint: "#7a3f8" }).tint).toBe("auto");
    expect(parseGlass({ opacity: 10 }).opacity).toBe(35);
  });
});

describe("customizing the glass", () => {
  test("any colour keeps the opacity set; the slider is held to 35–95; Reset goes back", () => {
    let state = reduce(stubState(), { type: "setGlass", glass: { opacity: 80 } });
    expect(state.glass.opacity).toBe(80);
    state = reduce(state, { type: "setGlass", glass: { tint: "#7A3F8F" } });
    expect(state.glass).toMatchObject({ tint: "#7A3F8F", opacity: 80 });
    expect(reduce(state, { type: "setGlass", glass: { opacity: 99.6 } }).glass.opacity).toBe(95);
    expect(reduce(state, { type: "setGlass", glass: { opacity: 12 } }).glass.opacity).toBe(35);
    state = reduce(state, { type: "setGlass", glass: { on: false, blur: "thick" } });
    expect(state.glass).toEqual({ on: false, tint: "#7A3F8F", opacity: 80, blur: "thick" });
    expect(reduce(state, { type: "resetGlass" }).glass).toEqual(DEFAULT_GLASS);
  });

  test("the panel opens from the command bar, closes with Escape, and gives way to the command bar", () => {
    let state = reduce(stubState(), { type: "openCommand", newTab: false });
    state = reduce(state, { type: "query", text: "sidebar colour" });
    const item = commandItems(state, "dashi").find((entry) => entry.label === "Sidebar colour");
    expect(item?.action).toEqual({ type: "customize", open: true, scope: "space" });
    state = reduce(state, item?.action ?? { type: "closeCommand" });
    expect(state).toMatchObject({ customize: { space: state.space }, command: null });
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
    const look = floatingLook({ ...DEFAULT_GLASS, tint: "#171B20" }, true, host);
    expect(look).toMatchObject({ material: undefined, materialTint: undefined, tint: null });
    expect(look.solid).toBe(mix("#171B20", "#121313", 0.85));
    expect(look.solid).toMatch(/^#[0-9A-F]{6}$/);
    // Off, or with no glass drawn, it is the solid color.
    expect(floatingLook({ ...DEFAULT_GLASS, on: false }, false, host).solid).toBe(solidColor(DEFAULT_GLASS, false));
    expect(floatingLook(DEFAULT_GLASS, false, { available: true, drawing: false }).solid).toBe(
      solidColor(DEFAULT_GLASS, false),
    );
  });

  for (const tone of [null, "#000000", "#FFFFFF", "#3D7AB0"]) {
    test(`over ${tone ?? "no tone"}, every swatch and opacity keeps every word at 4.5:1`, () => {
      for (const tint of ["auto", ...PALETTE.map((entry) => entry.id)]) {
        for (const dark of [false, true]) {
          for (const opacity of [MIN_OPACITY, 58, MAX_OPACITY]) {
            for (const on of [true, false]) {
              const glass: GlassSettings = { ...DEFAULT_GLASS, tint, opacity, on };
              const look = floatingLook(glass, dark, { ...drawing, untinted: true, tone });
              expect(contrast(look.ink.ink, look.solid)).toBeGreaterThanOrEqual(BODY_CONTRAST);
              expect(contrast(look.ink.mute, look.solid)).toBeGreaterThanOrEqual(MUTE_CONTRAST);
            }
          }
        }
      }
    });
  }
});
