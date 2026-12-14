/**
 * Downloads (`toasti:downloads`, ❖J), one of Toasti's own pages, as the
 * canvas's Downloads board: the title with a search and "Open folder",
 * then In progress (pause or resume, cancel), and the rest by the day they
 * started (show in folder, or Try again for a failed one, and remove from
 * the list), with "Clear the list" over them. A finished file opens on a
 * press. A file Chrome warns about waits for Keep or Delete; a malicious
 * one can only be deleted. Chrome's downloads, through `useLibrary`.
 */
import { Text, View } from "@mirinjs/metal";
import { useState } from "react";
import type { Download } from "../bridge/protocol.ts";
import { homeShort } from "../state/folders.ts";
import { SPACE, TYPE, useTheme } from "../theme.ts";
import { useOpenPath } from "./clipboard.ts";
import { historyDay } from "./HistoryPage.tsx";
import { Icon, type IconName } from "./icons.tsx";
import { downloadStatus, formatBytes, hostOf, type Library, timeOf } from "./Library.tsx";
import { EmptyNote, GhostButton, PageButton, PageCard, PageFrame, PageHead, PageSearch, SectionLabel } from "./page-parts.tsx";

const ICONS: [RegExp, IconName][] = [
  [/\.pdf$/i, "file-pdf"],
  [/\.(mp3|flac|wav|ogg|oga|m4a|aac|opus)$/i, "file-audio"],
  [/\.(csv|tsv)$/i, "file-csv"],
  [/\.(png|jpe?g|gif|webp|avif|svg|heic|bmp)$/i, "file-image"],
  [/\.(xlsx?|ods|numbers)$/i, "file-xls"],
  [/\.(zip|gz|tgz|tar|7z|rar|xz|bz2|zst)$/i, "file-zip"],
];

/** The file's icon, by its kind. */
export function fileIcon(name: string): IconName {
  return ICONS.find(([pattern]) => pattern.test(name))?.[1] ?? "file";
}

/** "3 seconds left", "4 minutes left", or nothing while the speed or size is unknown. */
export function timeLeft(d: Download): string | null {
  if (d.state !== "progress" || d.paused || d.speed <= 0 || d.total <= 0) return null;
  const seconds = Math.max(1, Math.round((d.total - d.received) / d.speed));
  if (seconds < 60) return `${seconds} ${seconds === 1 ? "second" : "seconds"} left`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} ${minutes === 1 ? "minute" : "minutes"} left`;
  const hours = Math.round(minutes / 60);
  return `${hours} ${hours === 1 ? "hour" : "hours"} left`;
}

/** A download's line under its name: how far it is and how fast, or its size, site and time. */
export function downloadMeta(d: Download): string {
  if (d.danger !== "") return downloadStatus(d);
  switch (d.state) {
    case "progress": {
      if (d.paused) return d.total > 0 ? `Paused · ${formatBytes(d.received)} of ${formatBytes(d.total)}` : "Paused";
      const done = d.total > 0 ? `${formatBytes(d.received)} of ${formatBytes(d.total)}` : formatBytes(d.received);
      return [done, d.speed > 0 ? `${formatBytes(d.speed)}/s` : null, timeLeft(d)].filter(Boolean).join(" · ");
    }
    case "complete":
      return d.removed ? `Moved or deleted · ${hostOf(d.url)}` : `${formatBytes(d.total || d.received)} · ${hostOf(d.url)} · ${timeOf(d.started)}`;
    case "cancelled":
      return `Cancelled · ${hostOf(d.url)}`;
    case "interrupted":
      return "Failed: it stopped before the end";
  }
}

/** The downloads matching a search, in progress first, then the rest in their days. */
export function downloadGroups(downloads: readonly Download[], query: string, now = Date.now()): { title: string; downloads: Download[] }[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const matching = downloads.filter((d) => {
    const text = `${d.name} ${hostOf(d.url)}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
  const groups: { title: string; downloads: Download[] }[] = [];
  const going = matching.filter((d) => d.state === "progress");
  if (going.length > 0) groups.push({ title: "In progress", downloads: going });
  for (const d of matching.filter((d) => d.state !== "progress")) {
    const title = historyDay(d.started, now).split(" · ")[0] as string;
    const last = groups.at(-1);
    if (last && last.title === title && last.title !== "In progress") last.downloads.push(d);
    else groups.push({ title, downloads: [d] });
  }
  return groups;
}

export function DownloadsPage({
  library,
  folder,
  home,
}: {
  library: Library;
  /** Where Chrome saves downloads, once it has said. */
  folder?: string;
  home?: string;
}): React.ReactElement {
  const openPath = useOpenPath();
  const [query, setQuery] = useState("");
  const groups = downloadGroups(library.downloads, query);
  const finished = library.downloads.filter((d) => d.state !== "progress");
  const firstDone = groups.find((group) => group.title !== "In progress")?.title;
  const clearList = (): void => {
    for (const d of finished) library.act(d.id, "remove");
  };
  return (
    <PageFrame>
      <PageHead title="Downloads">
        <PageSearch value={query} hint="Search downloads" width={240} onChange={setQuery} />
        {openPath && folder ? <PageButton label="Open folder" icon="folder" onPress={() => openPath(folder)} /> : null}
      </PageHead>
      {groups.map((group) => (
        <View key={group.title}>
          <SectionLabel text={group.title}>
            {group.title === firstDone && query === "" ? <ClearList onPress={clearList} /> : null}
          </SectionLabel>
          <PageCard>
            {group.downloads.map((d, index) => (
              <DownloadRow key={d.id} d={d} first={index === 0} act={library.act} />
            ))}
          </PageCard>
        </View>
      ))}
      {groups.length === 0 ? (
        query ? (
          <EmptyNote title={`No download matches “${query.trim()}”`} note="Try a word from the file's name or its site." />
        ) : (
          <EmptyNote
            title="No downloads yet"
            note={folder ? `Files you download are saved in ${home ? homeShort(folder, home) : folder}.` : "Files you download show here."}
          />
        )
      ) : null}
    </PageFrame>
  );
}

function ClearList({ onPress }: { onPress: () => void }): React.ReactElement {
  const theme = useTheme();
  return (
    <View accessibilityRole="button" accessibilityLabel="Clear the list" onPress={onPress}>
      <Text style={{ fontSize: TYPE.caption, fontWeight: "semibold", color: theme.accentInk }}>Clear the list</Text>
    </View>
  );
}

function Bar({ d }: { d: Download }): React.ReactElement | null {
  const theme = useTheme();
  if (d.state !== "progress" || d.danger !== "") return null;
  const share = d.total > 0 ? Math.min(1, d.received / d.total) : 0;
  return (
    <View style={{ height: 4, maxWidth: 420, marginTop: 3, marginBottom: 3, borderRadius: 2, backgroundColor: theme.pageHover, overflow: "hidden" }}>
      <View style={{ width: `${Math.round(share * 100)}%`, height: 4, borderRadius: 2, backgroundColor: d.paused ? theme.mute : theme.accentInk }} />
    </View>
  );
}

function DownloadRow({ d, first, act }: { d: Download; first: boolean; act: Library["act"] }): React.ReactElement {
  const theme = useTheme();
  const done = d.state === "complete" && !d.removed;
  const bad = d.danger !== "" || d.state === "interrupted";
  const actions: React.ReactNode[] = [];
  if (d.danger !== "" && d.state === "progress") {
    if (d.danger === "warn") actions.push(<PageButton key="keep" label="Keep" height={30} onPress={() => act(d.id, "keep")} />);
    actions.push(<PageButton key="discard" label="Delete" kind="danger" height={30} onPress={() => act(d.id, "discard")} />);
  } else if (d.state === "progress") {
    actions.push(
      d.paused ? (
        <PageButton key="resume" label="Resume" height={30} onPress={() => act(d.id, "resume")} />
      ) : (
        <GhostButton key="pause" icon="pause" label="Pause" onPress={() => act(d.id, "pause")} />
      ),
      <GhostButton key="cancel" icon="close" label="Cancel" onPress={() => act(d.id, "cancel")} />,
    );
  } else {
    if (d.state === "interrupted" || d.state === "cancelled") {
      actions.push(<PageButton key="retry" label="Try again" height={30} onPress={() => act(d.id, "retry")} />);
    }
    if (done) actions.push(<GhostButton key="show" icon="folder" label="Show in folder" onPress={() => act(d.id, "show")} />);
    actions.push(<GhostButton key="remove" icon="close" label="Remove from the list" onPress={() => act(d.id, "remove")} />);
  }
  return (
    <View
      accessibilityRole="button"
      accessibilityLabel={done ? `Open ${d.name}` : d.name}
      onPress={done ? () => act(d.id, "open") : undefined}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 14,
        minHeight: 64,
        paddingVertical: SPACE.sm,
        paddingLeft: SPACE.lg,
        paddingRight: SPACE.md,
        borderTopWidth: first ? 0 : 1,
        borderColor: theme.pageLine,
        hoverBackgroundColor: done ? theme.pageField : undefined,
      }}
    >
      <View style={{ width: 36, height: 36, flexShrink: 0, alignItems: "center", justifyContent: "center" }}>
        <Icon name={bad ? "alert" : fileIcon(d.name)} size={28} color={bad ? theme.danger : theme.mute} />
      </View>
      <View style={{ flex: 1, gap: 3 }}>
        <Text numberOfLines={1} style={{ fontSize: TYPE.body, fontWeight: "semibold", color: theme.ink }}>
          {d.name || hostOf(d.url)}
        </Text>
        <Bar d={d} />
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          {bad ? <Icon name="alert" size={12} color={theme.danger} weight="bold" /> : null}
          <Text numberOfLines={1} style={{ fontSize: TYPE.caption, fontWeight: "medium", color: bad ? theme.danger : theme.mute }}>
            {downloadMeta(d)}
          </Text>
        </View>
      </View>
      {actions}
    </View>
  );
}
