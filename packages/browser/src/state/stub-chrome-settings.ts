/**
 * The stub's sites and languages (`bin/toasti --stub`, no Chrome): the stub's own invented sites
 * with what they keep, a few languages, spell check and "ask where to save", so Settings › Sites,
 * Languages and Downloads show their look and work without a Chrome; and what Chrome would do with
 * each change, done here in its place. Never used with Chrome, which sends its own.
 */
import type { ChromeSettingsState, LanguageInfo, LanguagesState } from "./chrome-settings.ts";

const AVAILABLE: LanguageInfo[] = [
  { code: "en-GB", name: "English (United Kingdom)", native: "English (United Kingdom)", spellCheck: true },
  { code: "en-US", name: "English (United States)", native: "English (United States)", spellCheck: true },
  { code: "es", name: "Spanish", native: "español", spellCheck: true },
  { code: "es-419", name: "Spanish (Latin America)", native: "español (Latinoamérica)", spellCheck: true },
  { code: "fr", name: "French", native: "français", spellCheck: true },
  { code: "de", name: "German", native: "Deutsch", spellCheck: true },
  { code: "it", name: "Italian", native: "italiano", spellCheck: true },
  { code: "ja", name: "Japanese", native: "日本語", spellCheck: false },
  { code: "pt-BR", name: "Portuguese (Brazil)", native: "português (Brasil)", spellCheck: true },
  { code: "nl", name: "Dutch", native: "Nederlands", spellCheck: true },
  { code: "ko", name: "Korean", native: "한국어", spellCheck: false },
  { code: "zh-Hant", name: "Chinese (Traditional)", native: "中文（繁體）", spellCheck: false },
];

export function stubChromeSettings(): ChromeSettingsState {
  return {
    sites: [
      { site: "brothnotes.org", cookies: 14, bytes: 2_140_000, entries: 3, permissions: [{ kind: "notifications", setting: "allow", pattern: "https://brothnotes.org:443", options: ["ask", "allow", "block"] }] },
      { site: "kettle.example", cookies: 9, bytes: 18_400_000, entries: 5, permissions: [] },
      { site: "kombu.shop", cookies: 22, bytes: 640_000, entries: 2, permissions: [{ kind: "location", setting: "block", pattern: "https://kombu.shop:443", options: ["ask", "allow", "block"] }] },
      {
        site: "misoworks.example",
        cookies: 3,
        bytes: 96_000,
        entries: 1,
        permissions: [
          { kind: "camera", setting: "allow", pattern: "https://misoworks.example:443", options: ["ask", "allow", "block"] },
          { kind: "microphone", setting: "allow", pattern: "https://misoworks.example:443", options: ["ask", "allow", "block"] },
        ],
      },
      { site: "noodle.example", cookies: 0, bytes: 0, entries: 0, permissions: [{ kind: "sound", setting: "block", pattern: "[*.]noodle.example", options: ["allow", "block"] }] },
    ],
    languages: { languages: ["en-GB", "es", "fr"], forced: [], spellCheck: true, spellCheckManaged: false, spellCheckLanguages: ["en-GB"], available: AVAILABLE },
    ask: { on: false, managed: false },
  };
}

/** What Chrome would answer to `languages`: codes it doesn't offer dropped, unlisted dictionaries off. */
export function stubSetLanguages(state: LanguagesState, languages: string[]): LanguagesState {
  const kept = [...new Set(languages)].filter((code) => state.available.some((language) => language.code === code));
  const all = [...state.forced, ...kept.filter((code) => !state.forced.includes(code))];
  return { ...state, languages: all, spellCheckLanguages: state.spellCheckLanguages.filter((code) => all.includes(code)) };
}

/** What Chrome would answer to `spellCheck`: dictionaries only among the listed languages that have one. */
export function stubSetSpellCheck(state: LanguagesState, on: boolean, languages?: string[]): LanguagesState {
  if (state.spellCheckManaged) return state;
  const usable = (code: string) => state.languages.includes(code) && state.available.some((language) => language.code === code && language.spellCheck);
  return { ...state, spellCheck: on, spellCheckLanguages: languages ? languages.filter(usable) : state.spellCheckLanguages };
}
