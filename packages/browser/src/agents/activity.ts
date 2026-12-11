/**
 * The activity log (docs/agents.md, "Activity log"): one JSON line per
 * call and per event (connected, consent, scope, stopped, resumed, took
 * over), written by the hub (server.ts). The agent bar opens it as a sheet
 * (`ActivitySheet` in shell/Agents.tsx); this reads the lines back and
 * puts each into the sheet's columns: time, tool, site or detail, result.
 */
import { closeSync, fstatSync, openSync, readSync } from "node:fs";
import { identityKey } from "./consent.ts";

/** One line of the log, as written. */
export interface ActivityRecord {
  /** ISO 8601. */
  time: string;
  agent: string;
  client: string;
  program: string | null;
  tool?: string;
  event?: string;
  site?: string | null;
  ok?: boolean;
  error?: string;
  answer?: string;
  scope?: string;
}

/** How a row's result reads: done, a question the person answered yes to, a refusal, or neither. */
export type ActivityTone = "ok" | "asked" | "refused" | "none";

export interface ActivityRow {
  time: string;
  /** The tool's name, or the event's. */
  what: string;
  /** The site it worked on, or what the event was about. */
  detail: string;
  result: string;
  tone: ActivityTone;
}

/** The records in the log's text that are whole and valid; a torn first or last line is skipped. */
export function parseActivity(text: string): ActivityRecord[] {
  const out: ActivityRecord[] = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      const record = JSON.parse(line) as Partial<ActivityRecord>;
      if (typeof record.time !== "string" || typeof record.agent !== "string" || typeof record.client !== "string") continue;
      out.push({ ...record, program: typeof record.program === "string" ? record.program : null } as ActivityRecord);
    } catch {}
  }
  return out;
}

/** The agent's key (consent.ts `identityKey`) a record belongs to. */
export const recordKey = (record: ActivityRecord): string => identityKey({ client: record.client, program: record.program });

/** The log's last `bytes`, at most: enough for the sheet without reading a long history whole. */
export function readActivityTail(path: string, bytes = 256 * 1024): ActivityRecord[] {
  let fd: number | undefined;
  try {
    fd = openSync(path, "r");
    const size = fstatSync(fd).size;
    const length = Math.min(size, bytes);
    const buffer = Buffer.alloc(length);
    readSync(fd, buffer, 0, length, size - length);
    return parseActivity(buffer.toString("utf8"));
  } catch {
    return [];
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

const ANSWERS: Record<string, { result: string; tone: ActivityTone }> = {
  allow: { result: "Allowed", tone: "asked" },
  session: { result: "This session", tone: "asked" },
  deny: { result: "Refused", tone: "refused" },
};

const EVENTS: Record<string, string> = {
  connected: "Connected",
  stopped: "Stopped by you",
  resumed: "Resumed by you",
  tookOver: "You took over",
};

const clock = (iso: string): string => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return [date.getHours(), date.getMinutes(), date.getSeconds()].map((n) => String(n).padStart(2, "0")).join(":");
};

/** A record as the sheet shows it. */
export function activityRow(record: ActivityRecord): ActivityRow {
  const time = clock(record.time);
  if (record.tool !== undefined) {
    return {
      time,
      what: record.tool,
      detail: record.ok === false ? (record.error ?? "") : (record.site ?? ""),
      result: record.ok === false ? "Refused" : "OK",
      tone: record.ok === false ? "refused" : "ok",
    };
  }
  if (record.event === "consent" || record.event === "scope") {
    const answer = ANSWERS[record.answer ?? ""] ?? { result: record.answer ?? "", tone: "none" as const };
    return { time, what: record.event === "consent" ? "Asked to connect" : "Asked for a scope", detail: record.scope ?? "", ...answer };
  }
  return { time, what: EVENTS[record.event ?? ""] ?? record.event ?? "", detail: "", result: "", tone: "none" };
}
