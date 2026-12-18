/**
 * The pickers' arithmetic (docs/bridge.md, "Pickers"): the values HTML
 * writes for date, month, week, time and `datetime-local` fields, read and
 * written back; a month's grid of days (weeks from Monday); ISO weeks; the
 * field's limits; and colours as HEX, RGB and HSV. Pure: `shell/Pickers.tsx`
 * draws them.
 */
import type { PickerKind } from "../bridge/protocol.ts";

/** A day: year, month (1–12) and day of the month. */
export interface Day {
  year: number;
  month: number;
  day: number;
}

/** A time of day, in minutes and seconds past midnight. */
export interface Clock {
  hour: number;
  minute: number;
}

const pad = (n: number, width = 2): string => String(n).padStart(width, "0");

export function daysIn(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Monday 0 … Sunday 6. */
export function weekday(day: Day): number {
  return (new Date(Date.UTC(day.year, day.month - 1, day.day)).getUTCDay() + 6) % 7;
}

export function addDays(day: Day, by: number): Day {
  const at = new Date(Date.UTC(day.year, day.month - 1, day.day + by));
  return { year: at.getUTCFullYear(), month: at.getUTCMonth() + 1, day: at.getUTCDate() };
}

/** The same day `by` months on, kept inside the shorter month (31 January → 28 February). */
export function addMonths(day: Day, by: number): Day {
  const index = day.year * 12 + (day.month - 1) + by;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  return { year, month, day: Math.min(day.day, daysIn(year, month)) };
}

export function sameDay(a: Day | null, b: Day | null): boolean {
  return !!a && !!b && a.year === b.year && a.month === b.month && a.day === b.day;
}

/** The six weeks a month is shown in, from the Monday on or before its first. */
export function monthGrid(year: number, month: number): Day[] {
  const first = { year, month, day: 1 };
  const start = addDays(first, -weekday(first));
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}

/** The ISO week a day is in: its year (which may be the next or last) and number. */
export function isoWeek(day: Day): { year: number; week: number } {
  // The week's Thursday decides its year.
  const thursday = addDays(day, 3 - weekday(day));
  const jan1 = Date.UTC(thursday.year, 0, 1);
  const at = Date.UTC(thursday.year, thursday.month - 1, thursday.day);
  return { year: thursday.year, week: Math.floor((at - jan1) / 86_400_000 / 7) + 1 };
}

/** The Monday of ISO week `week` of `year`. */
export function weekMonday(year: number, week: number): Day {
  const jan4 = { year, month: 1, day: 4 };
  return addDays(jan4, -weekday(jan4) + (week - 1) * 7);
}

export function formatDay(day: Day): string {
  return `${pad(day.year, 4)}-${pad(day.month)}-${pad(day.day)}`;
}

export function formatClock(clock: Clock): string {
  return `${pad(clock.hour)}:${pad(clock.minute)}`;
}

export function parseDay(text: string): Day | null {
  const match = /^(\d{4,})-(\d{2})-(\d{2})/.exec(text);
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  if (month < 1 || month > 12 || day < 1 || day > daysIn(year, month)) return null;
  return { year, month, day };
}

export function parseClock(text: string): Clock | null {
  const match = /(?:^|T)(\d{2}):(\d{2})/.exec(text);
  if (!match) return null;
  const [hour, minute] = [Number(match[1]), Number(match[2])];
  return hour < 24 && minute < 60 ? { hour, minute } : null;
}

/** What a picker holds: a day (with its time for `datetime-local`) or a time alone. */
export interface Picked {
  day: Day | null;
  clock: Clock | null;
}

/** A field's value as the picker reads it; an empty or odd one is nothing picked. */
export function parsePicked(kind: PickerKind, value: string): Picked {
  switch (kind) {
    case "date":
      return { day: parseDay(value), clock: null };
    case "month": {
      const match = /^(\d{4,})-(\d{2})$/.exec(value);
      const month = match ? Number(match[2]) : 0;
      return { day: match && month >= 1 && month <= 12 ? { year: Number(match[1]), month, day: 1 } : null, clock: null };
    }
    case "week": {
      const match = /^(\d{4,})-W(\d{2})$/.exec(value);
      const week = match ? Number(match[2]) : 0;
      return { day: match && week >= 1 && week <= 53 ? weekMonday(Number(match[1]), week) : null, clock: null };
    }
    case "time":
      return { day: null, clock: parseClock(value) };
    case "datetime-local":
      return { day: parseDay(value), clock: parseClock(value) };
    default:
      return { day: null, clock: null };
  }
}

/** The value to write into the field, as HTML writes it; null while something it needs isn't picked. */
export function formatPicked(kind: PickerKind, picked: Picked): string | null {
  const { day, clock } = picked;
  switch (kind) {
    case "date":
      return day ? formatDay(day) : null;
    case "month":
      return day ? `${pad(day.year, 4)}-${pad(day.month)}` : null;
    case "week": {
      if (!day) return null;
      const { year, week } = isoWeek(day);
      return `${pad(year, 4)}-W${pad(week)}`;
    }
    case "time":
      return clock ? formatClock(clock) : null;
    case "datetime-local":
      return day ? `${formatDay(day)}T${formatClock(clock ?? { hour: 0, minute: 0 })}` : null;
    default:
      return null;
  }
}

/** A value that sorts as text: its year (Chrome's own limits run to 275760) padded to six digits. */
function sortable(value: string): string {
  return /^\d+-/.test(value) ? value.replace(/^\d+/, (year) => year.padStart(6, "0")) : value;
}

/** Whether `value` is inside the field's limits (empty limits are open). */
export function withinLimits(value: string, min: string, max: string): boolean {
  const v = sortable(value);
  return (min === "" || v >= sortable(min)) && (max === "" || v <= sortable(max));
}

/** The minutes a time picker steps by: the field's step when it is whole minutes, else one. */
export function minuteStep(kind: PickerKind, step: number): number {
  if (kind !== "time" && kind !== "datetime-local") return 1;
  const minutes = step / 60_000;
  return Number.isInteger(minutes) && minutes >= 1 && minutes <= 60 ? minutes : 1;
}

/** A clock `by` steps on (minutes, or hours with `hours`), round the day. */
export function stepClock(clock: Clock, by: number, minutes: number, hours = false): Clock {
  const total = hours ? clock.hour * 60 + clock.minute + by * 60 : Math.round((clock.hour * 60 + clock.minute) / minutes) * minutes + by * minutes;
  const wrapped = ((total % 1440) + 1440) % 1440;
  return { hour: Math.floor(wrapped / 60), minute: wrapped % 60 };
}

export const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

export function todayOf(now: Date): Day {
  return { year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() };
}

// ── Colours ─────────────────────────────────────────────────────────────────

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

/** Hue 0–360, saturation and value 0–1. */
export interface Hsv {
  h: number;
  s: number;
  v: number;
}

/** `#2566ad` (or `2566AD`, `#26a`) as RGB; null for anything else. */
export function parseHex(text: string): Rgb | null {
  const hex = text.trim().replace(/^#/, "");
  const full = /^[0-9a-f]{3}$/i.test(hex) ? [...hex].map((c) => c + c).join("") : hex;
  if (!/^[0-9a-f]{6}$/i.test(full)) return null;
  const n = Number.parseInt(full, 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

/** As HTML writes a colour field's value: `#2566ad`. */
export function toHex({ r, g, b }: Rgb): string {
  return `#${[r, g, b].map((c) => Math.round(Math.min(255, Math.max(0, c))).toString(16).padStart(2, "0")).join("")}`;
}

export function rgbToHsv({ r, g, b }: Rgb): Hsv {
  const [R, G, B] = [r / 255, g / 255, b / 255];
  const max = Math.max(R, G, B);
  const delta = max - Math.min(R, G, B);
  let h = 0;
  if (delta > 0) {
    if (max === R) h = 60 * (((G - B) / delta + 6) % 6);
    else if (max === G) h = 60 * ((B - R) / delta + 2);
    else h = 60 * ((R - G) / delta + 4);
  }
  return { h, s: max === 0 ? 0 : delta / max, v: max };
}

export function hsvToRgb({ h, s, v }: Hsv): Rgb {
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return { r: Math.round((r + m) * 255), g: Math.round((g + m) * 255), b: Math.round((b + m) * 255) };
}
