/** macOS Perf Chromium renders only web content. Its private pipe belongs
 * to this bridge. No TCP debugging endpoint or second browser window. */
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { connectPipe } from "../agents/cdp.ts";
import { chromeCommand } from "./chrome-command.ts";
import { DISABLED_FEATURES, type Engine, type EngineOptions } from "./engine.ts";
import type { ExtensionPopup } from "../state/extensions.ts";
import type { Dismiss, EngineCommand, EngineTab, MenuUpdate, ShellRequest } from "./protocol.ts";
import { MacLibrary } from "./mac-library.ts";
import { NativePages } from "./mac-native.ts";
import { MacPopup } from "./mac-popup.ts";
import { MacPages } from "./mac-pages.ts";
import { macSurface } from "./mac-surface.ts";
import { MacTabs } from "./mac-tabs.ts";
import { PLACE, type Viewport } from "./mac-input.ts";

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
  const popupSocket = join(run, "popup.sock");
  const tabs = listeners<EngineTab[]>();
  const hello = listeners<void>();
  const exit = listeners<number>();
  const requests = listeners<ShellRequest | Dismiss>();
  const menuUpdates = listeners<MenuUpdate>();
  const popups = listeners<ExtensionPopup | null>();
  let latest: EngineTab[] = [];
  let size: Viewport | null = null;
  let place: Record<string, unknown> | undefined;
  let pages: MacPages | NativePages | undefined;
  let stopping = false;
  let quitting = false;
  let ready = false;
  let queued: EngineCommand[] = [];
  const book = new MacTabs((snapshot) => {
    latest = snapshot;
    tabs.emit(snapshot);
  }, (command) => pages?.command(command), options.tabs?.map((tab) => ({ ...tab, front: tab.front && options.url === undefined })));
  const library = new MacLibrary((command) => pages instanceof NativePages && pages.command(command));
  const command = (next: EngineCommand) => { if (!library.take(next)) book.command(next); };
  const surface = macSurface(pageSocket, (next) => {
    size = next;
    pages?.resize(next);
  }, (method, params) => {
    if (method === PLACE) place = params;
    pages?.input(method, params);
  });
  const popupSurface = macSurface(popupSocket, (next) => popup.embed(next), (method, params) => {
    if (pages instanceof NativePages) pages.popupInput(method, params);
  });
  const popup = new MacPopup(popupSurface, (open) => popups.emit(open && { ...open, tab: book.idOf(open.tab) }));

  const transport = process.env.TOASTI_MAC_TRANSPORT;
  const native = transport !== "iosurface" && transport !== "jpeg";
  const gpu = transport === "iosurface";
  function launch() {
    const child = Bun.spawn(chromeCommand(options.chrome, native ? [
      "--no-startup-window", "--toasti-web-contents", "--enable-gpu", "--use-angle=metal",
      "--no-first-run", "--no-default-browser-check", "--save-page-as-mhtml", "--user-data-dir=" + profile,
      ...(options.extraFlags ?? []),
    ] : [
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
    library.started();
    surface.producer(gpu ? child.pid : 0);
    const cdp = native ? undefined : connectPipe({ write, read });
    const first = book.begin() ?? options.url;
    const report = (snapshot: EngineTab[]) => book.report(snapshot);
    const ask = (request: ShellRequest | Dismiss | MenuUpdate) => {
      if (request.type === "menuUpdate") menuUpdates.emit(request);
      else requests.emit(request.type === "dismiss" ? request : { ...request, tab: book.idOf(request.tab) });
    };
    const current = cdp
      ? new MacPages(cdp, surface, report, ask, options.dark === true)
      : new NativePages({ write, read }, surface, popup, report, ask, (message) => library.receive(message), options.dark === true, () => child.kill());
    const quit = () => {
      library.flush();
      if (cdp) cdp.send("Browser.close").catch(() => {});
      else current.command({ type: "quit" });
    };
    pages = current;
    if (size) current.resize(size);
    if (place) current.input(PLACE, place);
    current.start(first).then(() => {
      if (stopping || pages !== current) return;
      ready = true;
      hello.emit();
      for (const waiting of queued.splice(0)) command(waiting);
    }).catch((error) => {
      if (!stopping) console.error("toasti: could not attach to Chromium", error);
      if (child.exitCode === null) child.kill();
    });
    quitting = false;
    child.exited.then((code) => {
      current.dispose();
      ready = false;
      pages = undefined;
      if (stopping) return;
      for (const waiting of queued.splice(0)) library.take(waiting);
      library.lost();
      // It has no window to quit from, so a clean exit nobody asked for is a failure too.
      const isUnasked = code === 0 && !quitting;
      if (isUnasked) console.error("toasti: Chromium quit without being asked");
      exit.emit(isUnasked ? 1 : code);
    });
    return { child, quit };
  }

  function cleanup() {
    surface.close();
    popupSurface.close();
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
    popupSocket,
    features: () => pages instanceof NativePages ? pages.features : new Set(),
    onHello(listener) {
      if (ready) listener();
      return hello.add(listener);
    },
    onTabs(listener) {
      if (latest.length) listener(latest);
      return tabs.add(listener);
    },
    onRequest: requests.add,
    onPopup: popups.add,
    onMenuUpdate: menuUpdates.add,
    onSite: unsupported,
    onExit: exit.add,
    onMedia: unsupported,
    onFindResult: unsupported,
    onExclusiveAccess: unsupported,
    onLibrary: (listener) => library.listen(listener),
    onCdp: unsupported,
    send(next) {
      if (stopping) return;
      if (!pages) {
        // Chromium is gone: an import is still answered.
        library.take(next);
      } else if (next.type === "quit") {
        quitting = true;
        running.quit();
      } else if (ready || next.type === "answer") command(next);
      else queued.push(next);
    },
    restart() {
      if (stopping || pages) return;
      queued = [];
      running = launch();
    },
    async stop(graceMs = 4000) {
      if (stopping) return;
      stopping = true;
      const { child, quit } = running;
      const timer = setTimeout(() => child.kill("SIGKILL"), graceMs);
      try {
        if (child.exitCode === null) quit();
        await child.exited;
      } finally {
        clearTimeout(timer);
        cleanup();
      }
    },
  };
}
