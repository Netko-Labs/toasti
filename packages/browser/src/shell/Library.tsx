/**
 * Downloads and history, drawn in Metal (docs/bridge.md, "Downloads" and
 * "History"): the history view (❖Y), a sheet over the window to search,
 * open, delete and clear by range; the downloads panel (❖J) at the
 * window's top right, with open, show in folder, pause, cancel and retry;
 * and a card at the page's bottom right while a new download runs.
 * `useLibrary` keeps their data from Chrome and asks history for the
 * command bar, whose pages come after the open tabs (`state/commands.ts`).
 */
import { Text, TextInput, View } from "@mirinjs/metal";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Engine } from "../bridge/engine.ts";
import type { Download, DownloadAction, HistoryEntry, ShowWhat } from "../bridge/protocol.ts";
import type { GlassLook } from "../glass.ts";
import { activeTab } from "../state/reduce.ts";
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
  panel: "history" | "downloads" | null,
  dispatch: Dispatch,
): Library {
  const [downloads, setDownloads] = useState<Download[]>([]);
  const [cardId, setCardId] = useState<string | null>(null);
  const [history, setHistory] = useState<HistoryView>({ query: "", entries: [], end: false });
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

  // The history view starts on everything, newest first.
  useEffect(() => {
    if (panel === "history") search("");
  }, [panel, search]);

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
    card: panel === "downloads" ? null : card,
    closeCard: () => setCardId(null),
    act: (download, action) => engine?.send({ type: "download", download, action }),
    history,
    search,
    more: () => {
      const last = history.entries.at(-1);
      if (!last || history.end) return;
      ask({ kind: "view", query: history.query, more: true }, history.query, HISTORY_PAGE, last.time);
    },
    forget: (url) => {
      engine?.send({ type: "historyDelete", urls: [url] });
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
      return { type: "openPanel", panel: what };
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

function hostOf(url: string): string {
  try {
    return new URL(url).host || url;
  } catch {
    return url;
  }
}

function timeOf(time: number): string {
  return new Date(time).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

/** The history view or the downloads panel, as `state.overlay` says, over SpaceOverlays' scrim. */
export function LibraryLayer({
  panel,
  library,
  dispatch,
  look,
  newTab,
}: {
  panel: "history" | "downloads" | null;
  library: Library;
  dispatch: Dispatch;
  look: GlassLook;
  /** Opens a page from history (in a new tab). */
  newTab: (url: string) => void;
}): React.ReactElement | null {
  if (panel === "history") return <HistorySheet library={library} dispatch={dispatch} look={look} open={newTab} />;
  if (panel === "downloads") return <DownloadsPanel library={library} look={look} />;
  return null;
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

function HistorySheet({
  library,
  dispatch,
  look,
  open,
}: {
  library: Library;
  dispatch: Dispatch;
  look: GlassLook;
  open: (url: string) => void;
}): React.ReactElement {
  const theme = useTheme();
  const fieldKeys = useFieldKeys();
  const [clearing, setClearing] = useState(false);
  const { history } = library;
  const rows: React.ReactNode[] = [];
  let day = "";
  for (const entry of history.entries) {
    const label = dayLabel(entry.time);
    if (label !== day) {
      day = label;
      rows.push(
        <View key={`day:${label}:${entry.time}`} style={{ marginTop: SPACE.md, marginLeft: SPACE.sm }}>
          <Text style={{ fontSize: TYPE.caption, fontWeight: "semibold", color: theme.mute }}>{label}</Text>
        </View>,
      );
    }
    rows.push(
      <HistoryRow
        key={`${entry.url}:${entry.time}`}
        entry={entry}
        onOpen={() => {
          open(entry.url);
          dispatch({ type: "closeOverlay" });
        }}
        onForget={() => library.forget(entry.url)}
      />,
    );
  }
  return (
    <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", paddingTop: 56, paddingBottom: 56 }}>
      <Surface label="History" look={look} style={{ width: 640, flex: 1, padding: SPACE.lg, gap: SPACE.md }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: TYPE.body + 2, fontWeight: "semibold", color: theme.ink }}>History</Text>
          </View>
          <SheetButton label="Clear history…" onPress={() => setClearing(!clearing)} />
          <IconButton icon="close" label="Close" onPress={() => dispatch({ type: "closeOverlay" })} />
        </View>
        {clearing ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: TYPE.row, color: theme.ink2 }}>Forget the pages visited in the</Text>
            </View>
            {(
              [
                ["hour", "Last hour"],
                ["day", "Last day"],
                ["all", "All time"],
              ] as const
            ).map(([range, label]) => (
              <SheetButton
                key={range}
                label={label}
                kind="danger"
                onPress={() => {
                  library.clear(clearFrom(range));
                  setClearing(false);
                }}
              />
            ))}
          </View>
        ) : null}
        <TextInput
          value={history.query}
          autoFocus
          placeholder="Search history"
          onChangeText={library.search}
          onKeyPress={fieldKeys}
          style={{
            height: HEIGHT.row,
            fontSize: TYPE.body,
            color: theme.ink,
            placeholderColor: theme.mute,
            backgroundColor: theme.field,
            paddingLeft: SPACE.md,
            paddingRight: SPACE.md,
            borderRadius: RADIUS.control,
            borderColor: theme.line,
            focusBorderColor: theme.focus,
          }}
        />
        <View style={{ flex: 1, overflow: "scroll" }}>
          {rows.length === 0 ? (
            <View style={{ padding: SPACE.md }}>
              <Text style={{ fontSize: TYPE.row, color: theme.mute }}>
                {history.query ? "No pages match." : "Pages you visit show here."}
              </Text>
            </View>
          ) : (
            rows
          )}
          {history.end || history.entries.length === 0 ? null : (
            <View style={{ alignItems: "center", marginTop: SPACE.md }}>
              <SheetButton label="Show more" onPress={library.more} />
            </View>
          )}
        </View>
      </Surface>
    </View>
  );
}

function HistoryRow({
  entry,
  onOpen,
  onForget,
}: {
  entry: HistoryEntry;
  onOpen: () => void;
  onForget: () => void;
}): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="link"
      accessibilityLabel={entry.title || entry.url}
      onPress={onOpen}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: SPACE.sm,
        height: HEIGHT.row,
        paddingHorizontal: SPACE.sm,
        borderRadius: RADIUS.control,
        hoverBackgroundColor: theme.field,
      }}
    >
      <View style={{ width: 64 }}>
        <Text style={{ fontSize: TYPE.caption, color: theme.mute }}>{timeOf(entry.time)}</Text>
      </View>
      <Favicon size={16} />
      <View style={{ flex: 1, flexDirection: "row", gap: SPACE.sm }}>
        <View style={{ flexShrink: 1 }}>
          <Text numberOfLines={1} style={{ fontSize: TYPE.row, color: theme.ink }}>
            {entry.title || entry.url}
          </Text>
        </View>
        <Text numberOfLines={1} style={{ fontSize: TYPE.row, color: theme.mute }}>
          {hostOf(entry.url)}
        </Text>
      </View>
      <IconButton icon="trash" label="Remove from history" onPress={onForget} />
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
        borderRadius: RADIUS.control,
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

function DownloadsPanel({ library, look }: { library: Library; look: GlassLook }): React.ReactElement {
  const theme = useTheme();
  return (
    <View style={{ position: "absolute", top: 52, right: 20 }}>
      <Surface label="Downloads" look={look} style={{ width: 400, maxHeight: 520, padding: SPACE.sm, gap: SPACE.xs }}>
        <View style={{ padding: SPACE.sm }}>
          <Text style={{ fontSize: TYPE.body, fontWeight: "semibold", color: theme.ink }}>Downloads</Text>
        </View>
        <View style={{ overflow: "scroll" }}>
          {library.downloads.length === 0 ? (
            <View style={{ padding: SPACE.sm }}>
              <Text style={{ fontSize: TYPE.row, color: theme.mute }}>
                Files you download show here, and are saved in your Downloads folder.
              </Text>
            </View>
          ) : (
            library.downloads.map((d) => <DownloadRow key={d.id} d={d} act={library.act} />)
          )}
        </View>
      </Surface>
    </View>
  );
}

/** A new download, for the page's bottom right (the caller places it); the panel shows them all. */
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
              dispatch({ type: "openPanel", panel: "downloads" });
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
