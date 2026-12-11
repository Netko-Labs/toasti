/**
 * Chrome as the shell's engine: listens on the bridge socket, starts Chrome
 * on the dashi Ozone platform (its window is the page area's `<Embed>`,
 * showing only the page: with the bridge, Chrome has no tab strip or
 * toolbar of its own), and passes
 * tabs and commands across. Linux for now; macOS and Windows present pages
 * their own way later (docs/decisions.md, 2026-12-08).
 */
import { existsSync, mkdirSync, mkdtempSync, openSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Socket } from "bun";
import type { CdpPipe } from "../agents/cdp.ts";
import { type EngineCommand, type EngineTab, encodeCommand, LineReader, parseEngineLine } from "./protocol.ts";

export interface Engine {
  /** The socket the page area's `<Embed>` serves Chrome's window on. */
  pageSocket: string;
  send(command: EngineCommand): void;
  /** Calls `listener` with every window's tabs on each change; returns the way to stop. */
  onTabs(listener: (tabs: EngineTab[]) => void): () => void;
  /** Chrome's DevTools pipe (`--remote-debugging-pipe`), for agents (src/agents); never handed to one. */
  cdp: CdpPipe;
  /** Chrome stopped, with its exit code. */
  exited: Promise<number>;
  stop(): void;
}

export interface EngineOptions {
  chrome: string;
  /** Chrome's profile; its own folder, never the person's other browsers'. */
  profile?: string;
  url?: string;
  /** Start dark (`--force-dark-mode`): pages prefer dark until the shell says otherwise. */
  dark?: boolean;
  extraFlags?: string[];
}

function defaultProfile(): string {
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
        for (const line of reader.push(decoder.decode(data, { stream: true }))) {
          if (trace) console.error(`toasti: chrome → ${line}`);
          const message = parseEngineLine(line);
          if (message?.type === "tabs") for (const listener of listeners) listener(message.tabs);
          else if (message === null) console.error("toasti: a bridge line that isn't a message");
        }
      },
      close() {
        peer = null;
      },
    },
  });

  const log = openSync(join(run, "chrome.log"), "w");
  const chrome = Bun.spawn(
    [
      options.chrome,
      "--ozone-platform=dashi",
      `--dashi-embed-socket=${pageSocket}`,
      `--dashi-bridge-socket=${bridgeSocket}`,
      `--user-data-dir=${profile}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--password-store=basic",
      // Chrome anchors its "restore pages?" bubble to its app menu, which
      // the shell hides (docs/bridge.md); the shell will ask instead.
      "--hide-crash-restore-bubble",
      // CDP for agents on fds 3 and 4, no port (docs/agents.md, decision 5).
      "--remote-debugging-pipe",
      // chrome.log says what the page's window got: its sizes, and each
      // scroll (verbose level 1).
      "--enable-logging=stderr",
      "--vmodule=dashi_window=1",
      ...(options.dark ? ["--force-dark-mode"] : []),
      ...(options.extraFlags ?? []),
      ...(options.url ? [options.url] : []),
    ],
    { stdio: ["ignore", log, log, "pipe", "pipe"] },
  );
  // Bun gives the host's ends of Chrome's fd 3 (written) and fd 4 (read) as numbers.
  const [, , , cdpWrite, cdpRead] = chrome.stdio as unknown as number[];
  console.error(`toasti: Chrome ${chrome.pid}; its log is ${join(run, "chrome.log")}`);

  let stopped = false;
  return {
    pageSocket,
    cdp: { write: cdpWrite as number, read: cdpRead as number },
    send(command) {
      const line = encodeCommand(command);
      if (trace) console.error(`toasti: shell → ${line.trimEnd()}`);
      if (peer) peer.write(line);
      else queued.push(line);
    },
    onTabs(listener) {
      listeners.push(listener);
      return () => {
        const index = listeners.indexOf(listener);
        if (index !== -1) listeners.splice(index, 1);
      };
    },
    exited: chrome.exited,
    stop() {
      if (stopped) return;
      stopped = true;
      chrome.kill();
      server.stop(true);
      rmSync(pageSocket, { force: true });
      rmSync(bridgeSocket, { force: true });
    },
  };
}
