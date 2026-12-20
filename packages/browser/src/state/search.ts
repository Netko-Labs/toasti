/**
 * Search engines (Settings › Search, first run): none picked for you and shown shuffled, nobody paid to be
 * here. Typed words go to the one picked (`address.ts`, `toUrl`); with
 * none, the first search asks (decided 2026-12-11).
 */

export type EngineId = "startpage" | "duckduckgo" | "ecosia" | "google" | "brave" | "kagi";

export interface SearchEngine {
  id: EngineId;
  name: string;
  /** The search address; the words go at its end, encoded. */
  url: string;
}

export const ENGINES: readonly SearchEngine[] = [
  { id: "startpage", name: "Startpage", url: "https://www.startpage.com/do/search?q=" },
  { id: "duckduckgo", name: "DuckDuckGo", url: "https://duckduckgo.com/?q=" },
  { id: "ecosia", name: "Ecosia", url: "https://www.ecosia.org/search?q=" },
  { id: "google", name: "Google", url: "https://www.google.com/search?q=" },
  { id: "kagi", name: "Kagi", url: "https://kagi.com/search?q=" },
  { id: "brave", name: "Brave Search", url: "https://search.brave.com/search?q=" },
];

export const isEngineId = (value: unknown): value is EngineId => ENGINES.some((engine) => engine.id === value);

export function engineOf(id: EngineId): SearchEngine {
  return ENGINES.find((engine) => engine.id === id) as SearchEngine;
}

/** Only the command bar interprets these prefixes. Selected web text stays literal. */
export function searchShortcut(text: string): { engine: SearchEngine; words: string } | null {
  const match = /^!(ddg|duckduckgo|kagi)(?:\s+(.+))?$/is.exec(text.trim());
  if (!match) return null;
  const engine = engineOf(match[1]?.toLowerCase() === "kagi" ? "kagi" : "duckduckgo");
  return { engine, words: match[2] ?? "" };
}

/** The engines in a new order each time they're offered (Fisher–Yates on `random`). */
export function shuffledEngines(random: () => number = Math.random): SearchEngine[] {
  const list = [...ENGINES];
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [list[i], list[j]] = [list[j] as SearchEngine, list[i] as SearchEngine];
  }
  return list;
}

/** The words of a search address of any engine here, or null for another address. */
export function searchedWords(url: string): string | null {
  for (const engine of ENGINES) {
    if (url.startsWith(engine.url)) {
      const rest = url.slice(engine.url.length).split("&")[0] ?? "";
      try {
        return decodeURIComponent(rest.replace(/\+/g, " "));
      } catch {
        return rest;
      }
    }
  }
  return null;
}
