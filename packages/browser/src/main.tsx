/**
 * Dashi Browser's shell, the M2 prototype: the plan's window (docs/plan.html)
 * in Metal, on stub data, until the bridge to Chrome's browser layer gives it
 * real tabs (docs/decisions.md, 2026-12-08).
 *
 *   bun src/main.tsx [--dark | --light]
 *
 * Env: MIRIN_METAL_HOST (default ../mirin-browser's release host).
 */
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { render, spawnNativeHost } from "@mirinjs/metal";
import { detectPlatform } from "./platform.ts";
import { Shell } from "./shell/Shell.tsx";
import { DARK, LIGHT, ThemeContext } from "./theme.ts";

const root = resolve(import.meta.dir, "../../..");
const host =
  process.env.MIRIN_METAL_HOST ?? resolve(root, "../mirin-browser/crates/mirin-metal/target/release/mirin-metal-host");
if (!existsSync(host)) {
  console.error(`browser: no host at ${host} (cargo build --release --bin mirin-metal-host)`);
  process.exit(1);
}

const args = Bun.argv.slice(2);
const theme = args.includes("--dark") ? DARK : LIGHT;
const platform = detectPlatform();

const transport = spawnNativeHost(host, {
  title: "Dashi Browser",
  appId: "dev.dashi.browser",
  width: 1280,
  height: 820,
  // The controls sit in the sidebar where the platform allows it (Dashi,
  // macOS); elsewhere the window keeps a standard title bar.
  titleBar: "unified",
});
transport.onClose(() => process.exit(0));
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    transport.close();
    process.exit(0);
  });
}

render(
  <ThemeContext.Provider value={theme}>
    <Shell platform={platform} />
  </ThemeContext.Provider>,
  transport,
);
