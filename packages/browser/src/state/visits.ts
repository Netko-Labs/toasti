/**
 * Which Spaces each page was seen in, for History's Space chips
 * (`shell/HistoryPage.tsx`). Chrome's history doesn't know Spaces, so the
 * shell keeps its own record: every web page a tab of a Space shows is
 * noted under that Space, newest last, at most `MAX_VISITS` pages. It is
 * kept in `visits.json` beside the settings file (docs/settings.md,
 * "Visits"), written a moment after a change, and only with Chrome: the
 * stub's demo tabs are never noted. A page seen before the record began
 * shows only under All Spaces.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Space } from "./types.ts";

/** The most pages kept; the oldest go first. */
export const MAX_VISITS = 5000;

/** Each page's address and the Spaces it was seen in, oldest first. */
export type Visits = Map<string, string[]>;

/** `visits.json` beside the settings file; `TOASTI_VISITS` names another. */
export function visitsPath(settingsFile: string, env: Record<string, string | undefined> = process.env): string {
  return env.TOASTI_VISITS ?? join(dirname(settingsFile), "visits.json");
}

const isWeb = (url: string): boolean => /^https?:\/\//i.test(url);

/**
 * The record with what the Spaces show now: each tab's page under its
 * Space, moved to the newest end. The same Map when nothing is new.
 */
export function noteVisits(visits: Visits, spaces: readonly Space[]): Visits {
  let next: Visits | null = null;
  for (const space of spaces) {
    if (space.agent) continue;
    for (const tab of space.tabs) {
      if (!isWeb(tab.url)) continue;
      const known = (next ?? visits).get(tab.url);
      if (known?.includes(space.id)) continue;
      next ??= new Map(visits);
      next.delete(tab.url);
      next.set(tab.url, [...(known ?? []), space.id]);
    }
  }
  if (next === null) return visits;
  while (next.size > MAX_VISITS) {
    const oldest = next.keys().next().value as string;
    next.delete(oldest);
  }
  return next;
}

/** Whether `url` was seen in `space` (`null`: every Space, All Spaces). */
export function seenIn(visits: Visits, url: string, space: string | null): boolean {
  return space === null || (visits.get(url)?.includes(space) ?? false);
}

export function parseVisits(text: string): Visits {
  try {
    const value: unknown = JSON.parse(text);
    const pages = (value as { pages?: unknown })?.pages;
    if (!Array.isArray(pages)) return new Map();
    const visits: Visits = new Map();
    for (const entry of pages) {
      if (!Array.isArray(entry) || typeof entry[0] !== "string" || !Array.isArray(entry[1])) continue;
      const spaces = entry[1].filter((id: unknown): id is string => typeof id === "string");
      if (isWeb(entry[0]) && spaces.length > 0) visits.set(entry[0], spaces);
    }
    return noteVisits(visits, []);
  } catch {
    return new Map();
  }
}

export function serializeVisits(visits: Visits): string {
  return `${JSON.stringify({ version: 1, pages: [...visits] })}\n`;
}

export function loadVisits(path: string): Visits {
  try {
    return parseVisits(readFileSync(path, "utf8"));
  } catch {
    return new Map();
  }
}

/** Writes the record whole, through a temporary file renamed over it. */
export function writeVisits(visits: Visits, path: string): void {
  try {
    mkdirSync(dirname(path), { recursive: true });
    const temporary = `${path}.tmp`;
    writeFileSync(temporary, serializeVisits(visits), { mode: 0o600 });
    renameSync(temporary, path);
  } catch (error) {
    console.error(`toasti: couldn't keep the visits: ${error}`);
  }
}
