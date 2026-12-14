/**
 * The stub's history and downloads (`bin/toasti --stub`, no Chrome): pages
 * of the stub's own invented sites, so History and Downloads show their
 * look without a Chrome. Never used with Chrome.
 */
import type { Download, HistoryEntry } from "../bridge/protocol.ts";
import type { Visits } from "./visits.ts";

const HOUR = 3_600_000;

/** Pages from today back to last week, newest first, and the Spaces each was seen in. */
export function stubHistory(now: number): { entries: HistoryEntry[]; visits: Visits } {
  const pages: [string, string, number, string[]][] = [
    ["https://brothnotes.org/stock", "A clear stock, start to finish", 0.3, ["home"]],
    ["https://kettle.example/release-notes", "Release notes draft", 0.6, ["work"]],
    ["https://umediary.jp/season", "Ume plum season", 1.1, ["home"]],
    ["https://pantry.example/prices", "Price per gram, 6 shops", 2.4, ["work"]],
    ["https://misoworks.example/light-and-dark", "Miso, light and dark", 3.2, ["home"]],
    ["https://whetstone.example/basics", "Knife sharpening basics", 26, ["home"]],
    ["https://tides.example/week", "Tide tables, this week", 27.5, ["home"]],
    ["https://kombu.shop/guide", "Kombu: what to buy", 29, ["home", "work"]],
    ["https://kettle.example/roadmap", "Roadmap, spring", 75, ["work"]],
  ];
  return {
    entries: pages.map(([url, title, hours]) => ({ url, title, time: now - hours * HOUR })),
    visits: new Map(pages.map(([url, , , spaces]) => [url, spaces])),
  };
}

const download = (id: string, name: string, url: string, hoursAgo: number, now: number, change: Partial<Download> = {}): Download => ({
  id,
  url,
  name,
  path: `~/Downloads/${name}`,
  received: 0,
  total: 0,
  speed: 0,
  state: "complete",
  paused: false,
  canResume: false,
  danger: "",
  removed: false,
  started: now - hoursAgo * HOUR,
  ...change,
});

/** Two in progress (one paused), today's, a failed one and last week's. */
export function stubDownloads(now: number): Download[] {
  return [
    download("s1", "stock-ratios.pdf", "https://brothnotes.org/stock-ratios.pdf", 0, now, {
      state: "progress",
      received: 15_100_000,
      total: 24_800_000,
      speed: 3_200_000,
    }),
    download("s2", "tide-sounds.flac", "https://tides.example/tide-sounds.flac", 0.2, now, {
      state: "progress",
      paused: true,
      canResume: true,
      received: 88_000_000,
      total: 210_000_000,
    }),
    download("s3", "prices.csv", "https://pantry.example/prices.csv", 1, now, { total: 4_000, received: 4_000 }),
    download("s4", "ume-tree.jpg", "https://umediary.jp/ume-tree.jpg", 2, now, { total: 3_100_000, received: 3_100_000 }),
    download("s5", "knife-angles.xlsx", "https://whetstone.example/knife-angles.xlsx", 3, now, { state: "interrupted", canResume: true }),
    download("s6", "kettle-1.4.0.tar.gz", "https://kettle.example/kettle-1.4.0.tar.gz", 120, now, { total: 8_400_000, received: 8_400_000 }),
  ];
}
