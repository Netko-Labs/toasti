/**
 * History (`toasti:history`, ❖Y), one of Toasti's own pages, as the
 * canvas's History board: the title with a search and Clear…, the Space
 * chips (All Spaces, then yours: a page shows under the Spaces it was seen
 * in, `state/visits.ts`), and the pages by day in cards, each with its time,
 * favicon, title and site, and on hover "Copy clean link" and "Remove from
 * history". A press opens the page in a new tab. Chrome answers the
 * searches (`useLibrary`); 100 pages come at a time, and "Show more" asks
 * for older ones.
 */
import { Text, View } from "@mirinjs/metal";
import { useEffect, useRef, useState } from "react";
import type { HistoryEntry } from "../bridge/protocol.ts";
import { cleanLink } from "../state/clean-link.ts";
import { stubHistory } from "../state/stub-library.ts";
import type { Action, BrowserState } from "../state/types.ts";
import { loadVisits, noteVisits, seenIn, type Visits, writeVisits } from "../state/visits.ts";
import { SPACE, TYPE, useTheme } from "../theme.ts";
import { useCopy } from "./clipboard.ts";
import { clearFrom, hostOf, type Library, timeOf } from "./Library.tsx";
import { EmptyNote, GhostButton, PageButton, PageCard, PageFrame, PageHead, PageSearch, SectionLabel } from "./page-parts.tsx";
import { Favicon, SpaceMark } from "./parts.tsx";

const startOfDay = (time: number): number => {
  const date = new Date(time);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
};

/** A day's title: "Today · Monday 14 December", "Yesterday · …", or the date. */
export function historyDay(time: number, now = Date.now()): string {
  const date = new Date(time).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
  const days = Math.round((startOfDay(now) - startOfDay(time)) / 86_400_000);
  if (days === 0) return `Today · ${date}`;
  if (days === 1) return `Yesterday · ${date}`;
  return date;
}

/** The pages, newest first, in their days. */
export function historyDays(entries: readonly HistoryEntry[], now = Date.now()): { title: string; entries: HistoryEntry[] }[] {
  const days: { title: string; entries: HistoryEntry[] }[] = [];
  for (const entry of entries) {
    const title = historyDay(entry.time, now);
    const last = days.at(-1);
    if (last?.title === title) last.entries.push(entry);
    else days.push({ title, entries: [entry] });
  }
  return days;
}

/** The favicons of the open tabs, by site: history has none of its own. */
export function faviconsBySite(state: BrowserState): Map<string, string> {
  const icons = new Map<string, string>();
  for (const space of state.spaces) {
    for (const tab of space.tabs) if (tab.favicon && !icons.has(hostOf(tab.url))) icons.set(hostOf(tab.url), tab.favicon);
  }
  return icons;
}

export function HistoryPage({
  state,
  dispatch,
  library,
  visits,
}: {
  state: BrowserState;
  dispatch: (action: Action) => void;
  library: Library;
  visits: Visits;
}): React.ReactElement {
  const theme = useTheme();
  const copy = useCopy();
  const [space, setSpace] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);
  const { history } = library;
  const spaces = state.spaces.filter((s) => !s.agent);
  const shown = history.entries.filter((entry) => seenIn(visits, entry.url, space));
  const days = historyDays(shown);
  const icons = faviconsBySite(state);
  const open = (url: string): void => dispatch({ type: "go", text: url, newTab: true });
  return (
    <PageFrame>
      <PageHead title="History">
        <PageSearch value={history.query} hint="Search history" width={260} onChange={library.search} />
        <PageButton label="Clear…" icon="trash" onPress={() => setClearing(!clearing)} />
      </PageHead>
      {clearing ? (
        <View style={{ marginTop: SPACE.lg }}>
          <PageCard>
            <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: SPACE.sm, minHeight: 54, paddingVertical: 10, paddingHorizontal: SPACE.lg }}>
              <View style={{ flex: 1, minWidth: 200 }}>
                <Text style={{ fontSize: TYPE.body, fontWeight: "medium", color: theme.ink }}>Forget the pages you visited in the</Text>
              </View>
              {(
                [
                  ["hour", "Last hour"],
                  ["day", "Last day"],
                  ["all", "All time"],
                ] as const
              ).map(([range, label]) => (
                <PageButton
                  key={range}
                  label={label}
                  kind="danger"
                  height={30}
                  onPress={() => {
                    library.clear(clearFrom(range));
                    setClearing(false);
                  }}
                />
              ))}
              <PageButton label="Cancel" height={30} onPress={() => setClearing(false)} />
            </View>
          </PageCard>
        </View>
      ) : null}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: SPACE.sm, marginTop: 18 }}>
        <Chip label="All Spaces" on={space === null} onPress={() => setSpace(null)} />
        {spaces.map((s) => (
          <Chip key={s.id} label={s.name} on={space === s.id} onPress={() => setSpace(s.id)}>
            <SpaceMark space={s} size={15} on={space === s.id} />
          </Chip>
        ))}
      </View>
      {days.map((day) => (
        <View key={day.title}>
          <SectionLabel text={day.title}>
            <Text style={{ fontSize: TYPE.caption, fontWeight: "medium", color: theme.mute }}>
              {`${day.entries.length} ${day.entries.length === 1 ? "page" : "pages"}`}
            </Text>
          </SectionLabel>
          <PageCard>
            {day.entries.map((entry, index) => (
              <HistoryRow
                key={`${entry.url}:${entry.time}`}
                entry={entry}
                first={index === 0}
                favicon={icons.get(hostOf(entry.url))}
                onOpen={() => open(entry.url)}
                onCopy={() => copy(cleanLink(entry.url))}
                onForget={() => library.forget(entry.url)}
              />
            ))}
          </PageCard>
        </View>
      ))}
      {days.length === 0 ? (
        history.query ? (
          <EmptyNote title={`No page matches “${history.query.trim()}”`} note="Try a word from its title or its site." />
        ) : space !== null ? (
          <EmptyNote title="Nothing from this Space yet" note="Pages show here once you visit them in it." />
        ) : (
          <EmptyNote title="No history yet" note="Pages you visit show here, by day." />
        )
      ) : null}
      {history.end || history.entries.length === 0 ? null : (
        <View style={{ alignItems: "center", marginTop: SPACE.lg }}>
          <PageButton label="Show more" onPress={library.more} />
        </View>
      )}
    </PageFrame>
  );
}

function Chip({ label, on, onPress, children }: { label: string; on: boolean; onPress: () => void; children?: React.ReactNode }): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ checked: on }}
      onPress={onPress}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        height: 28,
        paddingLeft: children ? 9 : SPACE.md,
        paddingRight: SPACE.md,
        borderRadius: 14,
        backgroundColor: on ? theme.accentWash : theme.pageField,
        hoverBackgroundColor: on ? undefined : theme.pageHover,
      }}
    >
      {children}
      <Text style={{ fontSize: TYPE.caption, fontWeight: "semibold", color: on ? theme.accentInk : theme.mute }}>{label}</Text>
    </View>
  );
}

function HistoryRow({
  entry,
  first,
  favicon,
  onOpen,
  onCopy,
  onForget,
}: {
  entry: HistoryEntry;
  first: boolean;
  favicon?: string;
  onOpen: () => void;
  onCopy: () => void;
  onForget: () => void;
}): React.ReactElement {
  const theme = useTheme();
  const [hover, setHover] = useState(false);
  return (
    <View
      accessibilityRole="link"
      accessibilityLabel={entry.title || entry.url}
      onPress={onOpen}
      onHoverChange={setHover}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: SPACE.md,
        height: 44,
        paddingLeft: SPACE.lg,
        paddingRight: SPACE.sm,
        borderTopWidth: first ? 0 : 1,
        borderColor: theme.pageLine,
        backgroundColor: hover ? theme.pageField : undefined,
      }}
    >
      <View style={{ width: 64, flexShrink: 0 }}>
        <Text style={{ fontSize: TYPE.caption, fontWeight: "medium", color: theme.mute }}>{timeOf(entry.time)}</Text>
      </View>
      <Favicon favicon={favicon} size={18} />
      <View style={{ flexShrink: 1 }}>
        <Text numberOfLines={1} style={{ fontSize: TYPE.body, fontWeight: "medium", color: theme.ink }}>
          {entry.title || entry.url}
        </Text>
      </View>
      <View style={{ flexShrink: 0 }}>
        <Text numberOfLines={1} style={{ fontSize: TYPE.caption, fontWeight: "medium", color: theme.mute }}>
          {hostOf(entry.url)}
        </Text>
      </View>
      <View style={{ flex: 1 }} />
      {hover ? (
        <>
          <GhostButton icon="link" label="Copy clean link" onPress={onCopy} />
          <GhostButton icon="trash" label="Remove from history" onPress={onForget} />
        </>
      ) : null}
    </View>
  );
}

/**
 * The record of which Spaces each page was seen in (`state/visits.ts`):
 * read once from `path`, noted as the Spaces' tabs change, and written a
 * moment after (only with Chrome: the stub's demo tabs aren't kept).
 */
export function useVisits(spaces: BrowserState["spaces"], keep: boolean, path: string): Visits {
  // The stub's invented pages come with their Spaces (`state/stub-library.ts`).
  const [visits, setVisits] = useState<Visits>(() => (keep ? loadVisits(path) : stubHistory(Date.now()).visits));
  useEffect(() => {
    if (keep) setVisits((was) => noteVisits(was, spaces));
  }, [spaces, keep]);
  const first = useRef(visits);
  useEffect(() => {
    if (!keep || visits === first.current) return;
    const timer = setTimeout(() => writeVisits(visits, path), VISITS_SAVE_MS);
    return () => clearTimeout(timer);
  }, [visits, keep, path]);
  return visits;
}

const VISITS_SAVE_MS = 2000;
