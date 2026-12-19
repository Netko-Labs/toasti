import { dirname, join, resolve } from "node:path";

// Bun compiles the shell into a virtual filesystem. The native processes
// still need real files, relative to Toasti.exe regardless of the launch cwd.
declare const TOASTI_PACKAGED: boolean;
export const packaged = typeof TOASTI_PACKAGED !== "undefined" && TOASTI_PACKAGED;
const browser = packaged ? dirname(process.execPath) : resolve(import.meta.dir, "..");
const root = resolve(browser, "../..");
export const assets = join(browser, "assets");
export const chromium = join(packaged ? browser : root, "chromium");
export const windowsBin = packaged ? browser : join(browser, "windows");

const windows = process.platform === "win32";
export const host = packaged
  ? join(browser, "mirin-metal-host.exe")
  : process.env.MIRIN_METAL_HOST ?? resolve(root, "../mirin-browser/crates/mirin-metal/target/release/mirin-metal-host" + (windows ? ".exe" : ""));
export const engineDir = packaged
  ? chromium
  : process.env.CHROMIUM_OUT ?? join(chromium, "src", "out", windows ? "WinPerf" : "Dev");
