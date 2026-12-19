import { existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { CdpClient, CdpFramer } from "../../agents/cdp.ts";
import { windowsBin } from "../../resources.ts";
import { DISABLED_FEATURES, type Engine, type EngineOptions } from "../engine.ts";
import type { EngineTab } from "../protocol.ts";
import { openEmbed, type Viewport } from "./embed.ts";
import { Pages } from "./pages.ts";

function launch(options: EngineOptions) {
  const helper = join(windowsBin, "chrome-pipe.exe");
  const profile = options.profile ?? join(process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local"), "Toasti", "Profile");
  if (!existsSync(helper)) throw new Error("Missing Chromium pipe helper at " + helper);
  if (!existsSync(options.chrome)) throw new Error("No Chromium build at " + options.chrome);
  mkdirSync(profile, { recursive: true });
  const child = Bun.spawn([
    helper, options.chrome, "--headless", "--toasti-native-frames", "--no-first-run", "--no-default-browser-check",
    "--hide-crash-restore-bubble", "--disable-background-networking",
    "--disable-features=" + DISABLED_FEATURES.join(","), "--user-data-dir=" + profile,
    ...(options.extraFlags ?? []), options.url ?? "about:blank",
  ], { stdin: "pipe", stdout: "pipe", stderr: "inherit", windowsHide: true });
  const cdp = new CdpClient((bytes) => {
    child.stdin.write(bytes);
    void Promise.resolve(child.stdin.flush()).catch(() => cdp.close());
  });
  const framer = new CdpFramer();
  const read = async (): Promise<void> => {
    for await (const chunk of child.stdout) {
      for (const message of framer.push(chunk)) cdp.receive(message);
    }
  };
  void read().catch((error) => console.error("Toasti Chromium pipe:", error)).finally(() => cdp.close());
  return {
    cdp, exited: child.exited,
    async close(graceMs: number): Promise<void> {
      void cdp.send("Browser.close").catch(() => {});
      const timer = setTimeout(() => {
        // Dropping the pipe also tells Chromium to exit if the command failed.
        child.stdin.end();
        child.kill();
      }, graceMs);
      await child.exited;
      clearTimeout(timer);
      cdp.close();
    },
  };
}

function events<T>() {
  const listeners = new Set<(value: T) => void>();
  return {
    on(listener: (value: T) => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    emit(value: T) {
      for (const listener of listeners) listener(value);
    },
  };
}

export async function startWindowsEngine(options: EngineOptions): Promise<Engine> {
  let process: ReturnType<typeof launch> | undefined;
  let pages: Pages | undefined;
  let latest: EngineTab[] = [];
  let stopped = false;
  const tabs = events<EngineTab[]>();
  const exit = events<number>();
  const hello = events<void>();
  const features = new Set<string>();
  let viewport: Viewport | undefined;
  const embed = await openEmbed(
    (size) => { viewport = size; pages?.resize(size); },
    (method, params) => pages?.input(method, params),
    () => { viewport = undefined; pages?.detach(); },
  );
  async function start(): Promise<void> {
    const child = launch(options);
    process = child;
    const current = new Pages(child.cdp, (next) => {
      if (current !== pages) return;
      latest = next;
      tabs.emit(next);
    }, embed.frame, !!options.dark);
    pages = current;
    if (viewport) current.resize(viewport);
    void child.exited.then((code) => {
      if (!stopped && process === child) {
        current.stop();
        process = pages = undefined;
        exit.emit(code);
      }
    });
    await current.start(!options.url);
    hello.emit();
  }
  try {
    await start();
  } catch (error) {
    stopped = true;
    embed.close();
    await process?.close(3000);
    throw error;
  }
  // The Windows build has no Dashi browser-layer services or agent fds.
  const unavailable = () => () => {};
  return {
    pageSocket: embed.socket,
    send: (command) => pages?.send(command),
    features: () => features,
    onHello: hello.on,
    onTabs(listener) {
      const off = tabs.on(listener);
      if (latest.length) listener(latest);
      return off;
    },
    onExit: exit.on,
    onLibrary: unavailable, onMedia: unavailable, onRequest: unavailable, onMenuUpdate: unavailable,
    onSite: unavailable, onCdp: unavailable, onFindResult: unavailable, onExclusiveAccess: unavailable,
    restart() {
      if (!process && !stopped) void start().catch((error) => {
        console.error("Toasti restart:", error);
        exit.emit(1);
      });
    },
    async stop(graceMs = 5000) {
      stopped = true;
      pages?.stop();
      embed.close();
      await process?.close(graceMs);
    },
  };
}
