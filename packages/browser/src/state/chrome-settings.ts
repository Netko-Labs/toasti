/**
 * What Settings shows that only Chrome knows (docs/bridge.md, "Settings from Chrome"): every site
 * with data or permissions of its own, the languages pages are asked for and spell check, and
 * whether Chrome asks where to save each download. Chrome sends each whole after a change; the
 * helpers here make the lists the shell sends back. Pure.
 */

/** A permission the person gave a site of its own, as Ask, Allow or Block. */
export interface SitePermissionRule {
  /** The shell's name for it (`location`, `camera`, `notifications`…; `SiteControls`' kinds). */
  kind: string;
  setting: "ask" | "allow" | "block";
  /** Chrome's pattern for where it applies (`https://bread.example:443`, `[*.]bread.example`). */
  pattern: string;
  /** The settings it may be given (Sound has no Ask); empty from a Chrome that doesn't say. */
  options: ("ask" | "allow" | "block")[];
}

/** A site (`bread.example`: a host's registrable domain, or the host) and what it keeps. */
export interface SiteEntry {
  site: string;
  cookies: number;
  /** Its storage, in bytes. */
  bytes: number;
  /** How many places keep its data (cookies, local storage, caches… per host). */
  entries: number;
  permissions: SitePermissionRule[];
}

/** A language Chrome can ask pages for. */
export interface LanguageInfo {
  /** Chrome's code: `en-US`, `es-419`, `zh-Hant`. */
  code: string;
  /** In the person's language ("Spanish (Latin America)"), and in its own ("español (Latinoamérica)"). */
  name: string;
  native: string;
  /** Chrome has a spell check dictionary for it. */
  spellCheck: boolean;
}

export interface LanguagesState {
  /** Asked for in this order (the Accept-Language header); a policy's come first. */
  languages: string[];
  /** The ones a policy adds, which can't be removed. */
  forced: string[];
  spellCheck: boolean;
  /** A policy decides spell check. */
  spellCheckManaged: boolean;
  /** The dictionaries spell check uses (each a code from `available`). */
  spellCheckLanguages: string[];
  /** Every language Chrome can ask for (sent once). */
  available: LanguageInfo[];
}

export interface ChromeSettingsState {
  /** Null until Chrome has answered `sites`. */
  sites: SiteEntry[] | null;
  languages: LanguagesState | null;
  /** Chrome asks where to save each download (with the desktop's file chooser: the shell draws none yet). */
  ask: { on: boolean; managed: boolean } | null;
}

/** The state with what asks Chrome to change it (`bridge/chrome-settings.ts`, `useChromeSettings`). */
export interface ChromeSettings extends ChromeSettingsState {
  /** Asks Chrome for the sites again (Settings › Sites opening). */
  refreshSites: () => void;
  /** Deletes a site's data and its own permissions; Chrome answers with the sites again. */
  forgetSite: (site: string) => void;
  /**
   * Sets a site's own permission by its rule's pattern (`sitePermission` with `pattern`); `default`
   * drops the rule. Chrome answers with the sites again. Left out when Chrome can't (`sitePatterns`).
   */
  setSitePermission?: (pattern: string, kind: string, setting: "ask" | "allow" | "block" | "default") => void;
  /** The languages pages are asked for, in order (`moveLanguage`, `addLanguage`, `removeLanguage` make it). */
  setLanguages: (languages: string[]) => void;
  /** Spell check on or off; `languages`: its dictionaries (left out: as they are). */
  setSpellCheck: (on: boolean, languages?: string[]) => void;
  setAskWhereToSave: (on: boolean) => void;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const str = (value: unknown): string => (typeof value === "string" ? value : "");
const num = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0);
const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);
const SETTINGS: readonly string[] = ["ask", "allow", "block"];

/** Chrome's `sites` answer, by site. */
export function parseSites(value: Record<string, unknown>): SiteEntry[] | null {
  if (!Array.isArray(value.sites)) return null;
  return value.sites
    .filter(isRecord)
    .filter((site) => str(site.site) !== "")
    .map((site) => ({
      site: str(site.site),
      cookies: num(site.cookies),
      bytes: num(site.bytes),
      entries: num(site.entries),
      permissions: (Array.isArray(site.permissions) ? site.permissions : [])
        .filter(isRecord)
        .filter((rule) => str(rule.kind) !== "" && SETTINGS.includes(str(rule.setting)))
        .map((rule) => ({
          kind: str(rule.kind),
          setting: str(rule.setting) as SitePermissionRule["setting"],
          pattern: str(rule.pattern),
          options: strings(rule.options).filter((option) => SETTINGS.includes(option)) as SitePermissionRule["options"],
        })),
    }));
}

/** Chrome's `languages`; `available` is kept from an earlier one when this one leaves it out. */
export function parseLanguages(value: Record<string, unknown>, before: LanguagesState | null): LanguagesState | null {
  if (!Array.isArray(value.languages)) return null;
  const available = Array.isArray(value.available)
    ? value.available
        .filter(isRecord)
        .filter((language) => str(language.code) !== "")
        .map((language) => ({
          code: str(language.code),
          name: str(language.name) || str(language.code),
          native: str(language.native),
          spellCheck: language.spellCheck === true,
        }))
    : (before?.available ?? []);
  return {
    languages: strings(value.languages),
    forced: strings(value.forced),
    spellCheck: value.spellCheck === true,
    spellCheckManaged: value.spellCheckManaged === true,
    spellCheckLanguages: strings(value.spellCheckLanguages),
    available,
  };
}

/** The list with `code` moved `by` places (−1 up, 1 down), never above a policy's. */
export function moveLanguage(state: LanguagesState, code: string, by: number): string[] {
  const list = state.languages.filter((language) => !state.forced.includes(language));
  const at = list.indexOf(code);
  const to = at + by;
  if (at < 0 || to < 0 || to >= list.length) return list;
  const moved = [...list];
  moved.splice(at, 1);
  moved.splice(to, 0, code);
  return moved;
}

/** The list with `code` added at the end, when Chrome can ask for it and doesn't yet. */
export function addLanguage(state: LanguagesState, code: string): string[] {
  const list = state.languages.filter((language) => !state.forced.includes(language));
  if (state.languages.includes(code) || !state.available.some((language) => language.code === code)) return list;
  return [...list, code];
}

/** The list without `code`; a policy's, or the last one, stays. */
export function removeLanguage(state: LanguagesState, code: string): string[] {
  const list = state.languages.filter((language) => !state.forced.includes(language));
  const left = list.filter((language) => language !== code);
  return left.length === 0 ? list : left;
}

/** The languages asked for that spell check can check, with their names. */
export function spellCheckable(state: LanguagesState): LanguageInfo[] {
  return state.languages
    .map((code) => state.available.find((language) => language.code === code))
    .filter((language): language is LanguageInfo => language?.spellCheck === true);
}

/** The sites, the ones keeping the most first; ties by name. */
export function sortedSites(sites: readonly SiteEntry[]): SiteEntry[] {
  return [...sites].sort((a, b) => b.bytes - a.bytes || b.cookies - a.cookies || a.site.localeCompare(b.site));
}

/** What Chrome would do with `setSitePermission`, for the stub: the rule changed, or gone with `default`. */
export function stubSetSitePermission(sites: SiteEntry[], pattern: string, kind: string, setting: SitePermissionRule["setting"] | "default"): SiteEntry[] {
  return sites.map((site) => {
    const at = site.permissions.findIndex((rule) => rule.pattern === pattern && rule.kind === kind);
    if (at < 0) return site;
    const rule = site.permissions[at] as SitePermissionRule;
    if (setting !== "default" && !rule.options.includes(setting)) return site;
    const permissions = setting === "default" ? site.permissions.filter((_, i) => i !== at) : site.permissions.map((r, i) => (i === at ? { ...r, setting } : r));
    return { ...site, permissions };
  });
}
