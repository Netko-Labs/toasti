/**
 * What an import says once it is done (`shell/ImportSheet.tsx`, docs/import.md). Its Spaces, tabs
 * and Favorites are the shell's; its bookmarks and history are Chrome's, which answers how much
 * of them it kept (`importKept`), so nothing that stayed behind goes unsaid.
 */
import type { Imported } from "../import/types.ts";
import type { ImportPicks, ImportRecord } from "./import.ts";
import type { BrowserState } from "./types.ts";

/** Chrome forgets a page this long after its last visit, and an import can't bring an older one. */
export const HISTORY_DAYS = 90;
const DAY = 24 * 60 * 60 * 1000;

export interface ImportSent {
  sent: number;
  /** Pages too old for Chrome to keep. */
  old: number;
  /** How many Chrome has now; missing while it hasn't answered. */
  kept?: number;
}

export interface ImportLibrary {
  /** Chrome's answers carry it. */
  request?: number;
  bookmarks?: ImportSent;
  history?: ImportSent;
}

/** What goes to Chrome with an import. Without a `request` nothing answers, so it counts as kept. */
export function librarySent(data: Imported, picks: ImportPicks, request?: number, now = Date.now()): ImportLibrary {
  const sending = (sent: number, old = 0): ImportSent => ({ sent, old, ...(request === undefined ? { kept: sent - old } : {}) });
  const pages = picks.history === false ? [] : (data.historyPages ?? []);
  const old = pages.filter((page) => page.last < now - HISTORY_DAYS * DAY).length;
  return {
    ...(request === undefined ? {} : { request }),
    ...(picks.bookmarks !== false && data.bookmarks.length > 0 ? { bookmarks: sending(data.bookmarks.length) } : {}),
    ...(pages.length > 0 ? { history: sending(pages.length, old) } : {}),
  };
}

export function importKept(state: BrowserState, action: { request: number; what: "bookmarks" | "history"; kept: number }): BrowserState {
  const record = state.lastImport;
  const sent = record?.library[action.what];
  if (!record || !sent || record.library.request !== action.request) return state;
  return { ...state, lastImport: { ...record, library: { ...record.library, [action.what]: { ...sent, kept: Math.min(action.kept, sent.sent) } } } };
}

const number = new Intl.NumberFormat("en-US");

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${number.format(n)} ${n === 1 ? one : many}`;
}

export function importResult({ counts, from, library }: ImportRecord): { title: string; lines: string[] } {
  const { bookmarks, history } = library;
  const marks = bookmarks?.kept ?? 0;
  const pages = history?.kept ?? 0;
  const brought = [
    ...(counts.spaces > 0 ? [plural(counts.spaces, "Space")] : []),
    ...(counts.tabs > 0 ? [plural(counts.tabs, "pinned tab")] : []),
    ...(counts.folders > 0 ? [plural(counts.folders, "folder")] : []),
    ...(counts.favorites > 0 ? [plural(counts.favorites, "Favorite")] : []),
    ...(marks > 0 ? [plural(marks, "bookmark")] : []),
    ...(pages > 0 ? [plural(pages, "page of history", "pages of history")] : []),
  ];
  const coming = [
    ...(bookmarks && bookmarks.kept === undefined ? ["bookmarks"] : []),
    ...(history && history.kept === undefined ? ["history"] : []),
  ].join(" and ");
  const lostMarks = bookmarks?.kept === undefined ? 0 : bookmarks.sent - bookmarks.kept;
  const behind = history?.kept === undefined ? 0 : history.sent - history.kept;
  const old = Math.min(behind, history?.old ?? 0);
  const left = [
    ...(lostMarks > 0 ? [`Toasti couldn't keep ${plural(lostMarks, "bookmark")}.`] : []),
    ...(behind > old ? [`Toasti couldn't keep ${plural(behind - old, "page of history", "pages of history")}.`] : []),
    ...(old > 0 ? [`${plural(old, "older page")} stayed behind: Toasti keeps ${HISTORY_DAYS} days of history.`] : []),
  ];
  const list = brought.length > 1 ? `${brought.slice(0, -1).join(", ")} and ${brought.at(-1)}` : brought[0];
  const isEmpty = !list && !coming;
  return {
    title: coming ? "Bringing your things along" : isEmpty && left.length > 0 ? "Some things stayed behind" : "Your things are here",
    lines: [
      ...(list ? [`Brought ${list} from ${from}.`] : isEmpty && left.length === 0 ? [`Everything from ${from} was here already.`] : []),
      ...(coming ? [`Bringing ${coming} from ${from}…`] : []),
      ...left,
    ],
  };
}
