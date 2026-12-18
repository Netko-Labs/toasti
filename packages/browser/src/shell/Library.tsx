/**
 * Downloads and history from Chrome (docs/bridge.md, "Downloads" and
 * "History"): `useLibrary` keeps their data and asks history for the
 * History page (`HistoryPage.tsx`, ❖Y) and for the command bar, whose pages
 * come after the open tabs (`state/commands.ts`); the Downloads page
 * (`DownloadsPage.tsx`, ❖J) lists the downloads; and a card at the page's
 * bottom right shows a new download while it runs.
 */
import { Text, TextInput, View } from "@mirinjs/metal";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Engine } from "../bridge/engine.ts";
import type { Download, DownloadAction, HistoryEntry, ShowWhat } from "../bridge/protocol.ts";
import type { GlassLook } from "../glass.ts";
import { activeTab } from "../state/reduce.ts";
import { stubDownloads, stubHistory } from "../state/stub-library.ts";
import type { Action, BrowserState, CommandState } from "../state/types.ts";
import { HEIGHT, RADIUS, SHADOW, SPACE, TYPE, useTheme } from "../theme.ts";
import { Icon, type IconName } from "./icons.tsx";
import { Favicon, GlassTint, IconButton, SheetButton } from "./parts.tsx";
import { useFieldKeys } from "./field-keys.ts";

type Dispatch = (action: Action) => void;

/** How far the downloads in progress are together, 0 to 1 (0 while their sizes are unknown), or null when none runs. */
export function downloadProgress(downloads: readonly Download[]): number | null {
  const going = downloads.filter((d) => d.state === "progress");
  if (going.length === 0) return null;
  const total = going.reduce((sum, d) => sum + Math.max(0, d.total), 0);
  if (total <= 0) return 0;
  return Math.min(1, going.reduce((sum, d) => sum + Math.max(0, d.received), 0) / total);
}

/** A card for a new download goes this long after it ends. */
const CARD_MS = 6000;
const HISTORY_PAGE = 100;
const BAR_HITS = 12;

export interface HistoryView {
  query: string;
  entries: HistoryEntry[];
  /** Nothing older to load. */
  end: boolean;
}

export interface Library {
  downloads: Download[];
  /** The download a card shows: a new one, until a while after it ends. */
  card: Download | null;
  closeCard(): void;
  act(download: string, action: DownloadAction): void;
  history: HistoryView;
  search(query: string): void;
  more(): void;
  forget(url: string): void;
  /** Forgets the visits since `from` (ms since the epoch; 0 is all time). */
  clear(from: number): void;
}

type Pending = { kind: "bar"; query: string } | { kind: "view"; query: string; more: boolean };

export function useLibrary(
  engine: Engine | undefined,
  command: CommandState | null,
  /** Which of the Library's pages is shown: History asks for its list, Downloads hides the card. */
  page: "history" | "downloads" | null,
  dispatch: Dispatch,
): Library {
  // The stub (no Chrome) shows invented pages and files (`state/stub-library.ts`).
  const [downloads, setDownloads] = useState<Download[]>(() => (engine ? [] : stubDownloads(Date.now())));
  const [cardId, setCardId] = useState<string | null>(null);
  const [history, setHistory] = useState<HistoryView>({ query: "", entries: [], end: false });
  const stub = useRef(engine ? null : stubHistory(Date.now()).entries);
  const pending = useRef(new Map<number, Pending>());
  const nextRequest = useRef(1);
  // The downloads already known: Chrome's first list is the past, not new ones.
  const seen = useRef<Set<string> | null>(null);
  const viewQuery = useRef("");

  const ask = useCallback(
    (want: Pending, text: string, max: number, before?: number) => {
      if (!engine) return;
      const request = nextRequest.current++;
      pending.current.set(request, want);
      engine.send({ type: "history", request, text, max, ...(before ? { before } : {}) });
    },
    [engine],
  );
  const search = useCallback(
    (query: string) => {
      viewQuery.current = query;
      const words = query.toLowerCase().split(/\s+/).filter(Boolean);
      const pages = stub.current;
      if (pages) {
        const entries = pages.filter((entry) => words.every((word) => `${entry.title} ${entry.url}`.toLowerCase().includes(word)));
        return setHistory({ query, entries, end: true });
      }
      setHistory((was) => ({ ...was, query }));
      ask({ kind: "view", query, more: false }, query, HISTORY_PAGE);
    },
    [ask],
  );

  useEffect(
    () =>
      engine?.onLibrary((message) => {
        if (message.type === "downloads") {
          const known = seen.current;
          const fresh = known ? message.downloads.find((d) => !known.has(d.id) && d.state === "progress") : undefined;
          seen.current = new Set(message.downloads.map((d) => d.id));
          if (fresh) setCardId(fresh.id);
          setDownloads(message.downloads);
        } else if (message.type === "historyResults") {
          const want = pending.current.get(message.request);
          pending.current.delete(message.request);
          if (!want) return;
          if (want.kind === "bar") {
            dispatch({ type: "historyHits", query: want.query, hits: message.entries });
          } else if (want.query === viewQuery.current) {
            setHistory((was) => ({
              query: want.query,
              entries: want.more ? [...was.entries, ...message.entries] : message.entries,
              end: message.end || message.entries.length === 0,
            }));
          }
        } else if (message.type === "historyChanged") {
          ask({ kind: "view", query: viewQuery.current, more: false }, viewQuery.current, HISTORY_PAGE);
        }
      }),
    [engine, dispatch, ask],
  );

  // History starts on everything, newest first, each time it is shown.
  useEffect(() => {
    if (page === "history") search("");
  }, [page, search]);

  // The command bar asks history as the person types, once they pause.
  const barQuery = command?.mode === "go" ? command.query.trim() : "";
  useEffect(() => {
    if (barQuery === "") return;
    const timer = setTimeout(() => ask({ kind: "bar", query: barQuery }, barQuery, BAR_HITS), 60);
    return () => clearTimeout(timer);
  }, [barQuery, ask]);

  // A card stays while its download runs, and a while after.
  const card = downloads.find((d) => d.id === cardId) ?? null;
  const running = card?.state === "progress";
  useEffect(() => {
    if (!cardId || running) return;
    const timer = setTimeout(() => setCardId(null), CARD_MS);
    return () => clearTimeout(timer);
  }, [cardId, running]);

  return {
    downloads,
    card: page === "downloads" ? null : card,
    closeCard: () => setCardId(null),
    act: (download, action) => {
      if (engine) return engine.send({ type: "download", download, action });
      if (action === "remove") setDownloads((was) => was.filter((d) => d.id !== download));
    },
    history,
    search,
    more: () => {
      const last = history.entries.at(-1);
      if (!last || history.end) return;
      ask({ kind: "view", query: history.query, more: true }, history.query, HISTORY_PAGE, last.time);
    },
    forget: (url) => {
      engine?.send({ type: "historyDelete", urls: [url] });
      if (stub.current) stub.current = stub.current.filter((entry) => entry.url !== url);
      setHistory((was) => ({ ...was, entries: was.entries.filter((entry) => entry.url !== url) }));
    },
    clear: (from) => engine?.send({ type: "historyClear", from, to: 0 }),
  };
}

/**
 * What the shell does for a Chrome command it takes (`show`): Chrome's
 * Ctrl+H, Ctrl+J, Ctrl+F, Ctrl+L and Ctrl+T while the page has the keys.
 * Settings and clearing browsing data are the internal pages' (null until
 * they come).
 */
export function showAction(what: ShowWhat, state: BrowserState): Action | null {
  switch (what) {
    case "history":
    case "downloads":
      return { type: "openPage", page: what };
    case "find":
      return activeTab(state) ? { type: "openFind" } : null;
    case "findNext":
    case "findPrevious":
      return state.find ? { type: "findStep", by: what === "findNext" ? 1 : -1 } : activeTab(state) ? { type: "openFind" } : null;
    case "address":
      return { type: "openCommand", newTab: false, address: true };
    case "newTab":
      return { type: "newTab" };
    // Chrome's settings and its "Clear browsing data" are Toasti's Settings (Privacy clears).
    case "settings":
    case "clearBrowsingData":
      return { type: "openPage", page: "settings" };
    default:
      return null;
  }
}

/** 1.2 MB, 340 KB, 12 B. */
export function formatBytes(bytes: number): string {
  if (bytes < 1000) return `${Math.round(bytes)} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1000;
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000;
    unit++;
  }
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
}

/** A download's line under its name. */
export function downloadStatus(d: Download): string {
  if (d.danger === "malicious") return "Blocked: this file is dangerous";
  if (d.danger === "warn" && d.state === "progress") return "This file may harm your computer";
  switch (d.state) {
    case "progress": {
      if (d.paused) return d.total > 0 ? `Paused, ${formatBytes(d.received)} of ${formatBytes(d.total)}` : "Paused";
      const done = d.total > 0 ? `${formatBytes(d.received)} of ${formatBytes(d.total)}` : formatBytes(d.received);
      return d.speed > 0 ? `${done}, ${formatBytes(d.speed)}/s` : done;
    }
    case "complete":
      return d.removed ? "Moved or deleted" : formatBytes(d.total || d.received);
    case "cancelled":
      return "Cancelled";
    case "interrupted":
      return "Failed";
  }
}

/** "Today", "Yesterday", or the date, for history's day headers. */
export function dayLabel(time: number, now = Date.now()): string {
  const day = (t: number) => {
    const date = new Date(t);
    return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  };
  const days = Math.round((day(now) - day(time)) / 86_400_000);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  return new Date(time).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
}

/** The ranges "Clear history" offers, as the time each starts. */
export function clearFrom(range: "hour" | "day" | "all", now = Date.now()): number {
  if (range === "hour") return now - 3_600_000;
  if (range === "day") return now - 86_400_000;
  return 0;
}

export function hostOf(url: string): string {
  try {
    return new URL(url).host || url;
  } catch {
    return url;
  }
}

export function timeOf(time: number): string {
  return new Date(time).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

function Surface({
  label,
  look,
  style,
  children,
}: {
  label: string;
  look: GlassLook;
  style: Record<string, unknown>;
  children: React.ReactNode;
}): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="dialog"
      accessibilityLabel={label}
      occlude
      material={look.material}
      materialTint={look.materialTint}
      style={{
        borderRadius: RADIUS.sheet,
        borderWidth: 1,
        borderColor: theme.popLine,
        backgroundColor: look.solid,
        shadow: SHADOW.sheet,
        ...style,
      }}
    >
      <GlassTint color={look.tint} radius={RADIUS.sheet - 1} />
      {children}
    </View>
  );
}

/** The file's icon, bare: what it is at a glance. */
function FileTile({ d }: { d: Download }): React.ReactElement {
  const theme = useTheme();
  const bad = d.danger !== "" || d.state === "interrupted";
  const icon: IconName = bad ? "alert" : d.state === "progress" ? "download" : "file";
  return (
    <View
      style={{
        width: 32,
        height: 32,
        flexShrink: 0,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Icon name={icon} size={22} color={bad ? theme.danger : theme.mute} />
    </View>
  );
}

function Progress({ d }: { d: Download }): React.ReactElement | null {
  const theme = useTheme();
  if (d.state !== "progress" || d.danger !== "") return null;
  const share = d.total > 0 ? Math.min(1, d.received / d.total) : 0;
  return (
    <View style={{ height: 3, borderRadius: 2, backgroundColor: theme.field, overflow: "hidden" }}>
      <View style={{ width: `${Math.round(share * 100)}%`, height: 3, backgroundColor: theme.accent }} />
    </View>
  );
}

function DownloadRow({ d, act }: { d: Download; act: Library["act"] }): React.ReactElement {
  const theme = useTheme();
  const done = d.state === "complete" && !d.removed;
  const buttons: React.ReactNode[] = [];
  if (d.danger !== "" && d.state === "progress") {
    if (d.danger === "warn") buttons.push(<SheetButton key="keep" label="Keep" onPress={() => act(d.id, "keep")} />);
    buttons.push(<SheetButton key="discard" label="Delete" kind="danger" onPress={() => act(d.id, "discard")} />);
  } else if (d.state === "progress") {
    buttons.push(
      d.paused ? (
        <IconButton key="resume" icon="play" label="Resume" onPress={() => act(d.id, "resume")} />
      ) : (
        <IconButton key="pause" icon="pause" label="Pause" onPress={() => act(d.id, "pause")} />
      ),
      <IconButton key="cancel" icon="close" label="Cancel" onPress={() => act(d.id, "cancel")} />,
    );
  } else {
    if (done) buttons.push(<IconButton key="show" icon="folder" label="Show in folder" onPress={() => act(d.id, "show")} />);
    if (d.state === "cancelled" || d.state === "interrupted") {
      buttons.push(<IconButton key="retry" icon="reload" label="Retry" onPress={() => act(d.id, "retry")} />);
    }
    buttons.push(<IconButton key="remove" icon="close" label="Remove from list" onPress={() => act(d.id, "remove")} />);
  }
  return (
    <View
      accessibilityRole="button"
      accessibilityLabel={done ? `Open ${d.name}` : d.name}
      onPress={done ? () => act(d.id, "open") : undefined}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: SPACE.sm,
        padding: SPACE.sm,
        borderRadius: RADIUS.frame,
        hoverBackgroundColor: done ? theme.field : undefined,
      }}
    >
      <FileTile d={d} />
      <View style={{ flex: 1, gap: 3 }}>
        <Text numberOfLines={1} style={{ fontSize: TYPE.row, color: theme.ink }}>
          {d.name || hostOf(d.url)}
        </Text>
        <Progress d={d} />
        <Text
          numberOfLines={1}
          style={{ fontSize: TYPE.caption, color: d.danger !== "" || d.state === "interrupted" ? theme.danger : theme.mute }}
        >
          {downloadStatus(d)}
        </Text>
      </View>
      {buttons}
    </View>
  );
}

/** A new download, for the page's bottom right (the caller places it); the Downloads page shows them all. */
export function DownloadCard({
  library,
  dispatch,
  look,
}: {
  library: Library;
  dispatch: Dispatch;
  look: GlassLook;
}): React.ReactElement | null {
  const theme = useTheme();
  const d = library.card;
  if (!d) return null;
  return (
    <View>
      <Surface label={`Downloading ${d.name}`} look={look} style={{ width: 360, padding: SPACE.xs }}>
        <DownloadRow d={d} act={library.act} />
        <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: SPACE.xs, paddingHorizontal: SPACE.sm, paddingBottom: SPACE.xs }}>
          <View
            accessibilityRole="button"
            accessibilityLabel="All downloads"
            onPress={() => {
              library.closeCard();
              dispatch({ type: "openPage", page: "downloads" });
            }}
            style={{ paddingHorizontal: SPACE.sm, height: HEIGHT.small, justifyContent: "center", borderRadius: RADIUS.control, hoverBackgroundColor: theme.field }}
          >
            <Text style={{ fontSize: TYPE.caption, fontWeight: "semibold", color: theme.accentInk }}>All downloads</Text>
          </View>
        </View>
      </Surface>
    </View>
  );
}
