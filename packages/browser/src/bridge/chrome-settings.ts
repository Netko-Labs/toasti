/**
 * Settings from Chrome for a UI (`state/chrome-settings.ts`, docs/bridge.md, "Settings from
 * Chrome"): the sites with data or permissions of their own (asked for with `refreshSites`, and
 * again after `forgetSite` and `setSitePermission`), the languages and spell check (sent on connecting and after each
 * change), and whether Chrome asks where to save each download. Each setter asks Chrome, which
 * answers with what is now so.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { type ChromeSettings, type ChromeSettingsState, parseLanguages, stubSetSitePermission } from "../state/chrome-settings.ts";
import { stubChromeSettings, stubSetLanguages, stubSetSpellCheck } from "../state/stub-chrome-settings.ts";
import type { Engine } from "./engine.ts";

export function useChromeSettings(engine: Engine | null | undefined): ChromeSettings {
  const [state, setState] = useState<ChromeSettingsState>({ sites: null, languages: null, ask: null });
  useEffect(
    () =>
      engine?.onLibrary((message) => {
        if (message.type === "sites") setState((now) => ({ ...now, sites: message.sites }));
        else if (message.type === "languages") setState((now) => ({ ...now, languages: parseLanguages(message.value, now.languages) ?? now.languages }));
        else if (message.type === "downloadFolder" && message.ask !== undefined)
          setState((now) => ({ ...now, ask: { on: message.ask === true, managed: message.askManaged === true } }));
      }),
    [engine],
  );
  const has = useCallback((feature: string) => engine?.features().has(feature) === true, [engine]);
  const refreshSites = useCallback(() => {
    if (has("sites")) engine?.send({ type: "sites" });
  }, [engine, has]);
  const forgetSite = useCallback(
    (site: string) => {
      if (has("sites")) engine?.send({ type: "forgetSite", site });
    },
    [engine, has],
  );
  const setSitePermission = useCallback(
    (pattern: string, kind: string, setting: "ask" | "allow" | "block" | "default") => {
      if (has("sitePatterns")) engine?.send({ type: "sitePermission", pattern, kind, setting });
    },
    [engine, has],
  );
  const setLanguages = useCallback(
    (languages: string[]) => {
      if (has("languages") && languages.length > 0) engine?.send({ type: "languages", languages });
    },
    [engine, has],
  );
  const setSpellCheck = useCallback(
    (on: boolean, languages?: string[]) => {
      if (has("languages")) engine?.send({ type: "spellCheck", on, ...(languages ? { languages } : {}) });
    },
    [engine, has],
  );
  const setAskWhereToSave = useCallback(
    (on: boolean) => {
      if (has("downloadAsk")) engine?.send({ type: "downloadAsk", on });
    },
    [engine, has],
  );
  const patterns = has("sitePatterns");
  return useMemo(
    () => ({ ...state, refreshSites, forgetSite, ...(patterns ? { setSitePermission } : {}), setLanguages, setSpellCheck, setAskWhereToSave }),
    [state, refreshSites, forgetSite, patterns, setSitePermission, setLanguages, setSpellCheck, setAskWhereToSave],
  );
}

/** The stub's stand-in (no Chrome): its own sites and languages, changed as Chrome would change them. */
export function useStubChromeSettings(): ChromeSettings {
  const [state, setState] = useState<ChromeSettingsState>(stubChromeSettings);
  return useMemo(
    () => ({
      ...state,
      refreshSites: () => {},
      forgetSite: (site: string) => setState((now) => ({ ...now, sites: now.sites?.filter((entry) => entry.site !== site) ?? null })),
      setSitePermission: (pattern: string, kind: string, setting: "ask" | "allow" | "block" | "default") =>
        setState((now) => (now.sites ? { ...now, sites: stubSetSitePermission(now.sites, pattern, kind, setting) } : now)),
      setLanguages: (languages: string[]) =>
        setState((now) => (now.languages && languages.length > 0 ? { ...now, languages: stubSetLanguages(now.languages, languages) } : now)),
      setSpellCheck: (on: boolean, languages?: string[]) =>
        setState((now) => (now.languages ? { ...now, languages: stubSetSpellCheck(now.languages, on, languages) } : now)),
      setAskWhereToSave: (on: boolean) => setState((now) => (now.ask && !now.ask.managed ? { ...now, ask: { ...now.ask, on } } : now)),
    }),
    [state],
  );
}
