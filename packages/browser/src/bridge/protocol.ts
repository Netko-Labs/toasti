/**
 * The bridge protocol, version 1 (docs/bridge.md): JSON lines between the
 * shell and Chrome's browser layer over a Unix stream socket the shell
 * listens on. Chrome's side is chromium/ui-bridge/dashi_bridge_messages.cc.
 */

export const BRIDGE_VERSION = 1;

/** A tab as Chrome reports it. */
export interface EngineTab {
  id: number;
  window: number;
  title: string;
  url: string;
  loading: boolean;
  back: boolean;
  forward: boolean;
  /** Its window's active tab: the one the page area shows. */
  active: boolean;
  /** The page's favicon as a `data:image/png` URL, or empty for none (draw the globe). */
  favicon: string;
  /** How far the page has loaded, 0 to 1; meaningful while `loading`. */
  progress: number;
  /** Why the page's renderer is gone, or empty while it runs. */
  crashed: CrashReason;
}

export type CrashReason = "" | "crashed" | "oom" | "killed";
const CRASH_REASONS: readonly string[] = ["", "crashed", "oom", "killed"];

/** What a Chrome can do beyond version 1's commands, as its `hello` lists it (`clearData`). */
export type EngineFeature = string;

/** Find in page's answer: the matches in `tab`, the active one (1-based, 0 for none), and whether the count is final. */
export interface FindResult {
  type: "findResult";
  tab: number;
  matches: number;
  active: number;
  final: boolean;
}

export type EngineMessage =
  | { type: "hello"; version: number; features: EngineFeature[] }
  | { type: "tabs"; tabs: EngineTab[] }
  | FindResult;

/** What `clearData` clears, and from when (Settings › Privacy). */
export type ClearWhat = "history" | "cookies" | "cache";
export type ClearSince = "hour" | "day" | "week" | "all";

export type EngineCommand =
  | { type: "go"; url: string; tab?: number }
  | { type: "back" | "forward" | "reload" | "stop" | "close" | "activate"; tab: number }
  /** The scheme pages are told they prefer; a Chrome from before drops it. */
  | { type: "colorScheme"; scheme: "light" | "dark" }
  /** Quit as the person would, keeping the session for next time. */
  | { type: "quit" }
  /** Clear browsing data from `since` on; only to a Chrome whose `hello` lists `clearData`. */
  | { type: "clearData"; what: ClearWhat[]; since: ClearSince }
  /** Find `text` in `tab`: the same text again goes to the next match (or the previous, `forward: false`). */
  | { type: "find"; tab: number; text: string; forward?: boolean; caseSensitive?: boolean }
  /** Stop finding in `tab`; `activate` clicks the active match (a link). */
  | { type: "stopFind"; tab: number; activate?: boolean };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function parseTab(value: unknown): EngineTab | null {
  if (!isRecord(value)) return null;
  const { id, window, title, url, loading, back, forward, active } = value;
  if (typeof id !== "number" || typeof window !== "number") return null;
  if (typeof title !== "string" || typeof url !== "string") return null;
  if (typeof loading !== "boolean" || typeof back !== "boolean") return null;
  if (typeof forward !== "boolean" || typeof active !== "boolean") return null;
  // A Chrome from before favicons and progress sends neither.
  const favicon = typeof value.favicon === "string" && value.favicon.startsWith("data:image/") ? value.favicon : "";
  const progress = typeof value.progress === "number" ? Math.min(1, Math.max(0, value.progress)) : loading ? 0 : 1;
  const crashed = (CRASH_REASONS.includes(value.crashed as string) ? value.crashed : "") as CrashReason;
  return { id, window, title, url, loading, back, forward, active, favicon, progress, crashed };
}

/** One line from Chrome; null for a malformed or unknown one. */
export function parseEngineLine(line: string): EngineMessage | null {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    return null;
  }
  if (!isRecord(value)) return null;
  if (value.type === "hello" && typeof value.version === "number") {
    // A Chrome from before features lists none.
    const features = Array.isArray(value.features) ? value.features.filter((f): f is string => typeof f === "string") : [];
    return { type: "hello", version: value.version, features };
  }
  if (value.type === "findResult") {
    const { tab, matches, active, final } = value;
    if (typeof tab !== "number" || typeof matches !== "number" || typeof active !== "number") return null;
    return { type: "findResult", tab, matches, active, final: final === true };
  }
  if (value.type === "tabs" && Array.isArray(value.tabs)) {
    const tabs = value.tabs.map(parseTab);
    return tabs.every((tab) => tab !== null) ? { type: "tabs", tabs: tabs as EngineTab[] } : null;
  }
  return null;
}

export function encodeCommand(command: EngineCommand): string {
  return `${JSON.stringify(command)}\n`;
}

/** Splits a stream into lines, keeping the unfinished end for the next chunk. */
export class LineReader {
  #pending = "";

  push(chunk: string): string[] {
    this.#pending += chunk;
    const lines = this.#pending.split("\n");
    this.#pending = lines.pop() ?? "";
    return lines.filter((line) => line.length > 0);
  }
}
