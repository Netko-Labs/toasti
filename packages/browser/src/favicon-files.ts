/**
 * Chrome's favicons (the bridge's `favicon`, a `data:image/png;base64,…`
 * URL) as files Metal's `<Image>` can draw: mirin draws an image from a
 * path, so each distinct one is written once, named by its hash, into a
 * folder of this run's that is removed when the shell exits. A URL that
 * isn't an image's data gives null, and the globe is drawn instead.
 */
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const DATA_URL = /^data:image\/(png|jpeg|gif|webp|x-icon|vnd\.microsoft\.icon|bmp);base64,([A-Za-z0-9+/=]+)$/;
const EXTENSION: Record<string, string> = {
  png: "png",
  jpeg: "jpg",
  gif: "gif",
  webp: "webp",
  "x-icon": "ico",
  "vnd.microsoft.icon": "ico",
  bmp: "bmp",
};
/** A favicon is 16 to 32 px: anything this large isn't one. */
const MOST_BYTES = 256 * 1024;
/** Past this many, the paths are forgotten (the files stay until exit). */
const KEPT = 512;

let folder: string | null = null;
const paths = new Map<string, string | null>();

function runFolder(): string {
  if (folder === null) {
    folder = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "toasti-favicons."));
    const made = folder;
    process.on("exit", () => rmSync(made, { recursive: true, force: true }));
  }
  return folder;
}

/** The image's type and bytes in a data URL, or null for anything else. */
export function parseFaviconUrl(url: string): { extension: string; bytes: Uint8Array } | null {
  const match = DATA_URL.exec(url);
  if (!match) return null;
  const [, type, data] = match as unknown as [string, string, string];
  if (data.length > (MOST_BYTES * 4) / 3 + 4) return null;
  const bytes = Buffer.from(data, "base64");
  if (bytes.length === 0) return null;
  return { extension: EXTENSION[type] ?? "png", bytes };
}

/** The file that holds this favicon (written now if it isn't yet), or null when it isn't one. */
export function faviconFile(url: string, at: () => string = runFolder): string | null {
  const known = paths.get(url);
  if (known !== undefined) return known;
  const image = parseFaviconUrl(url);
  let path: string | null = null;
  if (image) {
    try {
      path = join(at(), `${Bun.hash(image.bytes).toString(16)}.${image.extension}`);
      if (!existsSync(path)) writeFileSync(path, image.bytes);
    } catch {
      path = null;
    }
  }
  if (paths.size >= KEPT) paths.clear();
  paths.set(url, path);
  return path;
}
