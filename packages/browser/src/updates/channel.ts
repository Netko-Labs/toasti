/** Where Toasti's updates come from, and which release this copy is (docs/updates.md). */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { packaged, resources } from "../paths.ts";

export const APP_ID = "dev.netko.toasti";
/** The public half of the key in the release Mac's Keychain (`scripts/release-mac`). */
export const UPDATE_KEY = "90X/AcI9oQ+ainsXCs0DHMIKwE4vCvORxbQstacycK0=";
export const CHANNEL = `https://updates.toasti.dev/${process.platform}-${process.arch}`;
/** The whole app, unpacked. Chromium alone is about 350 MB. */
export const MAX_BYTES = 1024 ** 3;

/** The number `scripts/release-mac` puts in the bundle, or null for any other build. */
export function installedRelease(file: string | null = packaged ? resolve(resources, "RELEASE") : null): number | null {
  if (file === null) return null;
  try {
    const text = readFileSync(file, "utf8").trim();
    return /^[1-9]\d{0,8}$/.test(text) ? Number(text) : null;
  } catch {
    return null;
  }
}
