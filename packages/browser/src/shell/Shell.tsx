/**
 * The browser window: the sidebar on the window's glass (or the toolbar's
 * color where there is none), the page beside it with its own corners, and
 * the command bar over both. Hidden, the sidebar leaves the page the window
 * (an 8px gutter round it still moves the window) and floats out from the
 * window's left edge. Shortcuts take the platform's key (❖ on Dashi, ⌘ on
 * macOS, Ctrl elsewhere).
 */
import { useWindowAppearance, useWindowGlass, View, type WindowKeyInfo } from "@mirinjs/metal";
import { useCallback, useEffect, useMemo, useReducer, useRef } from "react";
import { engineCommands } from "../bridge/commands.ts";
import type { Engine } from "../bridge/engine.ts";
import { holdsShortcutKey, type Platform } from "../platform.ts";
import { commandItems } from "../state/commands.ts";
import { activeTab, reduce } from "../state/reduce.ts";
import { stubState } from "../state/stub.ts";
import type { Action, BrowserState, ThemeSetting } from "../state/types.ts";
import { isDark, ThemeContext, themeFor } from "../theme.ts";
import { CommandBar } from "./CommandBar.tsx";
import { Page } from "./Page.tsx";
import { FLOAT_INSET, SIDEBAR_WIDTH, Sidebar } from "./Sidebar.tsx";

/** The gutter round the page. */
const GUTTER = 8;
/** How far in from the window's left edge the pointer brings out a hidden sidebar. */
const EDGE = 12;

/** What a key no field took does: an action, or nothing. */
export function keyAction(state: BrowserState, platform: Platform, key: WindowKeyInfo): Action | null {
  if (state.command) {
    const count = commandItems(state, platform).length;
    if (key.key === "escape") return { type: "closeCommand" };
    if (key.key === "down") return { type: "select", by: 1, count };
    if (key.key === "up") return { type: "select", by: -1, count };
  }
  if (key.key === "escape" && state.editingAddress) return { type: "editAddress", editing: false };
  if (key.key === "tab" && key.ctrl && !key.alt && !key.meta) return { type: "cycle", by: key.shift ? -1 : 1 };
  if (!holdsShortcutKey(platform, key) || key.shift) return null;
  const tab = activeTab(state);
  switch (key.key) {
    case "l":
      return state.command ? { type: "closeCommand" } : { type: "openCommand", newTab: false };
    case "t":
      return { type: "openCommand", newTab: true };
    case "w":
      return tab ? { type: "close", tab: tab.id } : null;
    case "s":
      return { type: "toggleSidebar" };
    default:
      return null;
  }
}

export function Shell({
  platform,
  engine,
  theme: initialTheme = "system",
}: {
  platform: Platform;
  engine?: Engine;
  theme?: ThemeSetting;
}): React.ReactElement {
  const [state, apply] = useReducer(reduce, undefined, () => stubState(engine !== undefined, initialTheme));
  const appearance = useWindowAppearance();
  const glass = useWindowGlass();
  const dark = isDark(state.theme, appearance);
  const theme = useMemo(() => themeFor(dark, glass.drawing), [dark, glass.drawing]);
  // Chrome follows, so pages' `prefers-color-scheme` match. Following the
  // desktop, it waits for the host to say which it is (Chrome started with
  // the desktop's scheme already, engine.ts).
  const known = state.theme !== "system" || appearance !== null;
  useEffect(() => {
    if (known) engine?.send({ type: "colorScheme", scheme: dark ? "dark" : "light" });
  }, [engine, known, dark]);
  const latest = useRef(state);
  latest.current = state;
  // Every action moves the shell's state; with Chrome as the engine it also
  // asks Chrome, read against the state before it.
  const dispatch = useCallback(
    (action: Action) => {
      if (engine) for (const command of engineCommands(latest.current, action)) engine.send(command);
      apply(action);
    },
    [engine],
  );
  useEffect(() => engine?.onTabs((tabs) => apply({ type: "engineTabs", tabs })), [engine]);
  const pinned = state.sidebar === "pinned";
  return (
    <ThemeContext.Provider value={theme}>
      <View
        // The window's background is glass where the compositor draws it.
        material={glass.available ? "regular" : undefined}
        style={{ flex: 1, flexDirection: "row", backgroundColor: theme.toolbar }}
        onWindowKeyDown={(key) => {
          const action = keyAction(state, platform, key);
          if (action) dispatch(action);
        }}
      >
        {pinned ? <Sidebar state={state} dispatch={dispatch} platform={platform} /> : null}
        {/* The same box whether the sidebar is hidden or floats over it: Chrome isn't resized for a peek. */}
        <View style={{ flex: 1, padding: GUTTER, paddingLeft: pinned ? 0 : GUTTER }}>
          <Page tab={activeTab(state)} pageSocket={engine?.pageSocket} />
        </View>
        <Gutter pinned={pinned} dispatch={dispatch} />
        {state.sidebar === "peek" ? (
          // The floating sidebar and the inset round it: the pointer leaving both puts it away.
          <View
            dragRegion
            onHoverChange={(hovered) => hovered || dispatch({ type: "peekSidebar", open: false })}
            style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: SIDEBAR_WIDTH + 2 * FLOAT_INSET }}
          >
            <Sidebar state={state} dispatch={dispatch} platform={platform} floating />
          </View>
        ) : null}
        <CommandBar state={state} dispatch={dispatch} platform={platform} />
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
