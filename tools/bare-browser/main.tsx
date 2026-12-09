/**
 * M0's bare browser: one Metal window showing one real page, full window.
 * It opens mirin-metal-host with an `<Embed>` (React on `@mirinjs/metal`)
 * and starts content_shell on the dashi Ozone platform, serving that embed's
 * socket. The page gets the pointer, the wheel and the keys straight from
 * the host. Embeds need real hardware (CLAUDE.md, "Verification").
 *
 *   bun tools/bare-browser/main.tsx [url] [-- extra content_shell flags]
 *
 * Env: MIRIN_METAL_HOST and CHROMIUM_OUT, as `scripts/run-embed`.
 * Closing the window stops content_shell, and the other way round.
 */
import { existsSync, mkdtempSync, openSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { Embed, render, spawnNativeHost, View } from "@mirinjs/metal";

const root = resolve(import.meta.dir, "../..");
const args = Bun.argv.slice(2);
const split = args.indexOf("--");
const own = split === -1 ? args : args.slice(0, split);
const shellFlags = split === -1 ? [] : args.slice(split + 1);
const url = own[0] ?? "https://example.com";

const host =
  process.env.MIRIN_METAL_HOST ??
  resolve(root, "../mirin-browser/crates/mirin-metal/target/release/mirin-metal-host");
const shell = join(process.env.CHROMIUM_OUT ?? join(root, "chromium/src/out/Dev"), "content_shell");

function fail(message: string): never {
  console.error(`bare-browser: ${message}`);
  process.exit(1);
}

if (!existsSync(host)) fail(`no host at ${host} (cargo build --release --bin mirin-metal-host)`);
if (!existsSync(shell)) fail(`no content_shell at ${shell} (scripts/build-chromium)`);

// One folder per run for the page's socket and content_shell's log, so two
// browsers don't take each other's pages; the socket goes when the run ends.
const logs = mkdtempSync(join(process.env.TMPDIR ?? "/tmp", "dashi-bare."));
const socket = join(logs, "page.sock");
const shellLog = openSync(join(logs, "shell.log"), "w");

function Browser() {
  return (
    <View style={{ flex: 1, backgroundColor: "#18181b", padding: 12 }}>
      <Embed socket={socket} style={{ flex: 1, borderRadius: 10 }} />
    </View>
  );
}

const transport = spawnNativeHost(host, {
  title: "Dashi Browser (M0)",
  appId: "dev.dashi.browser.m0",
  width: 1280,
  height: 820,
});

const page = Bun.spawn(
  [shell, "--ozone-platform=dashi", `--dashi-embed-socket=${socket}`, ...shellFlags, url],
  { stdout: shellLog, stderr: shellLog },
);
console.error(`bare-browser: ${url}; content_shell's log is ${join(logs, "shell.log")}`);

let stopping = false;
function stop(code: number): void {
  if (stopping) return;
  stopping = true;
  page.kill();
  transport.close();
  rmSync(socket, { force: true });
  process.exit(code);
}

transport.onEvent((event) => {
  if (event.type === "protocol" && event.embed !== true) {
    console.error("bare-browser: this host doesn't draw embeds (no \"embed\" in its protocol line)");
    stop(1);
  }
});
transport.onClose(() => stop(0));
page.exited.then((code) => {
  console.error(`bare-browser: content_shell exited (${code})`);
  stop(code === 0 ? 0 : 1);
});
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => stop(0));

render(<Browser />, transport);
