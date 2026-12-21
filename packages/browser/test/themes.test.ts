import { describe, expect, test } from "bun:test";
import {
  BODY_CONTRAST,
  contrast,
  DEFAULT_GLASS,
  floatingLook,
  type GlassLook,
  type GlassSettings,
  glassLook,
  inkFor,
  MAX_OPACITY,
  MIN_OPACITY,
  MUTE_CONTRAST,
  mix,
  parseGlass,
  pickedPaint,
  tintName,
} from "../src/glass.ts";
import { blendMix, blendSamples, gradientSvg, readableStops } from "../src/gradient.ts";
import { PALETTE } from "../src/palette.ts";
import { grainPng } from "../src/shell/colour-images.ts";
import { type Hsv, parseHex, rgbToHsv } from "../src/state/pickers.ts";
import { THEMES, themeOf } from "../src/themes.ts";
import { themeFor } from "../src/theme.ts";

const drawing = { available: true, drawing: true, untinted: true };
const over = (rgba: string, under: string): string => mix(rgba.slice(0, 7), under, Number.parseInt(rgba.slice(7, 9), 16) / 255);

const hsv = (hex: string): Hsv => {
  const rgb = parseHex(hex);
  if (rgb === null) throw new Error(`${hex} is no colour`);
  return rgbToHsv(rgb);
};

/** Every shade of the gradient as painted over `under`, and the words on it, on a row and on the selected row. */
function expectWords(look: GlassLook, dark: boolean, under: string, what: string): void {
  const { stops, opacity } = look.paint ?? { stops: [look.solid], opacity: look.tint === null ? 1 : Number.parseInt(look.tint.slice(7), 16) / 255 };
  const theme = themeFor(dark, look);
  for (const shade of blendSamples(stops)) {
    const surface = mix(shade, under, Math.round(opacity * 255) / 255);
    const worst = Math.min(contrast(look.ink.ink, surface), contrast(theme.activeInk, over(theme.active, surface)));
    if (worst < BODY_CONTRAST || contrast(look.ink.mute, surface) < MUTE_CONTRAST) throw new Error(`${what} on ${surface}: ${worst.toFixed(2)} / ${contrast(look.ink.mute, surface).toFixed(2)}`);
  }
}

const COLOURS = ["#FFFFFF", "#000000", "#808080", "#0055F0", "#FFB3C4", "#00D2C5", "#7A0038", "#FF7A00", "#12141F"];
const BLENDS: GlassSettings[] = COLOURS.flatMap((tint) =>
  COLOURS.filter((next) => next !== tint).flatMap((next, i) => [
    { ...DEFAULT_GLASS, tint, blend: [next] },
    { ...DEFAULT_GLASS, tint, blend: [next, COLOURS[(i * 5) % COLOURS.length] ?? next] },
  ]),
);

describe("words on a gradient", () => {
  const looks: [string, GlassSettings][] = [
    ...THEMES.map((theme): [string, GlassSettings] => [theme.id, { ...DEFAULT_GLASS, tint: theme.id }]),
    ...BLENDS.map((glass): [string, GlassSettings] => [[glass.tint, ...(glass.blend ?? [])].join(" "), glass]),
  ];

  test("every theme and any two or three colours read on every shade, frosted, solid and floating", () => {
    for (const [name, picked] of looks) {
      for (const dark of [false, true]) {
        for (const opacity of [null, MIN_OPACITY, MAX_OPACITY]) {
          const glass = { ...picked, opacity };
          for (const tone of [null, "#3D7AB0"]) {
            for (const under of ["#000000", "#FFFFFF", "#808080"]) expectWords(glassLook(glass, dark, { ...drawing, tone }), dark, under, name);
            expectWords(floatingLook(glass, dark, { ...drawing, tone }), dark, "#808080", `${name}, floating`);
          }
          expectWords(glassLook({ ...glass, on: false }, dark, drawing), dark, "#808080", `${name}, solid`);
        }
      }
    }
  });

  test("a theme's own colours are drawn as designed; only clashing stops move", () => {
    for (const theme of THEMES) {
      for (const dark of [false, true]) {
        const stops = theme[dark ? "dark" : "light"];
        expect(readableStops(stops)).toEqual([...stops]);
      }
    }
    expect(readableStops(["#FFFFFF", "#000000"])).not.toEqual(["#FFFFFF", "#000000"]);
    expect(readableStops(["#808080"])).toEqual(["#808080"]);
    // Two strong colours take white words, pastels black ones.
    expect(inkFor(blendSamples(readableStops(["#0A5CFF", "#FF2E87"]))).light).toBe(true);
    expect(inkFor(blendSamples(readableStops(["#C4F1FF", "#FF2E87"]))).light).toBe(false);
  });
});

describe("the themes", () => {
  test("no yellow, no brown, and an accent from the palette", () => {
    for (const theme of THEMES) {
      expect(PALETTE.some((entry) => entry.id === theme.accent)).toBe(true);
      expect(PALETTE.some((entry) => entry.id === theme.id)).toBe(false);
      for (const hex of [...blendSamples(theme.light), ...blendSamples(theme.dark)]) {
        const { h, s, v } = hsv(hex);
        const isWarm = h >= 18 && h <= 75 && s * v > 0.12;
        if (isWarm) throw new Error(`${theme.id}: ${hex} is yellow or brown`);
      }
    }
  });

  test("a glass wears one by its id, by day and after dark, with its own direction and grain", () => {
    const aurora = themeOf("aurora");
    const glass = parseGlass({ on: true, tint: "aurora" });
    expect(tintName(glass.tint)).toBe("Aurora");
    expect(pickedPaint(glass, false)).toEqual({ stops: [...(aurora?.light ?? [])], angle: 170, grain: 20 });
    expect(pickedPaint({ ...glass, angle: 90, grain: 0 }, true)).toEqual({ stops: [...(aurora?.dark ?? [])], angle: 90, grain: 0 });
    expect(glassLook(glass, true, drawing).paint?.stops).toHaveLength(3);
    expect(glassLook(DEFAULT_GLASS, true, drawing).paint).toBeUndefined();
  });

  test("a gradient from the settings file: at most three colours, whole degrees, grain in percent", () => {
    expect(parseGlass({ tint: "#112233", blend: ["#ff0000", "jam", "#00FF00"], angle: -90.4, grain: 140 })).toMatchObject({
      tint: "#112233", blend: ["#FF0000", "jam"], angle: 270, grain: 100,
    });
    expect(parseGlass({ tint: "sky", blend: ["nope", "auto", "neon", 3], angle: "up", grain: Number.NaN })).toEqual({ ...DEFAULT_GLASS, tint: "sky" });
    // A theme has its own colours.
    expect(parseGlass({ tint: "dusk", blend: ["#FF0000"] }).blend).toBeUndefined();
  });
});

describe("drawing a gradient", () => {
  test("mixes in OKLab: ends as picked, no grey halfway between far hues", () => {
    expect(blendMix("#0055F0", "#D10062", 0)).toBe("#0055F0");
    expect(blendMix("#0055F0", "#D10062", 1)).toBe("#D10062");
    expect(hsv(blendMix("#0055F0", "#D10062", 0.5)).s).toBeGreaterThan(0.45);
  });

  test("runs down the sidebar at 180° and across it at 90°, wherever the sidebar is", () => {
    const svg = (angle: number) => gradientSvg({ stops: ["#FFFFFF", "#000000"], angle, width: 80, height: 50, box: { x: 60, width: 20 } });
    expect(svg(180)).toContain('x1="70.00" y1="0.00" x2="70.00" y2="50.00"');
    expect(svg(90)).toContain('x1="60.00" y1="25.00" x2="80.00" y2="25.00"');
  });

  test("the grain is a PNG that says the same every time", () => {
    const png = grainPng();
    expect([...png.slice(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
    expect(Bun.hash(png)).toBe(Bun.hash(grainPng()));
  });
});
