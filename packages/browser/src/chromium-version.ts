/** The Chromium Toasti is pinned to (`chromium/VERSION`), for Settings › About. */
import { readFileSync } from "node:fs";
import { packaged, resources } from "./paths.ts";
import { resolve } from "node:path";

/** `CHROMIUM_VERSION` from a `chromium/VERSION` file's text, or null. */
export function parseChromiumVersion(text: string): string | null {
  return /^CHROMIUM_VERSION=(\S+)$/m.exec(text)?.[1] ?? null;
}

/** The pinned version, read from the repository; "unknown" away from it. */
export function chromiumVersion(file: string = packaged ? resolve(resources, "VERSION") : resolve(import.meta.dir, "../../../chromium/VERSION")): string {
  try {
    return parseChromiumVersion(readFileSync(file, "utf8")) ?? "unknown";
  } catch {
    return "unknown";
  }
}
