/**
 * Gradients on the sidebar: two or three colours mixed in OKLab (a straight mix of sRGB goes grey
 * halfway between far hues), and moved lighter or darker where no one ink would read on all of
 * them. Metal has no gradient fill, so the shell draws them as pictures (`shell/colour-images.ts`).
 */
import { contrast } from "./colour.ts";

type Lab = readonly [number, number, number];

const toLinear = (v: number): number => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const fromLinear = (v: number): number => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

function labOf(hex: string): Lab {
  const [r, g, b] = [1, 3, 5].map((at) => toLinear(Number.parseInt(hex.slice(at, at + 2), 16) / 255)) as [number, number, number];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function hexOf([L, a, b]: Lab): string {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const rgb = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  return `#${rgb
    .map((v) => Math.round(Math.min(1, Math.max(0, fromLinear(Math.min(1, Math.max(0, v))))) * 255).toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase()}`;
}

/** From `a` (0) to `b` (1), through OKLab. */
export function blendMix(a: string, b: string, at: number): string {
  const x = labOf(a);
  const y = labOf(b);
  return hexOf([x[0] + (y[0] - x[0]) * at, x[1] + (y[1] - x[1]) * at, x[2] + (y[2] - x[2]) * at]);
}

/** Hues a colour is never suggested in, degrees in OKLab: browns, oranges gone muddy and yellows. */
const MUDDY = { from: 45, to: 130 };
const BLUE = 255;

/** A neighbour of `hex` to mix it with: as light, a step round the wheel; a grey's is blue. */
export function neighbour(hex: string): string {
  const [L, a, b] = labOf(hex);
  const chroma = Math.hypot(a, b);
  const from = (Math.atan2(b, a) * 180) / Math.PI;
  const turned = [from + 50, from - 50, from + 100].map((hue) => ((hue % 360) + 360) % 360);
  const hue = chroma < 0.03 ? BLUE : (turned.find((to) => to < MUDDY.from || to > MUDDY.to) ?? BLUE);
  const reach = Math.max(0.09, chroma);
  const turn = (hue * Math.PI) / 180;
  return hexOf([L, reach * Math.cos(turn), reach * Math.sin(turn)]);
}

/** Between each two stops, how many steps are drawn and judged. */
const STEPS = 6;

/** About how many times taller than wide a sidebar is. */
const SIDEBAR_SHAPE = 3;

/** Every colour the gradient passes through, ends included: what its words are judged on, and what is drawn. */
export function blendSamples(stops: readonly string[]): string[] {
  const [first, ...rest] = stops;
  if (first === undefined) return [];
  let from = first;
  return [
    first,
    ...rest.flatMap((to) => {
      const steps = Array.from({ length: STEPS }, (_, i) => (i === STEPS - 1 ? to : blendMix(from, to, (i + 1) / STEPS)));
      from = to;
      return steps;
    }),
  ];
}

/** The shade a gradient down a tall sidebar has at its foot, where the Space switcher sits. */
export function footShade(stops: readonly string[], angle: number): string {
  const samples = blendSamples(stops);
  const turn = (angle * Math.PI) / 180;
  const down = -Math.cos(turn) * SIDEBAR_SHAPE;
  const at = 0.5 + down / (2 * (Math.abs(Math.sin(turn)) + Math.abs(down)));
  return samples[Math.round(at * (samples.length - 1))] ?? "#000000";
}

/** Black or white keeps this on every adjusted stop: past 4.5, so some of the glass can still show. */
const STOP_CONTRAST = 5.2;

/** A stop moved toward the side `ink` reads on, only as far as it must, its hue kept. */
function readableStop(hex: string, ink: "#FFFFFF" | "#000000"): { hex: string; moved: number } {
  const [L, a, b] = labOf(hex);
  for (let step = 0; step <= 50; step++) {
    const moved = step / 50;
    const next = ink === "#FFFFFF" ? L * (1 - moved) : L + (1 - L) * moved;
    const fade = ink === "#FFFFFF" ? 1 - moved * 0.4 : 1 - moved;
    const tried = step === 0 ? hex : hexOf([next, a * fade, b * fade]);
    if (contrast(ink, tried) >= STOP_CONTRAST) return { hex: tried, moved: Math.abs(next - L) };
  }
  return { hex: ink === "#FFFFFF" ? "#000000" : "#FFFFFF", moved: 1 };
}

/** How much further the stops may move for light words than for dark ones: strong colours read better under white. */
const LIGHT_LEAN = 2;

/**
 * The stops as drawn. One colour stays as picked: black or white always reads on it. Of several,
 * a pale and a deep one would each ask for the other's ink, so all of them move to whichever side
 * is nearer.
 */
export function readableStops(stops: readonly string[]): string[] {
  if (stops.length < 2) return [...stops];
  const underLight = stops.map((hex) => readableStop(hex, "#FFFFFF"));
  const underDark = stops.map((hex) => readableStop(hex, "#000000"));
  const cost = (list: typeof underLight): number => list.reduce((sum, stop) => sum + stop.moved, 0);
  return (cost(underLight) < cost(underDark) * LIGHT_LEAN ? underLight : underDark).map((stop) => stop.hex);
}

/** The gradient as a picture `width` by `height`, its colours spread over `box` (the sidebar) and held past it. */
export function gradientSvg(o: {
  stops: readonly string[];
  /** Degrees, as CSS says them: 180 runs from the top down, 90 from left to right. */
  angle: number;
  width: number;
  height: number;
  box: { x: number; width: number };
}): string {
  const samples = blendSamples(o.stops);
  const turn = (o.angle * Math.PI) / 180;
  const [dx, dy] = [Math.sin(turn), -Math.cos(turn)];
  const half = (Math.abs(o.box.width * dx) + Math.abs(o.height * dy)) / 2;
  const [cx, cy] = [o.box.x + o.box.width / 2, o.height / 2];
  const at = (sign: number, c: number, d: number): string => (c + sign * d * half).toFixed(2);
  const stops = samples.map((hex, i) => `<stop offset="${(i / Math.max(1, samples.length - 1)).toFixed(4)}" stop-color="${hex}"/>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${o.width}" height="${o.height}" viewBox="0 0 ${o.width} ${o.height}">
<defs><linearGradient id="g" gradientUnits="userSpaceOnUse" x1="${at(-1, cx, dx)}" y1="${at(-1, cy, dy)}" x2="${at(1, cx, dx)}" y2="${at(1, cy, dy)}">${stops}</linearGradient></defs>
<rect width="${o.width}" height="${o.height}" fill="url(#g)"/></svg>`;
}
