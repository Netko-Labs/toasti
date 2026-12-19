/** The Chromium Toasti is pinned to (`chromium/VERSION`), for Settings › About. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "./resources.ts";

/** `CHROMIUM_VERSION` from a `chromium/VERSION` file's text, or null. */
export function parseChromiumVersion(text: string): string | null {
  return /^CHROMIUM_VERSION=(\S+)$/m.exec(text)?.[1] ?? null;
}

/** The pinned version, also shipped next to the packaged engine. */
export function chromiumVersion(file: string = resolve(chromium, "VERSION")): string {
  try {
    return parseChromiumVersion(readFileSync(file, "utf8")) ?? "unknown";
  } catch {
    return "unknown";
  }
}
