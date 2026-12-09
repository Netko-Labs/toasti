/**
 * The browser window: the sidebar on the toolbar's color, the page beside
 * it with its own corners, and the command bar over both. Shortcuts take
 * the platform's key (❖ on Dashi, ⌘ on macOS, Ctrl elsewhere).
 */
import { View, type WindowKeyInfo } from "@mirinjs/metal";
import { useCallback, useEffect, useReducer, useRef } from "react";
import { engineCommands } from "../bridge/commands.ts";
import type { Engine } from "../bridge/engine.ts";
import { holdsShortcutKey, type Platform } from "../platform.ts";
import { commandItems } from "../state/commands.ts";
import { activeTab, reduce } from "../state/reduce.ts";
import { stubState } from "../state/stub.ts";
import type { Action, BrowserState } from "../state/types.ts";
import { useTheme } from "../theme.ts";
import { CommandBar } from "./CommandBar.tsx";
import { Page } from "./Page.tsx";
import { Sidebar } from "./Sidebar.tsx";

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
    default:
      return null;
  }
}

export function Shell({ platform, engine }: { platform: Platform; engine?: Engine }): React.ReactElement {
  const theme = useTheme();
  const [state, apply] = useReducer(reduce, engine !== undefined, stubState);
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
  return (
    <View
      style={{ flex: 1, flexDirection: "row", backgroundColor: theme.toolbar }}
      onWindowKeyDown={(key) => {
        const action = keyAction(state, platform, key);
        if (action) dispatch(action);
      }}
    >
      <Sidebar state={state} dispatch={dispatch} platform={platform} />
      <View style={{ flex: 1, paddingTop: 8, paddingRight: 8, paddingBottom: 8 }}>
        <Page tab={activeTab(state)} pageSocket={engine?.pageSocket} />
      </View>
      <CommandBar state={state} dispatch={dispatch} platform={platform} />
    </View>
  );
}
