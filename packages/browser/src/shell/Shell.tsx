/**
 * The browser window: the sidebar on the window's glass as the person sets
 * it (`glass.ts`: a tint over the compositor's glass, or solid), the page beside it with its own corners, and
 * the command bar over both. Hidden, the sidebar leaves the page the window
 * (an 8px gutter round it still moves the window) and floats out from the
 * window's left edge; it slides as it comes and goes (`slide.ts`). Shortcuts take the platform's key (❖ on Dashi, ⌘ on
 * macOS, Ctrl elsewhere). The theme, the glass and the sidebar's pinning are
 * kept between runs (`settings.ts`), through `onSettings`.
 */
// conventions: >300 lines — the window and everything it wires together; split when next touched
import {
  useHostProtocol,
  useWindowActive,
  useWindowAppearance,
  useWindowChrome,
  useWindowGlass,
  View,
  type KeyDownInfo,
  type WindowKeyInfo,
} from "@mirinjs/metal";
import { homedir } from "node:os";
import { join } from "node:path";
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { engineCommands } from "../bridge/commands.ts";
import type { Engine } from "../bridge/engine.ts";
import type { Answer, ShellRequest } from "../bridge/protocol.ts";
import { floatingLook, type GlassLook, type GlassSettings, glassLook, inkFor, sharpBackdrop } from "../glass.ts";
import { hasPageTools, holdsShortcutKey, holdsSpaceKey, type Platform, supportsLiquidGlass } from "../platform.ts";
import { areaBeside } from "../state/extensions-page.ts";
import { commandItems } from "../state/commands.ts";
import { ENGINE_NEW_TAB, internalPage } from "../state/internal.ts";
import { bookmarkable } from "../state/library.ts";
import type { SettingsContext } from "../state/settings-page.ts";
import { identityKey, SCOPE_NAMES } from "../agents/consent.ts";
import { chromiumVersion } from "../chromium-version.ts";
import { keyedPage, MAX_PANES, panesOf, splitOf, toLayoutPage } from "../state/panes.ts";
import { activeTab, blankTab, currentSpace, reduce } from "../state/reduce.ts";
import { DEFAULT_SETTINGS, prefsOf, type Settings, settingsPath } from "../settings.ts";
import { START_NEW_TAB, engineId, tabId } from "../state/engine-tabs.ts";
import { arrive, type Box, isMenuOverlay, isPopup, type Owners, sameOwners, shownRequests as showing, stalePopups, updateMenu } from "../state/popups.ts";
import { engineOf } from "../state/search.ts";
import { spaceAppearance } from "../state/space-appearance.ts";
import { snapshot, withSaved } from "../state/saved.ts";
import { visitsPath, type Visits } from "../state/visits.ts";
import { EMPTY_SESSION, restoredPlaces, restoredSplits, type SavedSession, snapshotSession } from "../state/session.ts";
import { MAIN, pagesIn } from "../state/split.ts";
import { floatingSidebarWidth, pinnedSidebarWidth } from "../state/sidebar-width.ts";
import { stubState } from "../state/stub.ts";
import type { Action, BrowserState, SidebarSide, ThemeSetting } from "../state/types.ts";
import { readDesktopContrast } from "../desktop-contrast.ts";
import { isDark, isHighContrast, SPACE, ThemeContext, themeFor } from "../theme.ts";
import { type FieldKey, FieldKeysContext, fieldKeyInfo } from "./field-keys.ts";
import type { AgentHub } from "../agents/server.ts";
import { AgentsLayer, useAgentSpaces, useWorkingSpaces, WorkingSpaces } from "./Agents.tsx";
import { CommandBar } from "./CommandBar.tsx";
import { newGeometry } from "./drag.ts";
import { FindBar } from "./FindBar.tsx";
import { AboutPage } from "./AboutPage.tsx";
import { DownloadsPage } from "./DownloadsPage.tsx";
import { HistoryPage, useVisits } from "./HistoryPage.tsx";
import { ExtensionPopupLayer } from "./ExtensionPopup.tsx";
import { ExtensionsPage } from "./ExtensionsPage.tsx";
import { LibraryPage } from "./LibraryPage.tsx";
import { DownloadCard, downloadProgress, type Library, showAction, useLibrary } from "./Library.tsx";
import { Requests, frontRequest } from "./Requests.tsx";
import { GlassPaint } from "./GlassPaint.tsx";
import { GlassPanel } from "./GlassPanel.tsx";
import { LauncherTheme, useLauncher } from "./launcher.ts";
import { panelPlace } from "./panel-place.ts";
import { cardPlace, HoverCard } from "./HoverCard.tsx";
import { HoverCards, useHoverCard } from "./hover-card.ts";
import { ImportLayer } from "./ImportSheet.tsx";
import { NewTabPage } from "./NewTabPage.tsx";
import { SettingsPage } from "./SettingsPage.tsx";
import { EngineAsk, FirstRun } from "./Welcome.tsx";
import { NowPlayingContext, NowPlayingPill, useNowPlaying } from "./NowPlaying.tsx";
import { Page } from "./Page.tsx";
import { livePassKeys, passKeys } from "./pass-keys.ts";
import { traceKey, useTraceActions, useTraceValue } from "./trace-actions.ts";
import { SpaceOverlays } from "./SpaceOverlays.tsx";
import { SiteControlsLayer } from "./SiteControls.tsx";
import { ZenLayer } from "./Zen.tsx";
import { useSites } from "../bridge/site.ts";
import { useChromeSettings, useStubChromeSettings } from "../bridge/chrome-settings.ts";
import { debugPrintShown } from "../bridge/print.ts";
import { layerWidth } from "./lights.ts";
import { FLOAT_INSET, Sidebar } from "./Sidebar.tsx";
import { DragShield, SidebarGrip } from "./SidebarGrip.tsx";
import { fillsWindow, fullscreenStart, leaveOnSwitch } from "./exclusive.ts";
import { LeaveHint, useExclusiveAccess } from "./Fullscreen.tsx";
import { GUTTER, HIDE_MS, PEEK_DELAY_MS, sidebarLayout, useHeld } from "./slide.ts";
import { type MacMenu, useMacMenu } from "./mac-menu.ts";
import { useWindowLights } from "./window-lights.ts";
import { MenuKeysContext, newMenuKeys } from "./menu-hands.tsx";
import { lightsZone, usePeekHold } from "./peek-hold.ts";
/** The pinned Chromium, for Settings › About. */
const CHROMIUM = chromiumVersion();
/** What the stub stands in for in Settings (its own sites, languages and downloads folder). */
const STUB_SETTINGS: ReadonlySet<string> = new Set(["sites", "languages", "downloadAsk", "downloadFolder"]);
/** How long after a Chrome's first tabs its restored tabs are still put back in their Spaces. */
const RESTORE_MS = 5000;
/** How often Spaces that clean up look for idle tabs. */
const SWEEP_MS = 60_000;

/** The text a key types (or a paste), with no shortcut key held; null for anything else. */
function printable(key: WindowKeyInfo): string | null {
  if (key.ctrl || key.alt || key.meta) return null;
  const typed = key.pasted ?? key.text ?? "";
  return typed !== "" && !/[\u0000-\u001f\u007f]/.test(typed) ? typed : null;
}

/** What a key no field took does: an action, or nothing. */
export function keyAction(state: BrowserState, platform: Platform, key: WindowKeyInfo): Action | null {
  // First run and the engine ask hold the window until answered (Escape puts the ask away).
  if (state.welcome) return null;
  if (state.askEngine) return key.key === "escape" ? { type: "cancelEngine" } : null;
  if (state.command) {
    // Keys typed before the bar's field takes focus (it mounts a frame later) reach the window:
    // they belong to the query, not dropped.
    const typed = printable(key);
    if (typed !== null && !state.command.address) return { type: "query", text: state.command.query + typed };
    const count = commandItems(state, platform).length;
    if (key.key === "escape") return { type: "closeCommand" };
    if (key.key === "down") return { type: "select", by: 1, count };
    if (key.key === "up") return { type: "select", by: -1, count };
  }
  // Typing on the new tab page goes to the command bar: it is the page's search box.
  if (!state.command && !state.overlay && !state.find && blankTab(state)) {
    const typed = printable(key);
    if (typed !== null && typed.trim() !== "") return { type: "openCommand", newTab: true, query: typed };
  }
  if (key.key === "escape" && state.find) return { type: "closeFind" };
  if (key.key === "escape" && state.drag) return { type: "dragTab", drag: null };
  if (key.key === "escape" && state.overlay) return { type: "closeOverlay" };
  if (key.key === "escape" && state.customize) return { type: "customize", open: false };
  // A Glance: Escape puts it away, ❖↩ keeps it as a tab.
  const glance = panesOf(currentSpace(state)).glance;
  if (key.key === "escape" && glance) return { type: "close", tab: glance.id };
  if (key.key === "enter" && glance && !key.shift && holdsShortcutKey(platform, key)) return { type: "keepGlance", tab: glance.id };
  if (key.key === "escape" && state.zen) return { type: "zen", on: false };
  if (key.key === "escape" && state.sidebar === "peek") return { type: "peekSidebar", open: false };
  if (key.key === "tab" && key.ctrl && !key.alt && !key.meta) return { type: "cycle", by: key.shift ? -1 : 1 };
  const digit = /^[1-9]$/.test(key.key) ? Number(key.key) : null;
  // ⌃1–⌃9 (Alt+1–9 where Ctrl+digits are the tabs'): your Spaces.
  const spaceHeld = holdsSpaceKey(platform, key);
  if (digit !== null && spaceHeld && !key.meta && !key.shift) return { type: "switchSpaceAt", index: digit - 1 };
  // ⌃⇧N a new Space, ⌃⇧M the shown tab (or the selection) to a Space.
  if (key.ctrl && key.shift && !key.alt && !key.meta) {
    if (key.key === "n") return { type: "newSpace", tabs: state.selected };
    if (key.key === "m") return activeTab(state) || state.selected.length > 0 ? { type: "openCommand", newTab: false, mode: "move" } : null;
  }
  // ❖⌥→ and ❖⌥←: the keys to the next or previous page shown at once (`state/panes.ts`).
  if ((key.key === "right" || key.key === "left") && key.alt && !key.shift && holdsShortcutKey(platform, { ...key, alt: false })) {
    return { type: "focusPane", by: key.key === "right" ? 1 : -1 };
  }
  // ⌥⌘I: the developer tools, or away again. Elsewhere Chrome has its own keys for them.
  if (platform === "mac" && key.key === "i" && key.alt && !key.shift && holdsShortcutKey(platform, { ...key, alt: false })) {
    const shown = activeTab(state);
    return shown && internalPage(shown.url) === null ? { type: "devtools", tab: shown.id } : null;
  }
  if (!holdsShortcutKey(platform, key)) return null;
  // ❖G and ❖⇧G: the next and previous match.
  if (key.key === "g") return state.find ? { type: "findStep", by: key.shift ? -1 : 1 } : null;
  // ❖⇧T: the tab closed last, again.
  if (key.key === "t" && key.shift) return state.cleaned[0] ? { type: "restoreCleaned", id: state.cleaned[0].id } : null;
  // ❖⇧O: the Library (Chrome's own key for its bookmarks; free on Dashi, which takes only ❖⇧3–5 and ❖⇧Tab).
  if (key.key === "o" && key.shift) return { type: "openPage", page: "library" };
  if (key.shift) return null;
  const tab = activeTab(state);
  // ❖1–❖8 this Space's tabs, ❖9 its last.
  if (digit !== null) return { type: "activateAt", index: digit - 1 };
  switch (key.key) {
    case "l":
      return state.command ? { type: "closeCommand" } : { type: "openCommand", newTab: false, address: true };
    case "t":
      return { type: "newTab" };
    // ❖\: put another tab beside this one (the command bar's "Split view with…").
    case "\\":
      return tab && !tab.pane ? { type: "openCommand", newTab: false, mode: "split" } : null;
    case "w":
      return tab ? { type: "close", tab: tab.id } : null;
    case "s":
      return { type: "toggleSidebar" };
    case ",":
      return { type: "openPage", page: "settings" };
    case "f":
      // Toasti's own pages aren't Chrome's: there is nothing in them to find.
      return tab && hasPageTools(platform) && internalPage(tab.url) === null ? { type: "openFind" } : null;
    // ❖Y history, ❖J downloads: Toasti's own pages, shown if open in this Space.
    case "y":
      return { type: "openPage", page: "history" };
    case "j":
      return { type: "openPage", page: "downloads" };
    // ❖D: the page bookmarked, and the card that says where (`LibraryMenus.tsx`).
    case "d":
      return bookmarkable(tab) && state.bookmarks ? { type: "bookmarkPage" } : null;
    default:
      return null;
  }
}

export function Shell({
  platform,
  engine,
  settings = DEFAULT_SETTINGS,
  theme: keptTheme,
  onSettings,
  session = EMPTY_SESSION,
  onSession,
  agents,
  macMenu,
  firstRun = false,
}: {
  /** No settings file at start: first run's welcome shows over the window. */
  firstRun?: boolean;
  platform: Platform;
  engine?: Engine;
  /** Agents (`toasti mcp`): their sheets, their bar and their Spaces. */
  agents?: AgentHub;
  macMenu?: MacMenu;
  /** What was kept from the last run. */
  settings?: Settings;
  /** A theme kept for this run only (`--light`, `--dark`): the kept setting stays until the person picks one. */
  theme?: ThemeSetting;
  /** The settings to keep, after each change (debounced by the caller). */
  onSettings?: (settings: Settings) => void;
  /** The tabs' Spaces from the last run, for the tabs Chrome restores (`state/session.ts`). */
  session?: SavedSession;
  /** The session to keep, after each change of the tabs or Spaces (debounced by the caller). */
  onSession?: (session: SavedSession) => void;
}): React.ReactElement {
  const [state, apply] = useReducer(reduce, undefined, () =>
    ({
      ...withSaved(stubState(engine !== undefined, keptTheme ?? settings.theme, settings.glass, settings.sidebar), settings.spaces),
      prefs: prefsOf(settings),
      welcome: firstRun,
    }),
  );
  const appearance = useWindowAppearance();
  const glass = useWindowGlass();
  const dark = isDark(state.theme, appearance);
  // The desktop's high contrast, asked of the portal once (`desktop-contrast.ts`).
  const [desktopContrast, setDesktopContrast] = useState<boolean | null>(null);
  useEffect(() => {
    void readDesktopContrast().then(setDesktopContrast);
  }, []);
  const high = isHighContrast(state.prefs.contrast, desktopContrast);
  const { available, drawing, untinted, tone } = glass;
  // While the colour panel drags a colour or the opacity, the glass shows it; the settings keep it when the button lifts.
  const [glassPreview, setGlassPreview] = useState<GlassSettings | null>(null);
  const { accent, glass: effectiveGlass } = spaceAppearance(state);
  const shownGlass = state.customize ? (glassPreview ?? effectiveGlass) : effectiveGlass;
  const glassSpace = typeof state.customize === "object" ? currentSpace(state) : undefined;
  const look = useMemo(
    () => glassLook(shownGlass, dark, { available, drawing, untinted, tone, liquid: platform === "mac" && supportsLiquidGlass }),
    [shownGlass, dark, available, drawing, untinted, tone, platform],
  );
  // What floats over the page inside the window can't be blurred: an opaque frost (`floatingLook`).
  const floatLook = useMemo(
    () => floatingLook(shownGlass, dark, { available, drawing, untinted, tone }),
    [shownGlass, dark, available, drawing, untinted, tone],
  );
  // The glass's surfaces take the ink their tint asks for; the page keeps the plain colors.
  const style = useMemo(() => ({ accent }), [accent]);
  const theme = useMemo(() => themeFor(dark, look, high, style), [dark, look, high, style]);
  const floatTheme = useMemo(() => themeFor(dark, floatLook, high, style), [dark, floatLook, high, style]);
  const plain = useMemo(() => themeFor(dark, undefined, high, style), [dark, high, style]);
  // Menus and dialogs stay neutral, so the accent can stand on its own; what the Space switcher opens doesn't (`launcher.ts`).
  const raised = useMemo<GlassLook>(() => ({
    solid: plain.panel, ink: inkFor(plain.panel), material: undefined, materialTint: undefined, tint: null,
  }), [plain.panel]);
  const neutral = useMemo(() => ({ look: raised, theme: plain }), [raised, plain]);
  const launcher = useLauncher({ glass: shownGlass, sidebar: floatLook, plain: neutral, dark, high, style });
  const overlayWears = state.overlay?.kind === "spaceMenu" || state.overlay?.kind === "spaces" ? launcher : neutral;
  // Chrome follows, so pages' `prefers-color-scheme` match. Following the
  // desktop, it waits for the host to say which it is (Chrome started with
  // the desktop's scheme already, engine.ts).
  const known = state.theme !== "system" || appearance !== null;
  useEffect(() => {
    if (known) engine?.send({ type: "colorScheme", scheme: dark ? "dark" : "light" });
  }, [engine, known, dark]);
  // A theme kept for this run is saved only once the person picks one.
  const startTheme = useRef(state.theme);
  const themePicked = useRef(false);
  if (state.theme !== startTheme.current) themePicked.current = true;
  const savedSidebar = state.sidebar === "pinned" ? "pinned" : "hidden";
  const { spaces, space, pins, cleaned, engine: withChrome } = state;
  const savedSpaces = useMemo(
    () => snapshot({ ...state, spaces, space, pins, cleaned, engine: withChrome }),
    // biome-ignore lint/correctness/useExhaustiveDependencies: only what the file keeps
    [spaces, space, pins, cleaned, withChrome],
  );
  useEffect(() => {
    // First run keeps nothing until it is over: quitting in the middle shows it again.
    if (state.welcome) return;
    onSettings?.({
      theme: themePicked.current || keptTheme === undefined ? state.theme : settings.theme,
      glass: state.glass,
      sidebar: savedSidebar,
      // The stub's demo Spaces and Favorites are never kept: a stub run leaves the file's as they were.
      spaces: engine ? savedSpaces : settings.spaces,
      ...state.prefs,
    });
  }, [onSettings, state.theme, state.glass, savedSidebar, keptTheme, settings.theme, savedSpaces, engine, settings.spaces, state.prefs, state.welcome]);
  const latest = useRef(state);
  latest.current = state;
  // Every action moves the shell's state; with Chrome as the engine it also
  // asks Chrome, read against the state before it.
  const dispatch = useCallback(
    (action: Action) => {
      if (engine) for (const command of engineCommands(latest.current, action)) engine.send(command);
      if (engine && action.type === "debugPrint") debugPrintShown(engine, latest.current, action.target);
      // Stamped: the shown tab was seen now (cleaning up counts from it).
      apply({ ...action, at: Date.now() });
    },
    [engine],
  );
  useMacMenu(macMenu, state, dispatch);
  useTraceValue("split", splitOf(currentSpace(state)));
  useTraceValue("keyed", keyedLayoutPage(state) ?? null);
  // The tabs each Chrome reports first (at start, after a restart) are the
  // restored ones: they go back to the Spaces they were in. Chrome restores
  // before it connects, but tabs still arriving a moment later are matched
  // too (`RESTORE_MS`); tabs already placed keep their Space.
  const saved = useRef(session);
  const restoreFrom = useRef(session);
  const restoreUntil = useRef<number | null>(null);
  const started = useRef(false);
  useEffect(
    () =>
      engine?.onTabs((tabs) => {
        const now = Date.now();
        // The first tabs a Chrome reports: the shell stays in its saved Space and asks Chrome to
        // show that Space's tab (`engineStart`), not the one Chrome restored in front.
        const start = restoreUntil.current === null;
        restoreUntil.current ??= now + RESTORE_MS;
        started.current = true;
        if (now > restoreUntil.current) return apply({ type: "engineTabs", tabs, at: now });
        const spaces = latest.current.spaces.map((space) => space.id);
        const homes = restoredPlaces(restoreFrom.current, tabs, spaces);
        apply({ type: "engineTabs", tabs, homes, at: now, start });
        // Chrome keeps no panes across a restart: the shell makes its splits again (`state/split.ts`).
        const splits = start ? restoredSplits(restoreFrom.current, tabs, homes) : [];
        if (splits.length === 0) return;
        apply({ type: "restoreSplits", splits });
        for (const { layout } of splits) {
          for (const page of pagesIn(layout.tree)) {
            const tab = page === MAIN ? null : engineId(page);
            if (tab !== null) engine.send({ type: "pane", tab });
          }
        }
      }),
    [engine],
  );
  // A tab an agent's page opened went to the agent's Space: Chrome shows the person's tab again.
  const askedShow = useRef<string | null>(null);
  useEffect(() => {
    const want = state.engineWant ?? null;
    if (want === askedShow.current) return;
    askedShow.current = want;
    const tab = want === null ? null : engineId(want);
    if (engine && tab !== null) engine.send({ type: "activate", tab });
  }, [engine, state.engineWant]);
  // At start, Chrome shows the shown Space's tab, or a new tab when it has none (`engineStart`).
  const askedStart = useRef<string | null>(null);
  useEffect(() => {
    const ask = state.engineStart ?? null;
    if (ask === askedStart.current) return;
    askedStart.current = ask;
    if (!engine || ask === null) return;
    if (ask === START_NEW_TAB) return engine.send({ type: "go", url: ENGINE_NEW_TAB });
    const tab = engineId(ask);
    if (tab !== null) engine.send({ type: "activate", tab });
  }, [engine, state.engineStart]);
  // Kept once Chrome's tabs are in, so a start doesn't save an empty session over the last one.
  useEffect(() => {
    if (!engine || !started.current) return;
    saved.current = snapshotSession(state, platform === "mac");
    onSession?.(saved.current);
  }, [engine, onSession, platform, state.spaces, state.space]);
  useEffect(
    () =>
      engine?.onFindResult(({ tab, matches, active, final }) =>
        apply({ type: "findResult", tab: tabId(tab), matches, active, final }),
      ),
    [engine],
  );
  // Spaces that clean up do it as time passes.
  useEffect(() => {
    const timer = setInterval(() => dispatch({ type: "sweep", now: Date.now() }), SWEEP_MS);
    return () => clearInterval(timer);
  }, [dispatch]);
  useAgentSpaces(agents, engine, apply, latest);
  // `toasti open` (`agents/cli.ts`): a page the person asked for from a terminal.
  useEffect(() => {
    if (!agents || !engine) return;
    agents.open = (url, background) => {
      if (background) engine.send({ type: "go", url, background: true });
      else dispatch({ type: "go", text: url, newTab: true });
    };
    return () => {
      agents.open = undefined;
    };
  }, [agents, engine, dispatch]);
  const workingSpaces = useWorkingSpaces(agents);
  // What Chrome asks the person (menus, dialogs, logins, permissions), drawn over the page (`Requests`).
  // A popup belongs to its tab and embed and ends when that page goes, or a newer one comes (`state/popups.ts`).
  const [requests, setRequests] = useState<ShellRequest[]>([]);
  const requestsNow = useRef(requests);
  requestsNow.current = requests;
  /** The address each popup's page had when it came: a page that navigates takes its popup with it. */
  const opened = useRef(new Map<number, string>());
  const tabNow = useCallback(
    (engineTab: number) => latest.current.spaces.flatMap((space) => space.tabs).find((tab) => tab.id === tabId(engineTab)),
    [],
  );
  const answer = useCallback(
    (a: Answer) => {
      engine?.send({ type: "answer", ...a });
      // A passkey's sheet stays for the next step.
      if (a.step !== undefined) return;
      opened.current.delete(a.id);
      requestsNow.current = requestsNow.current.filter((r) => r.id !== a.id);
      setRequests(requestsNow.current);
    },
    [engine],
  );
  /** The keys go back to a page when what it asked is answered from the shell (a menu, a dialog), as `n` changes. */
  const [keysBack, setKeysBack] = useState<{ tab: string; n: number } | undefined>(undefined);
  /** Answered by the person, in the shell: the page that asked gets the keyboard back, its selection as it was. */
  const answerHere = useCallback(
    (a: Answer) => {
      const asked = requestsNow.current.find((r) => r.id === a.id);
      answer(a);
      if (asked && a.step === undefined) setKeysBack((was) => ({ tab: tabId(asked.tab), n: (was?.n ?? 0) + 1 }));
    },
    [answer],
  );
  const popupClosed = useCallback((tab: number) => setKeysBack((was) => ({ tab: tabId(tab), n: (was?.n ?? 0) + 1 })), []);
  const menuKeys = useMemo(newMenuKeys, []);
  /** Puts away every page popup (a shell menu opened, the window lost the keyboard, a shortcut ran). */
  const endPopups = useCallback(
    (why: string) => {
      for (const r of requestsNow.current.filter(isPopup)) {
        tracePopup(r.id, why);
        answer({ id: r.id });
      }
    },
    [answer],
  );
  useEffect(
    () =>
      engine?.onRequest((message) => {
        const next = arrive(requestsNow.current, message);
        if (message.type === "dismiss") {
          opened.current.delete(message.id);
          const ended = requestsNow.current.find((r) => r.id === message.id && r.type === "passkey");
          if (ended) popupClosed(ended.tab);
        } else if (isPopup(message)) {
          const url = tabNow(message.tab)?.url;
          if (url !== undefined) opened.current.set(message.id, url);
          // One popup at a time, across the page and the shell: a page's menu puts away the shell's.
          if (isMenuOverlay(latest.current.overlay)) dispatch({ type: "closeOverlay" });
        }
        requestsNow.current = next.requests;
        setRequests(next.requests);
        // A newer press won: the older popups are answered as dismissed.
        for (const id of next.replaced) {
          tracePopup(id, "a newer one came");
          engine.send({ type: "answer", id });
          opened.current.delete(id);
        }
      }),
    [engine, tabNow, dispatch, popupClosed],
  );
  // A showing menu's rows that change (spelling suggestions arrive late): they replace its rows.
  useEffect(
    () =>
      engine?.onMenuUpdate((update) => {
        const next = updateMenu(requestsNow.current, update);
        if (next === requestsNow.current) return;
        requestsNow.current = [...next];
        setRequests(requestsNow.current);
      }),
    [engine],
  );
  // The pages that show and take input, each with its embed's painted box (`Page`'s `onOwners`).
  const [owners, setOwners] = useState<Owners>(new Map());
  // The page area in window pixels: Chrome's sheets go over it.
  const [pageBox, setPageBox] = useState<Box | null>(null);
  useTraceActions(dispatch, answer);
  // Downloads and history (`Library.tsx`).
  const shownPage = activeTab(state) ? internalPage(activeTab(state)?.url ?? "") : null;
  const library = useLibrary(engine, state.command, shownPage === "history" || shownPage === "downloads" ? shownPage : null, apply);
  // Which Spaces each page was seen in, for History's chips (`state/visits.ts`).
  const visits = useVisits(state.spaces, engine !== undefined, visitsPath(settingsPath()));
  // Sites, languages and "ask where to save", for Settings (`bridge/chrome-settings.ts`).
  const chromeSettings = useChromeSettings(engine);
  const stubChrome = useStubChromeSettings();
  // Where Chrome saves downloads, for Settings › Downloads.
  const [downloadFolder, setDownloadFolder] = useState<{ path: string; managed: boolean } | undefined>(undefined);
  // Chrome's own commands for what the shell draws (Ctrl+H with the page focused).
  useEffect(
    () =>
      engine?.onLibrary((message) => {
        if (message.type === "downloadFolder") return setDownloadFolder({ path: message.path, managed: message.managed });
        // Chrome's bookmarks and extensions, whole after each change (`state/library.ts`).
        if (message.type === "bookmarks") return dispatch({ type: "engineBookmarks", tree: message.tree });
        if (message.type === "readingList") return dispatch({ type: "engineReadingList", entries: message.entries });
        if (message.type === "extensions") return dispatch({ type: "engineExtensions", extensions: message.extensions, developerMode: message.developerMode });
        if (message.type === "extensionLoaded") return dispatch({ type: "extensionLoaded", path: message.path, id: message.id, error: message.error });
        if (message.type === "bookmarkAdded" && message.added !== undefined) {
          return dispatch({ type: "importKept", request: message.request, what: "bookmarks", kept: message.added });
        }
        if (message.type === "historyImported") return dispatch({ type: "importKept", request: message.request, what: "history", kept: message.added });
        if (message.type === "extensionNews") return dispatch({ type: "extensionNews", news: message.news });
        const action = message.type === "show" ? showAction(message.what, latest.current) : null;
        if (action) dispatch(action);
      }),
    [engine, dispatch],
  );
  const shownId = activeTab(state)?.id;
  // What Chrome says of each tab's site, for the site controls (`SiteControls.tsx`).
  const openTabs = useMemo(() => new Set(state.spaces.flatMap((space) => space.tabs.map((tab) => tab.id))), [state.spaces]);
  const sites = useSites(engine, openTabs);
  // The requests of the pages that show (a file dialog over whatever is shown: its tab may be none).
  const shownRequests = showing(requests, owners, tabId);
  // A popup ends when its page stops showing (another tab or Space, a Glance over it, the split
  // undone), navigates, crashes or closes.
  useEffect(() => {
    for (const id of stalePopups(requests, owners, tabNow, opened.current)) {
      tracePopup(id, `its page went (${[...owners.keys()].join(" ")})`);
      answer({ id });
    }
  }, [requests, owners, state.spaces, tabNow, answer]);
  // A shell menu opening puts away the page's popup, and so does the window losing the keyboard (its menus too).
  const menuUp = isMenuOverlay(state.overlay);
  useEffect(() => {
    if (menuUp) endPopups("a shell menu opened");
  }, [menuUp, endPopups]);
  const active = useWindowActive();
  useEffect(() => {
    if (active) return;
    endPopups("the window lost the keyboard");
    if (isMenuOverlay(latest.current.overlay)) dispatch({ type: "closeOverlay" });
  }, [active, endPopups, dispatch]);
  // Chrome crashing leaves the window up, saying so over the page (`Page`).
  const [engineGone, setEngineGone] = useState(false);
  useEffect(() => engine?.onExit((code) => code !== 0 && setEngineGone(true)), [engine]);
  const restart = useCallback(() => {
    restoreFrom.current = saved.current;
    restoreUntil.current = null;
    started.current = false;
    engine?.restart();
    setEngineGone(false);
  }, [engine]);
  const reload = useCallback(() => dispatch({ type: "reload" }), [dispatch]);
  // Settings reads what Chrome can do (its hello) and the agents allowed in; both change while it's up.
  const [, setHeard] = useState(0);
  useEffect(() => engine?.onHello(() => setHeard((n) => n + 1)), [engine]);
  useEffect(() => agents?.onChange(() => setHeard((n) => n + 1)), [agents]);
  const settingsContext: SettingsContext = {
    platform,
    desktopContrast,
    features: engine?.features() ?? STUB_SETTINGS,
    agents: agents
      ? agents.grants().map((grant) => ({
          key: identityKey(grant.identity),
          name: grant.identity.client,
          program: grant.identity.program,
          scopes: grant.scopes.map((scope) => SCOPE_NAMES[scope]),
          since: grant.since,
          revoke: () => agents.revoke(grant.identity),
        }))
      : null,
    chromium: CHROMIUM,
    ...(engine
      ? {
          clearData: (what, since) => engine.send({ type: "clearData", what, since }),
          setDownloadFolder: (path: string) => engine.send({ type: "downloadFolder", path }),
        }
      : { setDownloadFolder: (path: string) => setDownloadFolder({ path, managed: false }) }),
    downloadFolder: downloadFolder ?? (engine ? undefined : { path: join(homedir(), "Downloads"), managed: false }),
    chrome: engine ? chromeSettings : stubChrome,
    home: homedir(),
    settingsFile: settingsPath(),
  };
  const pinned = state.sidebar === "pinned";
  // A fullscreen page has the whole window: no sidebar, gutters or window controls (`exclusive.ts`).
  const access = useExclusiveAccess(engine);
  // Zen mode has the window as a fullscreen page does, unless a page is fullscreen (`Zen.tsx`).
  const zen = state.zen === true && access.kind === "none";
  const filled = fillsWindow(access.kind) || zen;
  // Fullscreen ends when the shell shows something else, as it does when Chrome's own tab changes.
  const shownEngine = shownId === undefined ? null : engineId(shownId);
  const chromeTabs = useMemo(
    () => state.spaces.flatMap((space) => space.tabs.map((tab) => engineId(tab.id)).filter((id) => id !== null)),
    [state.spaces],
  );
  const fullscreenOn = useRef<number | null>(null);
  useEffect(() => {
    if (access.kind === "none") {
      fullscreenOn.current = null;
      return;
    }
    fullscreenOn.current ??= fullscreenStart(shownEngine, chromeTabs);
    const leave = leaveOnSwitch(access.kind, fullscreenOn.current, shownEngine);
    if (leave !== null) engine?.send({ type: "exitFullscreen", tab: leave });
  }, [access.kind, shownEngine, chromeTabs, engine]);
  // The host eases the sidebar's moves when it can (an older one refuses `transitionMs`).
  const host = useHostProtocol();
  // Reduced motion (Settings › Appearance) moves the sidebar at once.
  const motion = host?.motion === true && state.prefs.motion !== "reduced";
  // A host that knows `passKeys` lets the shell's shortcuts skip a focused page (`pass-keys.ts`),
  // and Escape and ❖↩ while the shell does something with them (Zen, Find, a Glance).
  const live = livePassKeys(state, platform).join(" ");
  const pagePassKeys = useMemo(
    () => (host?.embedKeys === true ? [...new Set([...passKeys(platform), ...(live ? live.split(" ") : [])])] : undefined),
    [host, platform, live],
  );
  const held = useHeld(state.sidebar, motion ? HIDE_MS : 0);
  const [windowWidth, setWindowWidth] = useState(0);
  // While its edge is dragged the sidebar is as wide as the pointer says; the settings keep it when the button lifts.
  const [draggedWidth, setDraggedWidth] = useState<number | null>(null);
  const pinnedWidth = draggedWidth ?? pinnedSidebarWidth(windowWidth, platform === "mac", state.prefs.sidebarWidth);
  const floatingWidth = floatingSidebarWidth(state.prefs.sidebarWidth);
  const side = sidebarLayout(state.sidebar, held, motion, pinnedWidth, floatingWidth);
  const floating = side.look === "floating";
  const sidebarWidth = floating ? floatingWidth : pinnedWidth;
  // The whole title and address of what the pointer rests on in the sidebar, until something opens or changes.
  const hover = useHoverCard(
    [state.space, shownId, state.sidebar, state.overlay?.kind, !!state.command, !!state.customize, !!state.drag, draggedWidth].join(),
  );
  // Which edge of the window the sidebar is on; the page's box keeps the gutter on the other.
  const sidebarSide = state.prefs.sidebarSide;
  const right = sidebarSide === "right";
  const pageLeft = right ? GUTTER : side.pageStart;
  const pageRight = right ? side.pageStart : GUTTER;
  const [windowHeight, setWindowHeight] = useState(0);
  // The window controls sit in the sidebar's top row: they go with it (pinned or
  // peeking keeps them), on a compositor that can hide them, and follow it where it can place them.
  useWindowLights({
    mac: platform === "mac",
    mode: state.sidebar,
    side: sidebarSide,
    floating,
    filled,
    windowWidth,
    sidebarWidth,
    slideMs: side.ms,
  });
  // Floating, the pointer leaving the sidebar and its inset puts it away, unless it went onto the
  // window's controls in it (`peek-hold.ts`), or something opened from it is up (`settlePeek`).
  const peekHover = usePeekHold(floating, (to) => {
    if (to === "out" || state.sidebar === "peek") dispatch({ type: "peekSidebar", open: to === "in" });
  });
  const chrome = useWindowChrome();
  const zone = floating
    ? lightsZone(chrome.titleBar === "unified" ? chrome.controls : null, {
        side: sidebarSide,
        placed: chrome.movable === true,
        mac: platform === "mac",
        windowWidth,
        sidebarWidth,
      })
    : null;
  // Now playing: at the sidebar's foot, or a pill over the page while the sidebar is hidden.
  // The pill waits for the sidebar to have slid away (`side.drawn`), so it never shows under it.
  const handleKeys = useRef<((key: KeyDownInfo) => boolean) | null>(null);
  // Where the sidebar's rows and the page area were painted, for a dragged tab (`drag.ts`).
  const geometry = useMemo(newGeometry, []);
  const nowPlaying = useNowPlaying(engine, state, state.sidebar === "hidden" && !filled, !side.drawn);
  const windowKey = (key: WindowKeyInfo): void => {
    // The menu in front takes its keys first: the arrows, typing, Enter, Escape (`menu-hands.tsx`).
    if (menuKeys.key(key)) return;
    // Escape puts away what Chrome asked first (a quiet request stays until answered).
    const front = key.key === "escape" ? frontRequest(shownRequests) : null;
    if (front) return answerHere({ id: front.id, ...(front.type === "dialog" ? { accept: false } : {}) });
    const popup = frontRequest(shownRequests);
    // Escape leaves fullscreen as it does in the page, when the shell has the keys.
    if (key.key === "escape" && access.kind !== "none" && shownEngine !== null) {
      return engine?.send({ type: "exitFullscreen", tab: shownEngine });
    }
    // A split's handle with the keyboard moves with the arrows (`Split.tsx`).
    if (handleKeys.current?.(key)) return;
    const action = keyAction(state, platform, key);
    traceKey(key, action);
    // While a page has the window (fullscreen), Escape is its, not Zen's: Zen waits under it.
    if (action?.type === "zen" && access.kind !== "none") return;
    // A shortcut puts the page's popup away before it runs (Find never opens behind a menu).
    if (action && popup && isPopup(popup)) {
      tracePopup(popup.id, `a shortcut ran (${action.type})`);
      answer({ id: popup.id });
    }
    if (action) dispatch(action);
  };
  // A focused field keeps the window's keys: Escape, ↑ and ↓ come back from it (`field-keys.ts`).
  const fieldKey = (key: FieldKey): void => windowKey(fieldKeyInfo(key));
  return (
    // The menus in front hear the window's keys first (`windowKey`).
    <MenuKeysContext.Provider value={menuKeys}><ThemeContext.Provider value={theme}>
      <View
        // The window's background is the sidebar's glass (the tint over it), or solid.
        material={look.material}
        materialTint={look.materialTint}
        style={{ flex: 1, flexDirection: "row", backgroundColor: theme.toolbar, focusRingColor: theme.focus }}
        onWindowKeyDown={windowKey}
        onLayout={(bounds) => {
          setWindowWidth(bounds.width);
          setWindowHeight(bounds.height);
        }}
        onHoverChange={floating ? peekHover.window : undefined}
      >
        <FieldKeysContext.Provider value={fieldKey}>
          <GlassPaint
            look={look}
            box={{ width: windowWidth, height: windowHeight, sidebar: { x: right ? windowWidth - pinnedWidth : 0, width: pinnedWidth } }}
          />
          {/* The same box whether the sidebar is hidden or floats over it: Chrome isn't resized for a peek,
              and is resized once as a pinned sidebar comes or goes, never with its frames (`slide.ts`). */}
          <View style={filled ? { flex: 1 } : { flex: 1, padding: GUTTER, paddingLeft: pageLeft, paddingRight: pageRight }}>
            <ThemeContext.Provider value={plain}>
              <Page
                tab={activeTab(state)}
                own={ownPage(state, dispatch, platform, settingsContext, { library, visits })}
                pageSocket={engine?.pageSocket}
                {...panesOf(currentSpace(state))}
                focus={state.paneFocus}
                {...(keysBack ? { keysBack } : {})}
                layout={splitOf(currentSpace(state))}
                keyed={keyedLayoutPage(state)}
                dispatch={dispatch}
                handleKeys={handleKeys}
                onBox={(box) => {
                  geometry.page = box;
                  setPageBox((was) => (was && sameOwners(new Map([["", was]]), new Map([["", box]])) ? was : box));
                }}
                onOwners={setOwners}
                platform={platform}
                dropHint={state.drag?.over !== null && state.drag?.over !== undefined && "split" in state.drag.over}
                onReload={reload}
                engineGone={engineGone}
                onRestart={restart}
                passKeys={pagePassKeys}
              />
            </ThemeContext.Provider>
            {state.find ? (
              <View style={{ position: "absolute", top: GUTTER + SPACE.sm, right: pageRight + SPACE.md }}>
                <ThemeContext.Provider value={plain}>
                  <FindBar find={state.find} dispatch={dispatch} look={raised} />
                </ThemeContext.Provider>
              </View>
            ) : null}
            {library.card ? (
              <View style={{ position: "absolute", right: pageRight + SPACE.md, bottom: GUTTER + SPACE.md }}>
                <ThemeContext.Provider value={plain}>
                  <DownloadCard library={library} dispatch={dispatch} look={raised} />
                </ThemeContext.Provider>
              </View>
            ) : null}
            {nowPlaying.pill ? (
              <View style={{ position: "absolute", left: pageLeft + SPACE.md, bottom: GUTTER + SPACE.md }}>
                <ThemeContext.Provider value={plain}>
                  <NowPlayingPill source={nowPlaying.pill} dispatch={dispatch} look={raised} />
                </ThemeContext.Provider>
              </View>
            ) : null}
          </View>
          {filled ? null : <Gutter pinned={pinned} side={sidebarSide} dispatch={dispatch} />}
          {/* The sidebar's layer, always there, sliding in and out of the window's edge on its side.
              Floating, coming back onto it holds it out again (`peekHover`). */}
          <View
            dragRegion
            occlude={floating && side.drawn && !filled}
            onHoverChange={floating ? peekHover.layer : undefined}
            style={{
              position: "absolute",
              ...edge(sidebarSide, filled ? -(sidebarWidth + 2 * FLOAT_INSET) : side.offset),
              top: 0,
              bottom: 0,
              width: floating ? sidebarWidth + 2 * FLOAT_INSET : sidebarWidth,
              transitionMs: side.ms,
            }}
          >
            {zone && side.drawn && !filled ? (
              <View
                style={{ position: "absolute", left: zone.x, top: zone.y, width: zone.width, height: zone.height }}
                onHoverChange={peekHover.zone}
              />
            ) : null}
            {side.drawn && !filled ? (
              <ThemeContext.Provider value={floating ? floatTheme : theme}><LauncherTheme.Provider value={launcher.theme}>
                <WorkingSpaces.Provider value={workingSpaces}>
                  <HoverCards.Provider value={hover.point}>
                  <NowPlayingContext.Provider value={nowPlaying}>
                  <Sidebar
                    width={sidebarWidth}
                    windowHeight={windowHeight}
                    state={state}
                    dispatch={dispatch}
                    platform={platform}
                    look={floating ? floatLook : look}
                    floating={floating}
                    download={downloadProgress(library.downloads)}
                    geometry={geometry}
                  />
                  </NowPlayingContext.Provider>
                  </HoverCards.Provider>
                </WorkingSpaces.Provider>
              </LauncherTheme.Provider></ThemeContext.Provider>
            ) : null}
          </View>
          {draggedWidth === null ? null : <DragShield />}
          {pinned && side.drawn && !filled ? (
            <SidebarGrip
              width={sidebarWidth}
              windowWidth={windowWidth}
              side={sidebarSide}
              dispatch={dispatch}
              onDraft={setDraggedWidth}
              keys={handleKeys}
            />
          ) : null}
          <ThemeContext.Provider value={plain}>
            {hover.card && side.drawn && !filled ? (
              <HoverCard
                card={hover.card}
                place={cardPlace({
                  at: hover.card.at,
                  side: sidebarSide,
                  beside: floating ? sidebarWidth + 2 * FLOAT_INSET : sidebarWidth,
                  windowWidth,
                  windowHeight,
                })}
              />
            ) : null}
            <ZenLayer on={zen} tab={activeTab(state)} look={raised} dispatch={dispatch} />
            {state.customize ? (
              <GlassPanel
                key={glassSpace?.id ?? "default"}
                glass={effectiveGlass}
                accent={accent}
                space={glassSpace}
                dark={dark}
                drawing={drawing}
                sharp={sharpBackdrop({ available, drawing, untinted, tone })}
                place={panelPlace({
                  mac: platform === "mac",
                  side: sidebarSide,
                  sidebar: filled || !side.drawn ? "hidden" : floating ? "floating" : "pinned",
                  windowWidth,
                  windowHeight,
                  sidebarWidth,
                })}
                dispatch={dispatch}
                onPreview={setGlassPreview}
                onWindowKey={windowKey}
              />
            ) : null}
            <ThemeContext.Provider value={overlayWears.theme}>
              <SpaceOverlays state={state} dispatch={dispatch} platform={platform} look={overlayWears.look} features={engine ? engine.features() : null} />
            </ThemeContext.Provider>
            <ExtensionPopupLayer
              engine={engine}
              area={pageBox && state.sidebar === "peek" ? areaBeside(pageBox, sidebarSide, layerWidth(sidebarWidth, true), windowWidth) : pageBox}
              side={sidebarSide}
              buttons={geometry.extensions}
              isCovered={state.overlay !== null || state.command !== null}
              dispatch={dispatch}
              {...(pagePassKeys ? { passKeys: pagePassKeys } : {})}
              onClosed={popupClosed}
            />
            {/* What Chrome asks, over the whole window: a popup at its own page, its outside the sidebar too. */}
            {shownRequests.length > 0 ? (
              <Requests
                requests={shownRequests}
                answer={answerHere}
                home={homedir()}
                owners={owners}
                area={pageBox}
                idOf={tabId}
                {...(windowWidth > 0 ? { window: { width: windowWidth, height: windowHeight } } : {})}
                menu={{
                  platform,
                  tabOf: tabNow,
                  canZoom: engine?.features().has("zoom") === true,
                  spaces: state.spaces.filter((space) => space.id !== state.space && !space.agent),
                  canSplit: panesOf(currentSpace(state)).panes.length < MAX_PANES - 1,
                  ...(state.readingList ? { readingList: state.readingList } : {}),
                  engine: state.prefs.search ? engineOf(state.prefs.search).name : null,
                  taken: pagePassKeys ?? [],
                  dispatch,
                }}
              />
            ) : null}
            <SiteControlsLayer
              state={state}
              tab={activeTab(state)}
              sites={sites}
              features={engine ? engine.features() : null}
              platform={platform}
              look={raised}
              dispatch={dispatch}
            />
            <ImportLayer state={state} dispatch={dispatch} features={engine ? engine.features() : null} />
            <ThemeContext.Provider value={launcher.theme}>
              <CommandBar state={state} dispatch={dispatch} platform={platform} look={launcher.look} />
            </ThemeContext.Provider>
            <LeaveHint access={access} look={raised} />
          </ThemeContext.Provider>
          <ThemeContext.Provider value={plain}>
            <EngineAsk state={state} dispatch={dispatch} />
            <FirstRun state={state} dispatch={dispatch} platform={platform} />
            {agents ? <AgentsLayer hub={agents} dispatch={dispatch} /> : null}
          </ThemeContext.Provider>
        </FieldKeysContext.Provider>
      </View>
    </ThemeContext.Provider></MenuKeysContext.Provider>
  );
}

/** With TOASTI_TRACE=1, why the shell put a page's popup away. */
function tracePopup(id: number, why: string): void {
  if (process.env.TOASTI_TRACE === "1") console.error(`toasti: popup ${id} ends: ${why}`);
}

/** The shown tab's page when it is one of Toasti's own (`toasti:newtab`), or nothing. */
function ownPage(
  state: BrowserState,
  dispatch: (action: Action) => void,
  platform: Platform,
  context: SettingsContext,
  library: { library: Library; visits: Visits },
): React.ReactElement | undefined {
  const tab = activeTab(state);
  const page = tab ? internalPage(tab.url) : null;
  if (page === "newtab") return <NewTabPage state={state} dispatch={dispatch} platform={platform} />;
  if (page === "settings") return <SettingsPage state={state} dispatch={dispatch} context={context} />;
  if (page === "history") return <HistoryPage state={state} dispatch={dispatch} library={library.library} visits={library.visits} />;
  if (page === "library") return <LibraryPage state={state} dispatch={dispatch} />;
  if (page === "extensions") return <ExtensionsPage state={state} dispatch={dispatch} home={context.home} canInstall={context.features.has("extensionInstall")} />;
  if (page === "about") return <AboutPage state={state} dispatch={dispatch} chromium={context.chromium} />;
  if (page === "downloads") return <DownloadsPage library={library.library} folder={context.downloadFolder?.path} home={context.home} />;
  return undefined;
}

/**
 * The gutter round the page moves the window, as the sidebar's empty places
 * do; with the sidebar hidden, its edge on the sidebar's side brings the sidebar out.
 */
function Gutter({
  pinned,
  side,
  dispatch,
}: {
  pinned: boolean;
  side: SidebarSide;
  dispatch: (action: Action) => void;
}): React.ReactElement {
  const strip = { position: "absolute" as const };
  // The edge brings the sidebar out after the pointer rests on it (`PEEK_DELAY_MS`); leaving or pressing it
  // (moving the window) first doesn't. Only the gutter: none of it lies over the page.
  const wait = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancel = useCallback(() => {
    if (wait.current) clearTimeout(wait.current);
    wait.current = null;
  }, []);
  useEffect(() => cancel, [cancel]);
  return (
    <>
      <View dragRegion style={{ ...strip, top: 0, left: 0, right: 0, height: GUTTER }} />
      <View dragRegion style={{ ...strip, bottom: 0, left: 0, right: 0, height: GUTTER }} />
      <View dragRegion style={{ ...strip, top: 0, bottom: 0, ...edge(side === "right" ? "left" : "right", 0), width: GUTTER }} />
      {pinned ? null : (
        <View
          dragRegion
          onHoverChange={(hovered) => {
            cancel();
            if (hovered) wait.current = setTimeout(() => dispatch({ type: "peekSidebar", open: true }), PEEK_DELAY_MS);
          }}
          onPointer={(event) => event.phase === "down" && cancel()}
          style={{ ...strip, top: 0, bottom: 0, ...edge(side, 0), width: GUTTER }}
        />
      )}
    </>
  );
}

/** An offset from the window's edge on `side`. */
function edge(side: SidebarSide, by: number): { left: number } | { right: number } {
  return side === "right" ? { right: by } : { left: by };
}

/** The page with the keys, as the split's layout names it (`MAIN` for the page area's). */
function keyedLayoutPage(state: BrowserState): string | undefined {
  const space = currentSpace(state);
  const shown = activeTab(state);
  const keyed = keyedPage(space, shown);
  return keyed ? toLayoutPage(shown, keyed.id) : undefined;
}
