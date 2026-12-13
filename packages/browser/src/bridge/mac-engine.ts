/** macOS Perf Chromium renders only web content. Its private pipe belongs
 * to this bridge. No TCP debugging endpoint or second browser window. */
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { connectPipe } from "../agents/cdp.ts";
import { chromeCommand } from "./chrome-command.ts";
import { DISABLED_FEATURES, type Engine, type EngineOptions } from "./engine.ts";
import type { Dismiss, EngineCommand, EngineTab, ShellRequest } from "./protocol.ts";
import { MacPages } from "./mac-pages.ts";
import { macSurface } from "./mac-surface.ts";
import type { Viewport } from "./mac-input.ts";

function listeners<T>() {
  const callbacks = new Set<(event: T) => void>();
  return {
    add(listener: (event: T) => void) {
      callbacks.add(listener);
      return () => { callbacks.delete(listener); };
    },
    emit(value: T) {
      for (const listener of callbacks) listener(value);
    },
  };
}

export function startMacEngine(options: EngineOptions): Engine {
  if (!existsSync(options.chrome)) throw new Error(`no Chromium at ${options.chrome} (scripts/build-chromium perf chrome)`);
  const profile = options.profile ?? join(homedir(), "Library/Application Support/Toasti/Chromium");
  mkdirSync(profile, { recursive: true, mode: 0o700 });
  const run = mkdtempSync("/tmp/toasti-");
  const pageSocket = join(run, "page.sock");
  const tabs = listeners<EngineTab[]>();
  const hello = listeners<void>();
  const exit = listeners<number>();
  const requests = listeners<ShellRequest | Dismiss>();
  let latest: EngineTab[] = [];
  let size: Viewport | null = null;
  let pages: MacPages | undefined;
  let stopping = false;
  let ready = false;
  let queued: EngineCommand[] = [];
  const surface = macSurface(pageSocket, (next) => {
    size = next;
    pages?.resize(next);
  }, (method, params) => pages?.input(method, params));

  const gpu = process.env.TOASTI_MAC_TRANSPORT !== "jpeg";
  function launch() {
    const child = Bun.spawn(chromeCommand(options.chrome, [
      "--headless", "--enable-gpu", "--use-angle=metal", "--force-device-scale-factor=2",
      "--no-first-run", "--no-default-browser-check", "--disable-background-networking",
      ...(gpu ? ["--toasti-iosurface"] : []),
      "--remote-debugging-pipe", "--user-data-dir=" + profile, "--disable-features=" + DISABLED_FEATURES.join(","),
      ...(options.extraFlags ?? []), "about:blank",
    ]), { stdio: ["ignore", "ignore", "inherit", "pipe", "pipe"] });
    const [, , , write, read] = child.stdio;
    if (write == null || read == null) {
      child.kill();
      throw new Error("Chromium did not inherit the page pipe");
    }
    surface.producer(gpu ? child.pid : 0);
    const cdp = connectPipe({ write, read });
    const current = new MacPages(cdp, surface, (snapshot) => {
      latest = snapshot;
      tabs.emit(snapshot);
    }, requests.emit, options.dark === true);
    pages = current;
    if (size) current.resize(size);
    const previous = latest.find((tab) => tab.active)?.url;
    current.start(previous ?? options.url).then(() => {
      if (stopping || pages !== current) return;
      ready = true;
      hello.emit();
      for (const command of queued.splice(0)) current.command(command);
    }).catch((error) => {
      if (!stopping) console.error("toasti: could not attach to Chromium", error);
      if (child.exitCode === null) child.kill();
    });
    child.exited.then((code) => {
      current.dispose();
      ready = false;
      pages = undefined;
      if (!stopping) exit.emit(code);
    });
    return { child, cdp };
  }

  function cleanup() {
    surface.close();
    rmSync(run, { recursive: true, force: true });
  }

  let running: ReturnType<typeof launch>;
  try {
    running = launch();
  } catch (error) {
    cleanup();
    throw error;
  }

  const unsupported = () => () => {};
  return {
    pageSocket,
    features: () => new Set(),
    onHello(listener) {
      if (ready) listener();
      return hello.add(listener);
    },
    onTabs(listener) {
      if (latest.length) listener(latest);
      return tabs.add(listener);
    },
    onRequest: requests.add,
    onExit: exit.add,
    onMedia: unsupported,
    onFindResult: unsupported,
    onExclusiveAccess: unsupported,
    onLibrary: unsupported,
    onCdp: unsupported,
    send(command) {
      if (stopping || !pages) return;
      if (command.type === "quit") {
        running.cdp.send("Browser.close").catch(() => {});
      } else if (ready || command.type === "answer") pages.command(command);
      else queued.push(command);
    },
    restart() {
      if (stopping || pages) return;
      queued = [];
      running = launch();
    },
    async stop(graceMs = 4000) {
      if (stopping) return;
      stopping = true;
      const { child, cdp } = running;
      const timer = setTimeout(() => child.kill("SIGKILL"), graceMs);
      try {
        if (child.exitCode === null) cdp.send("Browser.close").catch(() => {});
        await child.exited;
      } finally {
        clearTimeout(timer);
        cleanup();
      }
    },
  };
}
