/**
 * Chrome's reading list, the shell's "Read later" (docs/bridge.md, "Reading list"): pages kept to
 * read, each read or not. Chrome owns it and sends it whole after every change, whoever made it,
 * so the actions that change it only ask (`bridge/library-commands.ts`); without Chrome the stub
 * keeps its own and does what Chrome would (`stubReadingListChange`). Pure, so it is tested
 * without drawing.
 */
import type { CommandItem } from "./commands.ts";

/** A page on the reading list. Times are ms since the epoch; `updated`: last read, renamed, …. */
export interface ReadingEntry {
  url: string;
  title: string;
  read: boolean;
  added: number;
  updated: number;
}

export type ReadingListAction =
  /** Chrome's reading list, after a change. */
  | { type: "engineReadingList"; entries: ReadingEntry[] }
  /** Keep `url` to read later (a web page's address), unread; one already there stays as it is. */
  | { type: "readLater"; url: string; title: string }
  | { type: "removeReadLater"; url: string }
  /** Mark `url` read, or unread again. */
  | { type: "markRead"; url: string; read: boolean }
  /** A page's menu in the Library's Read later, at the pointer. */
  | { type: "openReadingMenu"; url: string; x: number; y: number };

export const READING_LIST_ACTIONS: readonly string[] = ["engineReadingList", "readLater", "removeReadLater", "markRead", "openReadingMenu"];

/** A page the reading list keeps: Chrome's keeps http and https only. */
export function readable(url: string): boolean {
  return /^https?:\/\//.test(url);
}

/** Chrome's `readingList` message's entries, the bad ones left out. */
export function parseReadingList(value: unknown): ReadingEntry[] | null {
  if (typeof value !== "object" || value === null || !Array.isArray((value as { entries?: unknown }).entries)) return null;
  const out: ReadingEntry[] = [];
  for (const item of (value as { entries: unknown[] }).entries) {
    if (typeof item !== "object" || item === null) continue;
    const { url, title, read, added, updated } = item as Record<string, unknown>;
    if (typeof url !== "string" || !readable(url)) continue;
    const num = (n: unknown): number => (typeof n === "number" && Number.isFinite(n) ? n : 0);
    out.push({ url, title: typeof title === "string" ? title : "", read: read === true, added: num(added), updated: num(updated) });
  }
  return out;
}

/** The entry for `url`, if it is on the list. */
export function readingEntry(list: readonly ReadingEntry[] | undefined, url: string): ReadingEntry | undefined {
  return list?.find((entry) => entry.url === url);
}

/** What "Read later" shows: the unread first, each part newest first. */
export function readingOrder(list: readonly ReadingEntry[]): ReadingEntry[] {
  return [...list].sort((a, b) => Number(a.read) - Number(b.read) || b.added - a.added);
}

/** The list as the Library shows it for the search `text` (title or address): unread, then read, each newest first. */
export function readingSections(list: readonly ReadingEntry[] | undefined, text = ""): { unread: ReadingEntry[]; read: ReadingEntry[] } {
  const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const found = (list ?? []).filter((entry) => {
    const hay = `${entry.title} ${entry.url}`.toLowerCase();
    return words.every((word) => hay.includes(word));
  });
  const ordered = readingOrder(found);
  return { unread: ordered.filter((entry) => !entry.read), read: ordered.filter((entry) => entry.read) };
}

export function unreadCount(list: readonly ReadingEntry[] | undefined): number {
  return list?.filter((entry) => !entry.read).length ?? 0;
}

/** The command bar's "Read later" for the shown page, or "Remove from Read later" when it is there. */
export function readingListItems(list: readonly ReadingEntry[] | undefined, tab: { url: string; title: string } | null): CommandItem[] {
  if (!list || !tab || !readable(tab.url)) return [];
  if (readingEntry(list, tab.url)) {
    return [{ id: "removeReadLater", group: "Actions", label: "Remove from Read later", icon: "clock", action: { type: "removeReadLater", url: tab.url } }];
  }
  return [{ id: "readLater", group: "Actions", label: "Read later", detail: "Keep this page to read", icon: "clock", action: { type: "readLater", url: tab.url, title: tab.title } }];
}

/** What Chrome would do with a change, for the stub; the same list when nothing changes. */
export function stubReadingListChange(list: ReadingEntry[], action: ReadingListAction, now: number): ReadingEntry[] {
  switch (action.type) {
    case "readLater":
      if (!readable(action.url) || readingEntry(list, action.url)) return list;
      return [{ url: action.url, title: action.title || action.url, read: false, added: now, updated: now }, ...list];
    case "removeReadLater":
      return readingEntry(list, action.url) ? list.filter((entry) => entry.url !== action.url) : list;
    case "markRead":
      return list.map((entry) => (entry.url === action.url && entry.read !== action.read ? { ...entry, read: action.read, updated: now } : entry));
    default:
      return list;
  }
}

const DAY = 86_400_000;

/** The stub's reading list: a few of its own invented pages, one read. */
export function stubReadingList(now: number): ReadingEntry[] {
  const entry = (url: string, title: string, days: number, read = false): ReadingEntry => ({ url, title, read, added: now - days * DAY, updated: now - days * DAY });
  return [
    entry("https://brothnotes.org/shio-tare", "Shio tare, three ways", 1),
    entry("https://kombu.shop/harvest", "How kombu is harvested", 3),
    entry("https://whetstone.example/angles", "Edge angles, explained", 6),
    entry("https://umediary.jp/umeboshi", "Making umeboshi at home", 12, true),
  ];
}
