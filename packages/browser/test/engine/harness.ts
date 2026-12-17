/**
 * A real Chrome for the engine's tests (`test/engine/`): Toasti's own build, on Ozone's headless
 * platform (nothing on screen), its bridge to a socket the test listens on, and DevTools on a port
 * for the page. They run only with `TOASTI_ENGINE_TESTS=1` and a built Chrome (`CHROMIUM_OUT`, else
 * the main checkout's `out/Dev`), so `bun test` stays quick: `TOASTI_ENGINE_TESTS=1 bun test test/engine`.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Socket, Subprocess } from "bun";
import { DISABLED_FEATURES, ENABLED_FEATURES, SWITCHES } from "../../src/bridge/engine.ts";

const repo = join(import.meta.dir, "../../../..");
export const CHROME = join(process.env.CHROMIUM_OUT ?? join(repo, "chromium/src/out/Dev"), "chrome");
/** Whether the engine's tests run here. */
export const ENGINE_TESTS = process.env.TOASTI_ENGINE_TESTS === "1" && existsSync(CHROME);

/** A line Chrome sent over the bridge, as JSON. */
export type BridgeMessage = { type: string; id?: number; [key: string]: unknown };

export interface Engine {
  /** Every bridge message so far, in order. */
  readonly messages: BridgeMessage[];
  /** The next bridge message `match` takes (one already here counts), within `ms`. */
  next(match: (message: BridgeMessage) => boolean, ms?: number): Promise<BridgeMessage>;
  /** Writes `command` to Chrome over the bridge. */
  send(command: object): void;
  /** A DevTools command to the first page's target. */
  cdp(method: string, params?: object): Promise<Record<string, unknown>>;
  stop(): Promise<void>;
}

function waitFor<T>(what: string, ms: number, poll: () => T | undefined): Promise<T> {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const tick = () => {
      const value = poll();
      if (value !== undefined) return resolve(value);
      if (Date.now() - start > ms) return reject(new Error(`timed out waiting for ${what}`));
      setTimeout(tick, 25);
    };
    tick();
  });
}

export async function startEngine(): Promise<Engine> {
  const run = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "toasti-engine-test."));
  const profile = join(run, "profile");
  // Downloads stay in the run's folder, never the person's.
  const downloads = join(run, "downloads");
  mkdirSync(join(profile, "Default"), { recursive: true });
  mkdirSync(downloads);
  writeFileSync(
    join(profile, "Default", "Preferences"),
    JSON.stringify({ download: { default_directory: downloads, prompt_for_download: false }, savefile: { default_directory: downloads } }),
  );
  const messages: BridgeMessage[] = [];
  let peer: Socket<undefined> | null = null;
  let buffer = "";
  const server = Bun.listen<undefined>({
    unix: join(run, "bridge.sock"),
    socket: {
      open(socket) {
        peer = socket;
      },
      data(_socket, data) {
        buffer += new TextDecoder().decode(data);
        let end = buffer.indexOf("\n");
        while (end >= 0) {
          const line = buffer.slice(0, end);
          buffer = buffer.slice(end + 1);
          end = buffer.indexOf("\n");
          try {
            messages.push(JSON.parse(line) as BridgeMessage);
          } catch {
            // Not a message: skipped, as the shell does.
          }
        }
      },
      close() {
        peer = null;
      },
    },
  });
  const chrome: Subprocess = Bun.spawn(
    [
      CHROME,
      "--ozone-platform=headless",
      `--dashi-bridge-socket=${join(run, "bridge.sock")}`,
      `--user-data-dir=${profile}`,
      ...SWITCHES,
      `--disable-features=${DISABLED_FEATURES.join(",")}`,
      `--enable-features=${ENABLED_FEATURES.join(",")}`,
      "--window-size=1200,800",
      "--remote-debugging-port=0",
      "--no-sandbox",
      "about:blank",
    ],
    { stdio: ["ignore", Bun.file(join(run, "chrome.log")), Bun.file(join(run, "chrome.log"))] },
  );

  const portFile = join(profile, "DevToolsActivePort");
  const port = await waitFor("DevTools", 30_000, () => {
    if (!existsSync(portFile)) return undefined;
    const first = readFileSync(portFile, "utf8").split("\n")[0];
    return first ? Number(first) : undefined;
  });
  await waitFor("the bridge", 30_000, () => (peer && messages.some((m) => m.type === "hello") ? true : undefined));
  const targets = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()) as { type: string; webSocketDebuggerUrl: string }[];
  const page = targets.find((target) => target.type === "page");
  if (!page) throw new Error("no page target");
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = reject;
  });
  let nextId = 1;
  const pending = new Map<number, (result: Record<string, unknown>) => void>();
  socket.onmessage = (event) => {
    const message = JSON.parse(String(event.data)) as { id?: number; result?: Record<string, unknown>; error?: unknown };
    if (message.id !== undefined) pending.get(message.id)?.(message.result ?? { error: message.error });
  };

  return {
    messages,
    next(match, ms = 10_000) {
      let seen = 0;
      return waitFor("a bridge message", ms, () => {
        for (; seen < messages.length; seen++) if (match(messages[seen]!)) return messages[seen]!;
        return undefined;
      });
    },
    send(command) {
      peer?.write(`${JSON.stringify(command)}\n`);
    },
    cdp(method, params = {}) {
      const id = nextId++;
      socket.send(JSON.stringify({ id, method, params }));
      return new Promise((resolve) => pending.set(id, resolve));
    },
    async stop() {
      socket.close();
      chrome.kill("SIGTERM");
      await Promise.race([chrome.exited, Bun.sleep(5_000)]);
      if (chrome.exitCode === null && chrome.signalCode === null) chrome.kill("SIGKILL");
      server.stop(true);
      rmSync(run, { recursive: true, force: true });
    },
  };
}
