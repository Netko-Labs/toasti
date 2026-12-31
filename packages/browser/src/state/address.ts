/** What the address field and the command bar make of typed text, and how an address is shown. */
import { type EngineId, engineOf, searchedWords } from "./search.ts";

const SCHEME = /^(https?|file|about|chrome|dashi|toasti|data|view-source|chrome-extension):/i;
const HOST = /^(localhost|[\w-]+(\.[\w-]+)+|\d{1,3}(\.\d{1,3}){3})(:\d{1,5})?([/?#].*)?$/i;

/** The engine `toUrl` searches with when it isn't told one (tests; the shell always says which). */
export const SEARCH = engineOf("duckduckgo").url;

/** An address typed as one (with its scheme, or a bare host), or null for words to search. */
function typedAddress(typed: string): string | null {
  if (SCHEME.test(typed)) return typed;
  if (!/\s/.test(typed) && HOST.test(typed)) {
    const local = /^(localhost|127\.|\[::1\])/i.test(typed);
    return `${local ? "http" : "https"}://${typed}`;
  }
  return null;
}

/**
 * Where typed text goes: an address as given, a bare host over https,
 * anything else a search with `engine` (`search.ts`). Null for nothing.
 */
export function toUrl(text: string, engine: EngineId = "duckduckgo"): string | null {
  const typed = text.trim();
  if (typed === "") return null;
  return typedAddress(typed) ?? engineOf(engine).url + encodeURIComponent(typed);
}

/** Whether typed text would be searched rather than opened (`search`: it is searched whatever it looks like). */
export function isSearch(text: string, search = false): boolean {
  const typed = text.trim();
  return typed !== "" && (search || typedAddress(typed) === null);
}

/** Where `text` goes: searched with `engine` when `search` says so, else as `toUrl` takes it. */
export function goUrl(text: string, engine: EngineId | undefined, search = false): string | null {
  const typed = text.trim();
  if (!search) return toUrl(typed, engine);
  return typed === "" ? null : engineOf(engine ?? "duckduckgo").url + encodeURIComponent(typed);
}

export interface ShownAddress {
  secure: boolean;
  /** The site, shown in ink. */
  host: string;
  /** The rest, shown muted. */
  rest: string;
}

/** An address as the sidebar shows it: the host, then the path, no scheme. */
export function showAddress(url: string): ShownAddress {
  if (url.startsWith("devtools:")) return { secure: false, host: "Developer tools", rest: "" };
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      const rest = readable(`${parsed.pathname === "/" ? "" : parsed.pathname}${parsed.search}`);
      return { secure: parsed.protocol === "https:", host: parsed.host, rest };
    }
  } catch {
    // Not an address URL parses: show it whole.
  }
  return { secure: false, host: url, rest: "" };
}

/**
 * Escaped letters shown as themselves (`Bogot%C3%A1` reads `Bogotá`), as
 * Chrome's address shows them: only runs that decode to non-ASCII text
 * with no space, control, format (bidi, zero-width) or separator character
 * are decoded; ASCII escapes (`%2F`, `%20`) stay as they are.
 */
export function readable(text: string): string {
  return text.replace(/(?:%[0-9a-f]{2})+/gi, (run) => {
    let decoded: string;
    try {
      decoded = decodeURIComponent(run);
    } catch {
      return run;
    }
    return /^[^\x00-\x7f]+$/u.test(decoded) && !/[\p{Z}\p{C}]/u.test(decoded) ? decoded : run;
  });
}

/** A new tab's name before its page says one: the site. */
export function titleFor(url: string): string {
  return searchedWords(url) ?? showAddress(url).host;
}
