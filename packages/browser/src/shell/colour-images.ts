/**
 * The colour picker's two gradients as SVG files Metal's `<Image>` draws (a
 * view has no gradient): the area for a hue (white to the hue across, then
 * to black down) and the hue strip. Each is written once into a folder of
 * this run's, removed when the shell exits, as `favicon-files.ts` does.
 */
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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

function written(name: string, svg: string): string | null {
  try {
    const path = join(runFolder(), name);
    if (!existsSync(path)) writeFileSync(path, svg);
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
