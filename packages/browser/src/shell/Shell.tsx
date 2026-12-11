/**
 * The browser window: the sidebar on the window's glass as the person sets
 * it (`glass.ts`: a tint over the compositor's glass, or solid), the page beside it with its own corners, and
 * the command bar over both. Hidden, the sidebar leaves the page the window
 * (an 8px gutter round it still moves the window) and floats out from the
 * window's left edge; it slides as it comes and goes (`slide.ts`). Shortcuts take the platform's key (❖ on Dashi, ⌘ on
 * macOS, Ctrl elsewhere). The theme, the glass and the sidebar's pinning are
 * kept between runs (`settings.ts`), through `onSettings`.
 */
import {
  useHideWindowControls,
  useHostProtocol,
  useWindowAppearance,
  useWindowGlass,
  View,
  type WindowKeyInfo,
} from "@mirinjs/metal";
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { engineCommands } from "../bridge/commands.ts";
import type { Engine } from "../bridge/engine.ts";
import type { Answer, ShellRequest } from "../bridge/protocol.ts";
import { floatingLook, glassLook } from "../glass.ts";
import { holdsShortcutKey, type Platform, spaceKey } from "../platform.ts";
import { commandItems } from "../state/commands.ts";
import { activeTab, reduce } from "../state/reduce.ts";
import { DEFAULT_SETTINGS, type Settings } from "../settings.ts";
import { tabId } from "../state/engine-tabs.ts";
import { snapshot, withSaved } from "../state/saved.ts";
import { EMPTY_SESSION, restoredPlaces, type SavedSession, snapshotSession } from "../state/session.ts";
import { stubState } from "../state/stub.ts";
import type { Action, BrowserState, ThemeSetting } from "../state/types.ts";
import { isDark, SPACE, ThemeContext, themeFor } from "../theme.ts";
import type { AgentHub } from "../agents/server.ts";
import { AgentsLayer, useAgentSpaces } from "./Agents.tsx";
import { CommandBar } from "./CommandBar.tsx";
import { FindBar } from "./FindBar.tsx";
import { DownloadCard, LibraryLayer, showAction, useLibrary } from "./Library.tsx";
import { Requests, frontRequest } from "./Requests.tsx";
import { GlassPanel } from "./GlassPanel.tsx";
import { Page } from "./Page.tsx";
import { passKeys } from "./pass-keys.ts";
import { SpaceOverlays } from "./SpaceOverlays.tsx";
import { GlassTint } from "./parts.tsx";
import { FLOAT_INSET, SIDEBAR_WIDTH, Sidebar } from "./Sidebar.tsx";
import { GUTTER, HIDE_MS, sidebarLayout, useHeld } from "./slide.ts";
/** How long after a Chrome's first tabs its restored tabs are still put back in their Spaces. */
const RESTORE_MS = 5000;
/** How far in from the window's left edge the pointer brings out a hidden sidebar. */
const EDGE = 12;
/** How often Spaces that clean up look for idle tabs. */
const SWEEP_MS = 60_000;

/** What a key no field took does: an action, or nothing. */
export function keyAction(state: BrowserState, platform: Platform, key: WindowKeyInfo): Action | null {
  if (state.command) {
    const count = commandItems(state, platform).length;
    if (key.key === "escape") return { type: "closeCommand" };
    if (key.key === "down") return { type: "select", by: 1, count };
    if (key.key === "up") return { type: "select", by: -1, count };
  }
  if (key.key === "escape" && state.find) return { type: "closeFind" };
  if (key.key === "escape" && state.drag) return { type: "dragTab", drag: null };
  if (key.key === "escape" && state.overlay) return { type: "closeOverlay" };
  if (key.key === "escape" && state.customize) return { type: "customize", open: false };
  if (key.key === "escape" && state.sidebar === "peek") return { type: "peekSidebar", open: false };
  if (key.key === "tab" && key.ctrl && !key.alt && !key.meta) return { type: "cycle", by: key.shift ? -1 : 1 };
  const digit = /^[1-9]$/.test(key.key) ? Number(key.key) : null;
  // ⌃1–⌃9 (Alt+1–9 where Ctrl+digits are the tabs'): your Spaces.
  const spaceHeld = spaceKey(platform) === "ctrl" ? key.ctrl && !key.alt : key.alt && !key.ctrl;
  if (digit !== null && spaceHeld && !key.meta && !key.shift) return { type: "switchSpaceAt", index: digit - 1 };
  // ⌃⇧N a new Space, ⌃⇧M the shown tab (or the selection) to a Space.
  if (key.ctrl && key.shift && !key.alt && !key.meta) {
    if (key.key === "n") return { type: "newSpace", tabs: state.selected };
    if (key.key === "m") return activeTab(state) || state.selected.length > 0 ? { type: "openCommand", newTab: false, mode: "move" } : null;
  }
  if (!holdsShortcutKey(platform, key)) return null;
  // ❖G and ❖⇧G: the next and previous match.
  if (key.key === "g") return state.find ? { type: "findStep", by: key.shift ? -1 : 1 } : null;
  if (key.shift) return null;
  const tab = activeTab(state);
  // ❖1–❖8 this Space's tabs, ❖9 its last.
  if (digit !== null) return { type: "activateAt", index: digit - 1 };
  switch (key.key) {
    case "l":
      return state.command ? { type: "closeCommand" } : { type: "openCommand", newTab: false, address: true };
    case "t":
      return { type: "openCommand", newTab: true };
    case "w":
      return tab ? { type: "close", tab: tab.id } : null;
    case "s":
      return { type: "toggleSidebar" };
    case "f":
      return tab ? { type: "openFind" } : null;
    // ❖Y history, ❖J downloads: again puts them away.
    case "y":
    case "j": {
      const panel = key.key === "y" ? "history" : "downloads";
      return state.overlay?.kind === panel ? { type: "closeOverlay" } : { type: "openPanel", panel };
    }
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
}: {
  platform: Platform;
  engine?: Engine;
  /** Agents (`toasti mcp`): their sheets, their bar and their Spaces. */
  agents?: AgentHub;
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
    withSaved(stubState(engine !== undefined, keptTheme ?? settings.theme, settings.glass, settings.sidebar), settings.spaces),
  );
  const appearance = useWindowAppearance();
  const glass = useWindowGlass();
  const dark = isDark(state.theme, appearance);
  const { available, drawing, untinted, tone } = glass;
  const look = useMemo(
    () => glassLook(state.glass, dark, { available, drawing, untinted, tone }),
    [state.glass, dark, available, drawing, untinted, tone],
  );
  // What floats over the page inside the window can't be blurred: an opaque frost (`floatingLook`).
  const floatLook = useMemo(
    () => floatingLook(state.glass, dark, { available, drawing, untinted, tone }),
    [state.glass, dark, available, drawing, untinted, tone],
  );
  const raised = useMemo(
    () => floatingLook(state.glass, dark, { available, drawing, untinted, tone }, true),
    [state.glass, dark, available, drawing, untinted, tone],
  );
  // The glass's surfaces take the ink their tint asks for; the page keeps the plain colors.
  const theme = useMemo(() => themeFor(dark, look), [dark, look]);
  const floatTheme = useMemo(() => themeFor(dark, floatLook), [dark, floatLook]);
  const raisedTheme = useMemo(() => themeFor(dark, raised), [dark, raised]);
  const plain = themeFor(dark);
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
    onSettings?.({
      theme: themePicked.current || keptTheme === undefined ? state.theme : settings.theme,
      glass: state.glass,
      sidebar: savedSidebar,
      // The stub's demo Spaces and Favorites are never kept: a stub run leaves the file's as they were.
      spaces: engine ? savedSpaces : settings.spaces,
    });
  }, [onSettings, state.theme, state.glass, savedSidebar, keptTheme, settings.theme, savedSpaces, engine, settings.spaces]);
  const latest = useRef(state);
  latest.current = state;
  // Every action moves the shell's state; with Chrome as the engine it also
  // asks Chrome, read against the state before it.
  const dispatch = useCallback(
    (action: Action) => {
      if (engine) for (const command of engineCommands(latest.current, action)) engine.send(command);
      // Stamped: the shown tab was seen now (cleaning up counts from it).
      apply({ ...action, at: Date.now() });
    },
    [engine],
  );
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
        restoreUntil.current ??= now + RESTORE_MS;
        started.current = true;
        if (now > restoreUntil.current) return apply({ type: "engineTabs", tabs, at: now });
        const spaces = latest.current.spaces.map((space) => space.id);
        apply({ type: "engineTabs", tabs, homes: restoredPlaces(restoreFrom.current, tabs, spaces), at: now });
      }),
    [engine],
  );
  // Kept once Chrome's tabs are in, so a start doesn't save an empty session over the last one.
  useEffect(() => {
    if (!engine || !started.current) return;
    saved.current = snapshotSession(state);
    onSession?.(saved.current);
  }, [engine, onSession, state.spaces, state.space]);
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
  // What Chrome asks the person (menus, dialogs, logins, permissions), drawn over the page (`Requests`).
  const [requests, setRequests] = useState<ShellRequest[]>([]);
  useEffect(
    () =>
      engine?.onRequest((message) =>
        setRequests((now) =>
          message.type === "dismiss" ? now.filter((r) => r.id !== message.id) : [...now, message],
        ),
      ),
    [engine],
  );
  const answer = useCallback(
    (a: Answer) => {
      engine?.send({ type: "answer", ...a });
      setRequests((now) => now.filter((r) => r.id !== a.id));
    },
    [engine],
  );
  // Downloads and history (`Library.tsx`).
  const panel = state.overlay?.kind === "history" || state.overlay?.kind === "downloads" ? state.overlay.kind : null;
  const library = useLibrary(engine, state.command, panel, apply);
  // Chrome's own commands for what the shell draws (Ctrl+H with the page focused).
  useEffect(
    () =>
      engine?.onLibrary((message) => {
        const action = message.type === "show" ? showAction(message.what, latest.current) : null;
        if (action) dispatch(action);
      }),
    [engine, dispatch],
  );
  const shownId = activeTab(state)?.id;
  const shownRequests = requests.filter((r) => tabId(r.tab) === shownId);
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
  const pinned = state.sidebar === "pinned";
  // The host eases the sidebar's moves when it can (an older one refuses `transitionMs`).
  const host = useHostProtocol();
  const motion = host?.motion === true;
  // A host that knows `passKeys` lets the shell's shortcuts skip a focused page.
  const pagePassKeys = useMemo(() => (host?.embedKeys === true ? passKeys(platform) : undefined), [host, platform]);
  const held = useHeld(state.sidebar, motion ? HIDE_MS : 0);
  const side = sidebarLayout(state.sidebar, held, motion);
  const floating = side.look === "floating";
  // The window controls sit in the sidebar's top row: they go with it (pinned or
  // peeking keeps them), on a compositor that can hide them.
  useHideWindowControls(state.sidebar === "hidden");
  return (
    <ThemeContext.Provider value={theme}>
      <View
        // The window's background is the sidebar's glass (the tint over it), or solid.
        material={look.material}
        materialTint={look.materialTint}
        style={{ flex: 1, flexDirection: "row", backgroundColor: theme.toolbar, focusRingColor: theme.focus }}
        onWindowKeyDown={(key) => {
          // Escape puts away what Chrome asked first (a quiet request stays until answered).
          const front = key.key === "escape" ? frontRequest(shownRequests) : null;
          if (front) return answer({ id: front.id, ...(front.type === "dialog" ? { accept: false } : {}) });
          const action = keyAction(state, platform, key);
          if (action) dispatch(action);
        }}
      >
        <GlassTint color={look.tint} />
        {/* The same box whether the sidebar is hidden or floats over it: Chrome isn't resized for a peek,
            and is resized once as a pinned sidebar comes or goes, never with its frames (`slide.ts`). */}
        <View style={{ flex: 1, padding: GUTTER, paddingLeft: side.pageLeft }}>
          <ThemeContext.Provider value={plain}>
            <Page
              tab={activeTab(state)}
              pageSocket={engine?.pageSocket}
              onReload={reload}
              engineGone={engineGone}
              onRestart={restart}
              passKeys={pagePassKeys}
            />
          </ThemeContext.Provider>
          {state.find ? (
            <View style={{ position: "absolute", top: GUTTER + SPACE.sm, right: GUTTER + SPACE.md }}>
              <ThemeContext.Provider value={raisedTheme}>
                <FindBar find={state.find} dispatch={dispatch} look={raised} />
              </ThemeContext.Provider>
            </View>
          ) : null}
          {library.card ? (
            <View style={{ position: "absolute", right: GUTTER + SPACE.md, bottom: GUTTER + SPACE.md }}>
              <ThemeContext.Provider value={raisedTheme}>
                <DownloadCard library={library} dispatch={dispatch} look={raised} />
              </ThemeContext.Provider>
            </View>
          ) : null}
          {shownRequests.length > 0 ? (
            <View style={{ position: "absolute", left: side.pageLeft, top: GUTTER, right: GUTTER, bottom: GUTTER }}>
              <ThemeContext.Provider value={raisedTheme}>
                <Requests requests={shownRequests} answer={answer} />
              </ThemeContext.Provider>
            </View>
          ) : null}
        </View>
        <Gutter pinned={pinned} dispatch={dispatch} />
        {/* The sidebar's layer, always there, sliding in and out of the window's left edge.
            Floating, the pointer leaving it and its inset puts it away, unless something opened
            from it is up (`settlePeek`); coming back onto it holds it out again. */}
        <View
          dragRegion
          onHoverChange={
            floating
              ? (hovered) => {
                  if (!hovered || state.sidebar === "peek") dispatch({ type: "peekSidebar", open: hovered });
                }
              : undefined
          }
          style={{
            position: "absolute",
            left: side.left,
            top: 0,
            bottom: 0,
            width: floating ? SIDEBAR_WIDTH + 2 * FLOAT_INSET : SIDEBAR_WIDTH,
            transitionMs: side.ms,
          }}
        >
          {side.drawn ? (
            <ThemeContext.Provider value={floating ? floatTheme : theme}>
              <Sidebar
                state={state}
                dispatch={dispatch}
                platform={platform}
                look={floating ? floatLook : look}
                floating={floating}
              />
            </ThemeContext.Provider>
          ) : null}
        </View>
        <ThemeContext.Provider value={raisedTheme}>
          {state.customize ? <GlassPanel glass={state.glass} dark={dark} look={raised} dispatch={dispatch} /> : null}
          <SpaceOverlays state={state} dispatch={dispatch} platform={platform} look={raised} />
          <LibraryLayer
            panel={panel}
            library={library}
            dispatch={dispatch}
            look={raised}
            newTab={(url) => dispatch({ type: "go", text: url, newTab: true })}
          />
          <CommandBar state={state} dispatch={dispatch} platform={platform} look={raised} />
        </ThemeContext.Provider>
        <ThemeContext.Provider value={plain}>{agents ? <AgentsLayer hub={agents} /> : null}</ThemeContext.Provider>
      </View>
    </ThemeContext.Provider>
  );
}

/**
 * The gutter round the page moves the window, as the sidebar's empty places
 * do; with the sidebar hidden, its left edge brings the sidebar out.
 */
function Gutter({ pinned, dispatch }: { pinned: boolean; dispatch: (action: Action) => void }): React.ReactElement {
  const strip = { position: "absolute" as const };
  return (
    <>
      <View dragRegion style={{ ...strip, top: 0, left: 0, right: 0, height: GUTTER }} />
      <View dragRegion style={{ ...strip, bottom: 0, left: 0, right: 0, height: GUTTER }} />
      <View dragRegion style={{ ...strip, top: 0, bottom: 0, right: 0, width: GUTTER }} />
      {pinned ? null : (
        <View
          dragRegion
          onHoverChange={(hovered) => hovered && dispatch({ type: "peekSidebar", open: true })}
          style={{ ...strip, top: 0, bottom: 0, left: 0, width: EDGE }}
        />
      )}
    </>
  );
}
