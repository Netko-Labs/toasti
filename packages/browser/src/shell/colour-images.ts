/**
 * Gradients as files Metal's `<Image>` draws (a view has none): the colour
 * picker's area for a hue (white to the hue across, then to black down) and
 * its hue strip, the sidebar's own gradient (`gradient.ts`) and the grain
 * over it. Each is written once into a folder of
 * this run's, removed when the shell exits, as `favicon-files.ts` does.
 */
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { gradientSvg } from "../gradient.ts";
import { hsvToRgb, toHex } from "../state/pickers.ts";

let folder: string | null = null;

function runFolder(): string {
  if (folder === null) {
    folder = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "toasti-colours."));
    const made = folder;
    process.on("exit", () => rmSync(made, { recursive: true, force: true }));
  }
  return folder;
}

function written(name: string, contents: string | (() => Uint8Array)): string | null {
  try {
    const path = join(runFolder(), name);
    if (!existsSync(path)) writeFileSync(path, typeof contents === "string" ? contents : contents());
    return path;
  } catch {
    return null;
  }
}

/** The area's SVG for a hue (whole degrees), at the size it is drawn. */
export function areaSvg(hue: number, width: number, height: number): string {
  const pure = toHex(hsvToRgb({ h: hue, s: 1, v: 1 }));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
<defs><linearGradient id="s" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="${pure}"/></linearGradient>
<linearGradient id="v" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#000000" stop-opacity="0"/><stop offset="1" stop-color="#000000"/></linearGradient></defs>
<rect width="${width}" height="${height}" fill="url(#s)"/><rect width="${width}" height="${height}" fill="url(#v)"/></svg>`;
}

/** The hue strip's SVG: red round the wheel back to red. */
export function hueSvg(width: number, height: number): string {
  const stops = [0, 60, 120, 180, 240, 300, 360]
    .map((h) => `<stop offset="${(h / 360).toFixed(4)}" stop-color="${toHex(hsvToRgb({ h: h % 360, s: 1, v: 1 }))}"/>`)
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
<defs><linearGradient id="h" x1="0" x2="1" y1="0" y2="0">${stops}</linearGradient></defs>
<rect width="${width}" height="${height}" fill="url(#h)"/></svg>`;
}

export function areaImage(hue: number, width: number, height: number): string | null {
  const h = Math.round(hue) % 360;
  return written(`area-${h}-${width}x${height}.svg`, areaSvg(h, width, height));
}

export function hueImage(width: number, height: number): string | null {
  return written(`hue-${width}x${height}.svg`, hueSvg(width, height));
}

/** A gradient changes too slowly to need the window's own pixels: one here is this many of them. */
const COARSE = 16;

/** The sidebar's gradient for a window `width` by `height`, its colours spread over `box` (`gradientSvg`). */
export function gradientImage(o: Parameters<typeof gradientSvg>[0], coarse = COARSE): string | null {
  const small = (px: number): number => Math.max(1, Math.ceil(px / coarse));
  // Whole coarse pixels, so dragging the sidebar's edge makes a new picture every 16 px, not every move.
  const box = { x: Math.round(o.box.x / coarse), width: Math.max(1, Math.round(o.box.width / coarse)) };
  const svg = gradientSvg({ ...o, width: small(o.width), height: small(o.height), box });
  return written(`glass-${Bun.hash(svg).toString(36)}.svg`, svg);
}

/** The grain's tile: pixels a side, drawn at half that so a Mac's screen shows each one. */
const GRAIN_PIXELS = 512;
export const GRAIN_TILE = GRAIN_PIXELS / 2;
/** How opaque a speck can be, of 255, at 100% grain. */
const SPECK = 72;

/** Black and white specks, as many of each, so the colour under them keeps its lightness. */
export function grainPng(size = GRAIN_PIXELS): Uint8Array {
  const rows = Buffer.alloc(size * (1 + size * 2));
  let seed = 0x9e3779b9;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      seed = Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x6d2b79f5;
      const noise = (seed ^ (seed >>> 13)) >>> 0;
      const at = y * (1 + size * 2) + 1 + x * 2;
      rows[at] = noise & 1 ? 255 : 0;
      rows[at + 1] = ((noise >>> 8) & 255) * (SPECK / 255);
    }
  }
  const chunk = (type: string, data: Uint8Array): Buffer => {
    const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const framed = Buffer.alloc(body.length + 8);
    framed.writeUInt32BE(data.length, 0);
    body.copy(framed, 4);
    framed.writeUInt32BE(Bun.hash.crc32(body), body.length + 4);
    return framed;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0);
  head.writeUInt32BE(size, 4);
  // 8 bits, grey with alpha.
  head.set([8, 4, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", head),
    chunk("IDAT", deflateSync(rows, { level: 1 })),
    chunk("IEND", new Uint8Array()),
  ]);
}

export const grainImage = (): string | null => written("grain.png", () => grainPng());
