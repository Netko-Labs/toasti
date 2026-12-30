/**
 * Chrome as the shell's engine: listens on the bridge socket, starts Chrome
 * on the dashi Ozone platform (its window is the page area's `<Embed>`,
 * showing only the page: with the bridge, Chrome has no tab strip or
 * toolbar of its own), and passes
 * tabs and commands across. Linux for now; macOS and Windows present pages
 * their own way later (docs/decisions.md, 2026-12-08).
 */
// conventions: >300 lines — one process and its sockets; split when next touched
import { existsSync, mkdirSync, mkdtempSync, openSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Socket, Subprocess } from "bun";
import { chromeCommand } from "./chrome-command.ts";
import { describeExit } from "../exits.ts";
import type { CdpPipe } from "../agents/cdp.ts";
import type { ExtensionPopup } from "../state/extensions.ts";
import type { ReopenedTab } from "./mac-tabs.ts";
import {
  type Dismiss,
  type MenuUpdate,
  type EngineCommand,
  type EngineTab,
  type ExclusiveAccess,
  encodeCommand,
  type FindResult,
  type LibraryMessage,
  LineReader,
  parseEngineLine,
  type ShellRequest,
  type SiteData,
  type SiteInfo,
  type TabMedia,
} from "./protocol.ts";

export interface Engine {
  /** The socket the page area's `<Embed>` serves Chrome's window on. */
  pageSocket: string;
  send(command: EngineCommand): void;
  /** What this Chrome said it can do in its `hello` (none until it connects; a restart says again). */
  features(): ReadonlySet<string>;
  /** Calls `listener` each time Chrome says hello; returns the way to stop. */
  onHello(listener: () => void): () => void;
  /** Calls `listener` with every window's tabs on each change; returns the way to stop. */
  onTabs(listener: (tabs: EngineTab[]) => void): () => void;
  /** Calls `listener` with each tab's media session as it changes (`media`); returns the way to stop. */
  onMedia(listener: (media: TabMedia) => void): () => void;
  /** Calls `listener` with each menu, popup, dialog or prompt Chrome asks to show, and each it puts away. */
  onRequest(listener: (message: ShellRequest | Dismiss) => void): () => void;
  /** Calls `listener` with a showing menu's new rows (`menuUpdate`: spelling suggestions arrive late). */
  onMenuUpdate(listener: (update: MenuUpdate) => void): () => void;
  /** Calls `listener` with each find in page answer; returns the way to stop. */
  onFindResult(listener: (result: FindResult) => void): () => void;
  /**
   * Calls `listener` each time what has the window to itself changes
   * (fullscreen, a locked pointer), and with "none" when Chrome stops;
   * returns the way to stop.
   */
  onExclusiveAccess(listener: (access: ExclusiveAccess) => void): () => void;
  /** Calls `listener` with each `site` and `siteData` Chrome sends (after `site`, `sitePermission`, `clearSite`). */
  onSite(listener: (message: SiteInfo | SiteData) => void): () => void;
  /** The socket of the open extension popup's embed, where the engine draws popups on their own (macOS). */
  popupSocket?: string;
  /** Calls `listener` with the extension popup that is open, as it opens, resizes and closes (null). */
  onPopup?(listener: (popup: ExtensionPopup | null) => void): () => void;
  /** Calls `listener` with each downloads or history message; returns the way to stop. */
  onLibrary(listener: (message: LibraryMessage) => void): () => void;
  /**
   * Calls `listener` each time Chrome stops on its own (not by `stop`),
   * with its exit code; returns the way to stop listening.
   */
  onExit(listener: (code: number) => void): () => void;
  /**
   * Starts Chrome again after it stopped, on the same sockets (the page's
   * embed reconnects by itself), restoring the last session's tabs.
   */
  restart(): void;
  /**
   * Calls `listener` with each Chrome's DevTools pipe (`--remote-debugging-pipe`),
   * now and after every restart, for agents (src/agents); never handed to one.
   */
  onCdp(listener: (pipe: CdpPipe) => void): () => void;
  /**
   * Quits Chrome the way a person would (the bridge's `quit`), so its
   * session keeps the tabs to restore next time, and kills it if it hasn't
   * gone within `graceMs`. Resolves once it's gone.
   */
  stop(graceMs?: number): Promise<void>;
}

export interface EngineOptions {
  chrome: string;
  /** Chrome's profile; its own folder, never the person's other browsers'. */
  profile?: string;
  url?: string;
  /** The last run's tabs, for a Chromium that doesn't restore them itself (macOS). */
  tabs?: readonly ReopenedTab[];
  /** Start dark (`--force-dark-mode`): pages prefer dark until the shell says otherwise. */
  dark?: boolean;
  extraFlags?: string[];
}

/** Chrome features Toasti runs without (`--disable-features`). */
export const DISABLED_FEATURES = [
  // No warm-up of Chrome's own search engine (Google) at start: the shell
  // searches with the engine the person picked (qa's finding 3).
  "Prewarm",
  // No Gemini (Glic, and its component extension, "Gemini in Chrome"): no AI
  // in the browser (qa's N3).
  "Glic",
  "ApiGlicPrivate",
  // Chrome asks before loading a site over plain HTTP in a Views dialog the
  // shell never shows, over a blank page: the site seemed not to load. Without
  // it, Chrome's full-page warning ("Connection is not secure", Continue to
  // site) shows in the page instead.
  "HttpsFirstDialogUi",
];

/**
 * Chrome features Toasti turns on (`--enable-features`). `DashiShellPickers`: date, time and colour
 * fields ask the shell for their pickers (patch 0014) instead of opening Blink's own popup in a
 * second window no Metal host shows. `WebContentsDiscard`: a sleeping (discarded) tab keeps its
 * WebContents, so its id and its CDP target stay the same and the shell keeps it where it was.
 * `DashiAltClickGlance`: ⌥-click on a link opens it as a Glance (patch 0015) instead of downloading it.
 */
export const ENABLED_FEATURES = ["DashiShellPickers", "WebContentsDiscard", "DashiAltClickGlance"];

/**
 * Blink features Toasti runs without (`--disable-blink-features`). The DevTools pipe agents use
 * (`--remote-debugging-pipe`) also turns on `AutomationControlled`, so every page, the person's
 * too, saw `navigator.webdriver` true and took Toasti for a bot (Reddit's "Prove your humanity",
 * and sign-ins that refuse automated browsers). The pipe stays; pages see a browser as Chrome's
 * own would be. `DocumentPictureInPictureAPI`: a page's Picture-in-Picture window
 * (`documentPictureInPicture.requestWindow()`) is a second Chrome window no Metal host shows, so
 * what the page moved into it vanished; without the API, pages keep it in the page.
 */
export const DISABLED_BLINK_FEATURES = ["AutomationControlled", "DocumentPictureInPictureAPI"];

/** The longest line TOASTI_TRACE logs whole. */
const TRACE_MAX = 4000;

/** Chrome's switches that are the same on every run. */
export const SWITCHES = [
  "--no-first-run",
  "--no-default-browser-check",
  "--password-store=basic",
  // Save Page As suggests one MHTML file, as a page saved without asking
  // is (dashi_shell_ui.cc's SavePage).
  "--save-page-as-mhtml",
  // Chrome anchors its "restore pages?" bubble to its app menu, which
  // the shell hides (docs/bridge.md); the shell asks instead.
  "--hide-crash-restore-bubble",
];

/** Chrome's profile for Toasti: its own folder, never the person's other browsers'. */
export function defaultProfile(): string {
  const data = process.env.XDG_DATA_HOME ?? join(homedir(), ".local/share");
  return join(data, "toasti", "dev-profile");
}

export function startEngine(options: EngineOptions): Engine {
  if (!existsSync(options.chrome)) throw new Error(`no Chrome at ${options.chrome} (scripts/build-chromium dev chrome)`);
  const run = mkdtempSync(join(process.env.TMPDIR ?? "/tmp", "toasti."));
  const pageSocket = join(run, "page.sock");
  const bridgeSocket = join(run, "bridge.sock");
  const profile = options.profile ?? defaultProfile();
  mkdirSync(profile, { recursive: true });

  // TOASTI_TRACE=1 logs what crosses the bridge.
  const trace = process.env.TOASTI_TRACE === "1";
  const listeners: ((tabs: EngineTab[]) => void)[] = [];
  const helloListeners = new Set<() => void>();
  const exclusiveListeners = new Set<(access: ExclusiveAccess) => void>();
  let features: ReadonlySet<string> = new Set();
  const findListeners: ((result: FindResult) => void)[] = [];
  const mediaListeners = new Set<(media: TabMedia) => void>();
  const libraryListeners: ((message: LibraryMessage) => void)[] = [];
  const requestListeners: ((message: ShellRequest | Dismiss) => void)[] = [];
  const siteListeners = new Set<(message: SiteInfo | SiteData) => void>();
  const menuUpdateListeners = new Set<(update: MenuUpdate) => void>();
  // TOASTI_PICKER_ANSWER=<value> answers every picker with that value at once (a debug hook until
  // the shell draws pickers: `2026-12-25`, `#2566ad`); `cancel` dismisses each.
  const pickerAnswer = process.env.TOASTI_PICKER_ANSWER;
  let peer: Socket<undefined> | null = null;
  const queued: string[] = [];
  const reader = new LineReader();
  const decoder = new TextDecoder();

  const server = Bun.listen<undefined>({
    unix: bridgeSocket,
    socket: {
      open(socket) {
        peer = socket;
        for (const line of queued.splice(0)) socket.write(line);
      },
      data(_socket, data) {
        // Chrome quitting reports its windows closing: the shell keeps the tabs it had.
        if (stopped) return;
        for (const line of reader.push(decoder.decode(data, { stream: true }))) {
          // Long lines (a print preview's images) are cut, to keep the log small.
          if (trace) console.error(`toasti: chrome → ${line.length > TRACE_MAX ? `${line.slice(0, TRACE_MAX)}… (${line.length} bytes)` : line}`);
          const message = parseEngineLine(line);
          if (message?.type === "tabs") for (const listener of listeners) listener(message.tabs);
          else if (message?.type === "hello") {
            features = new Set(message.features);
            for (const listener of helloListeners) listener();
          } else if (message?.type === "exclusiveAccess") for (const listener of exclusiveListeners) listener(message);
          else if (message?.type === "findResult") for (const listener of findListeners) listener(message);
          else if (message?.type === "media") for (const listener of mediaListeners) listener(message);
          else if (message?.type === "site" || message?.type === "siteData")
            for (const listener of siteListeners) listener(message);
          else if (message?.type === "picker" && pickerAnswer !== undefined && pickerAnswer !== "") {
            const answer = encodeCommand(
              pickerAnswer === "cancel" ? { type: "answer", id: message.id } : { type: "answer", id: message.id, value: pickerAnswer },
            );
            if (trace) console.error(`toasti: shell → ${answer.trimEnd()}`);
            peer?.write(answer);
          }
          else if (
            message?.type === "downloads" ||
            message?.type === "historyResults" ||
            message?.type === "historyChanged" ||
            message?.type === "show" ||
            message?.type === "downloadFolder" ||
            message?.type === "bookmarks" ||
            message?.type === "readingList" ||
            message?.type === "bookmarkAdded" ||
            message?.type === "historyImported" ||
            message?.type === "extensions" ||
            message?.type === "extensionLoaded" ||
            message?.type === "extensionNews" ||
            message?.type === "sites" ||
            message?.type === "languages" ||
            message?.type === "printers" ||
            message?.type === "printerOptions" ||
            message?.type === "printPreview" ||
            message?.type === "printed"
          )
            for (const listener of libraryListeners) listener(message);
          else if (message?.type === "menuUpdate") for (const listener of menuUpdateListeners) listener(message);
          else if (message) for (const listener of requestListeners) listener(message);
          else if (message === null) console.error("toasti: a bridge line that isn't a message");
        }
      },
      close() {
        peer = null;
      },
    },
  });

  const logPath = join(run, "chrome.log");
  const flags = [
    "--ozone-platform=dashi",
    `--dashi-embed-socket=${pageSocket}`,
    `--dashi-bridge-socket=${bridgeSocket}`,
    `--user-data-dir=${profile}`,
    ...SWITCHES,
    `--disable-features=${DISABLED_FEATURES.join(",")}`,
    `--enable-features=${ENABLED_FEATURES.join(",")}`,
    `--disable-blink-features=${DISABLED_BLINK_FEATURES.join(",")}`,
    // CDP for agents on fds 3 and 4, no port (docs/agents.md, decision 5).
    "--remote-debugging-pipe",
    // chrome.log says what the page's window got: its sizes, and each
    // scroll (verbose level 1).
    "--enable-logging=stderr",
    "--vmodule=dashi_window=1",
    ...(options.dark ? ["--force-dark-mode"] : []),
    ...(options.extraFlags ?? []),
  ];
  const exitListeners: ((code: number) => void)[] = [];
  const cdpListeners: ((pipe: CdpPipe) => void)[] = [];
  let cdp: CdpPipe | null = null;
  let stopped = false;
  let chrome: Subprocess | undefined;
  // Bun leaves `exitCode` null for a process a signal ended (a crash), so the shell keeps its own.
  let running = false;
  function spawn(extra: string[]): void {
    // A restart appends to the log, after the first run's.
    const log = openSync(logPath, chrome === undefined ? "w" : "a");
    const child = Bun.spawn(chromeCommand(options.chrome, [...flags, ...extra]), { stdio: ["ignore", log, log, "pipe", "pipe"] });
    // Bun gives the host's ends of Chrome's fd 3 (written) and fd 4 (read) as numbers.
    const [, , , write, read] = child.stdio as unknown as number[];
    cdp = { write: write as number, read: read as number };
    for (const listener of cdpListeners) listener(cdp);
    chrome = child;
    running = true;
    console.error(`toasti: Chrome ${child.pid}; its log is ${logPath}`);
    child.exited.then((code) => {
      // Every exit is logged, a quit's too: a Chrome that died says how (a signal is a crash).
      console.error(`toasti: Chrome ${child.pid} ended with ${describeExit({ code: child.exitCode, signal: child.signalCode === null ? null : String(child.signalCode) })}`);
      if (chrome !== child) return;
      running = false;
      if (stopped) return;
      peer = null;
      for (const listener of exclusiveListeners) listener({ type: "exclusiveAccess", kind: "none", origin: "" });
      for (const listener of exitListeners) listener(code);
    });
  }
  spawn(options.url ? [options.url] : []);

  return {
    pageSocket,
    send(command) {
      const line = encodeCommand(command);
      if (trace) console.error(`toasti: shell → ${line.trimEnd()}`);
      if (peer) peer.write(line);
      else queued.push(line);
    },
    features: () => features,
    onHello(listener) {
      helloListeners.add(listener);
      return () => helloListeners.delete(listener);
    },
    onTabs(listener) {
      listeners.push(listener);
      return () => {
        const index = listeners.indexOf(listener);
        if (index !== -1) listeners.splice(index, 1);
      };
    },
    onMedia(listener) {
      mediaListeners.add(listener);
      return () => mediaListeners.delete(listener);
    },
    onRequest(listener) {
      requestListeners.push(listener);
      return () => {
        const index = requestListeners.indexOf(listener);
        if (index !== -1) requestListeners.splice(index, 1);
      };
    },
    onMenuUpdate(listener) {
      menuUpdateListeners.add(listener);
      return () => menuUpdateListeners.delete(listener);
    },
    onExclusiveAccess(listener) {
      exclusiveListeners.add(listener);
      return () => exclusiveListeners.delete(listener);
    },
    onSite(listener) {
      siteListeners.add(listener);
      return () => siteListeners.delete(listener);
    },
    onLibrary(listener) {
      libraryListeners.push(listener);
      return () => {
        const index = libraryListeners.indexOf(listener);
        if (index !== -1) libraryListeners.splice(index, 1);
      };
    },
    onFindResult(listener) {
      findListeners.push(listener);
      return () => {
        const index = findListeners.indexOf(listener);
        if (index !== -1) findListeners.splice(index, 1);
      };
    },
    onExit(listener) {
      exitListeners.push(listener);
      return () => {
        const index = exitListeners.indexOf(listener);
        if (index !== -1) exitListeners.splice(index, 1);
      };
    },
    onCdp(listener) {
      cdpListeners.push(listener);
      if (cdp) listener(cdp);
      return () => {
        const index = cdpListeners.indexOf(listener);
        if (index !== -1) cdpListeners.splice(index, 1);
      };
    },
    restart() {
      if (stopped || running) return;
      // Commands for the old Chrome mean nothing to the new one.
      queued.length = 0;
      spawn(["--restore-last-session"]);
    },
    async stop(graceMs = 4000) {
      if (stopped) return;
      stopped = true;
      const child = chrome;
      if (child && running) {
        // A signal would make Chrome close its windows one by one and keep an empty session.
        if (peer) peer.write(encodeCommand({ type: "quit" }));
        else child.kill();
        const timer = setTimeout(() => child.kill("SIGKILL"), graceMs);
        await child.exited;
        clearTimeout(timer);
      }
      server.stop(true);
      rmSync(pageSocket, { force: true });
      rmSync(bridgeSocket, { force: true });
    },
  };
}
