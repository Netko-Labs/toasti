/**
 * Toasti's shell, the M2 prototype: the plan's window (docs/plan.html)
 * in Metal, on stub data, until the bridge to Chrome's browser layer gives it
 * real tabs (docs/decisions.md, 2026-12-08).
 *
 *   bun src/main.tsx [--dark | --light] [--chrome [url]] [-- chrome flags]
 *
 * Light or dark follows the desktop (the theme setting `system`, which the
 * command bar's "Theme: …" changes); --dark or --light keeps one instead.
 *
 * With --chrome the pages are real: Chrome (scripts/build-chromium dev
 * chrome) runs on the dashi Ozone platform as the page area's embed, and
 * the tabs are its own, through the bridge (docs/bridge.md). Linux only.
 *
 * Env: MIRIN_METAL_HOST (default ../mirin-browser's release host),
 * CHROMIUM_OUT (default chromium/src/out/Dev).
 */
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { render, spawnNativeHost } from "@mirinjs/metal";
import { desktopPrefersDark } from "./bridge/appearance.ts";
import { type Engine, startEngine } from "./bridge/engine.ts";
import { detectPlatform } from "./platform.ts";
import { Shell } from "./shell/Shell.tsx";
import type { ThemeSetting } from "./state/types.ts";

const root = resolve(import.meta.dir, "../../..");
const host =
  process.env.MIRIN_METAL_HOST ?? resolve(root, "../mirin-browser/crates/mirin-metal/target/release/mirin-metal-host");
if (!existsSync(host)) {
  console.error(`browser: no host at ${host} (cargo build --release --bin mirin-metal-host)`);
  process.exit(1);
}

const all = Bun.argv.slice(2);
const split = all.indexOf("--");
const args = split === -1 ? all : all.slice(0, split);
const chromeFlags = split === -1 ? [] : all.slice(split + 1);
const theme: ThemeSetting = args.includes("--dark") ? "dark" : args.includes("--light") ? "light" : "system";
const platform = detectPlatform();

let engine: Engine | undefined;
const chromeAt = args.indexOf("--chrome");
if (chromeAt !== -1) {
  const next = args[chromeAt + 1];
  const url = next && !next.startsWith("--") ? next : undefined;
  const out = process.env.CHROMIUM_OUT ?? resolve(root, "chromium/src/out/Dev");
  try {
    // Chrome starts in the shell's scheme; the bridge tells it each change.
    const dark = theme === "dark" || (theme === "system" && desktopPrefersDark());
    engine = startEngine({ chrome: join(out, "chrome"), url, dark, extraFlags: chromeFlags });
  } catch (error) {
    console.error(`toasti: ${error instanceof Error ? error.message : error}`);
    process.exit(1);
  }
}

const transport = spawnNativeHost(host, {
  title: "Toasti",
  appId: "dev.netko.toasti",
  width: 1280,
  height: 820,
  // The controls sit in the sidebar where the platform allows it (Dashi,
  // macOS); elsewhere the window keeps a standard title bar.
  titleBar: "unified",
});
function stop(code: number): void {
  engine?.stop();
  transport.close();
  process.exit(code);
}
transport.onClose(() => stop(0));
engine?.exited.then((code) => {
  console.error(`toasti: Chrome exited (${code})`);
  stop(code === 0 ? 0 : 1);
});
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => stop(0));

render(<Shell platform={platform} engine={engine} theme={theme} />, transport);
