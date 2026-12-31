/** The macOS menu bar belongs to the same host as the window. Only send a
 * replacement when something AppKit displays or enables has changed. */
import type { ApplicationMenu, ApplicationMenuItem, DesktopServices } from "@mirinjs/metal";
import { useEffect, useRef } from "react";
import { engineId } from "../state/engine-tabs.ts";
import { internalPage } from "../state/internal.ts";
import { activeTab, currentSpace } from "../state/reduce.ts";
import type { Action, BrowserState } from "../state/types.ts";
import { type UpdateModel, useUpdates } from "./updates.ts";

export interface MacMenu {
  desktop: Pick<DesktopServices, "setApplicationMenu" | "onApplicationMenu" | "minimize" | "toggleZoom" | "focus">;
  edit: (keystroke: string) => void;
  quit: () => void;
}

type Dispatch = (action: Action) => void;
type Command = () => void | Promise<void>;
const separator = { type: "separator" } as const;

export function menuState(state: BrowserState) {
  const tab = activeTab(state);
  return {
    blocked: Boolean(state.welcome || state.askEngine),
    tab: tab?.id,
    devtools: tab && engineId(tab.id) !== null && internalPage(tab.url) === null ? (tab.inspects ? ("close" as const) : ("open" as const)) : undefined,
    back: Boolean(tab?.canGoBack),
    forward: Boolean(tab?.canGoForward),
    loading: Boolean(tab?.loading),
    cycle: currentSpace(state).tabs.length > 1,
    closed: state.cleaned[0]?.id,
    pinned: state.sidebar === "pinned",
  };
}

export function macCommands(
  { desktop, edit, quit }: MacMenu,
  state: ReturnType<typeof menuState>,
  dispatch: Dispatch,
  updates: UpdateModel | null = null,
): { menus: ApplicationMenu[]; select: (id: string) => void } {
  const commands = new Map<string, Command>();
  const item = (id: string, label: string, run: Command, shortcut?: string, disabled = false): ApplicationMenuItem => {
    if (!disabled) commands.set(id, run);
    return { type: "command", id, label, shortcut, disabled };
  };
  const action = (id: string, label: string, what: Action, shortcut?: string, disabled = false) =>
    item(id, label, () => dispatch(what), shortcut, disabled || state.blocked);
  // The focused field or web page owns Edit shortcuts. Registering the same
  // shortcut here would intercept the forwarded key and invoke the menu again.
  const field = (id: string, label: string, key: string) => item(id, label, () => edit(key));
  const ready = updates?.status.kind === "ready";
  const update = updates
    ? [
        item("update", ready ? "Restart to Update" : "Check for Updates…", () => {
          if (ready) return updates.restart();
          dispatch({ type: "openPage", page: "about" });
          updates.check();
        }, undefined, state.blocked || updates.status.kind === "installing"),
      ]
    : [];
  const menus: ApplicationMenu[] = [
    {
      label: "Toasti",
      items: [
        action("about", "About Toasti", { type: "openPage", page: "about" }),
        ...update,
        separator,
        action("settings", "Settings…", { type: "openPage", page: "settings" }),
        separator,
        item("quit", "Quit Toasti", quit, "Cmd+Q"),
      ],
    },
    {
      label: "File",
      items: [
        action("new", "New Tab", { type: "newTab" }, "Cmd+T"),
        action("location", "Open Location…", { type: "openCommand", newTab: false, address: true }, "Cmd+L"),
        separator,
        action("import", "Import from Another Browser…", { type: "openImport" }),
        separator,
        item("closeTab", "Close Tab", () => {
          if (state.tab) dispatch({ type: "close", tab: state.tab });
        }, "Cmd+W", state.blocked || !state.tab),
        item("closeWindow", "Close Window", quit, "Cmd+Shift+W"),
      ],
    },
    {
      label: "Edit",
      items: [
        field("undo", "Undo", "cmd-z"),
        field("redo", "Redo", "cmd-shift-z"),
        separator,
        field("cut", "Cut", "cmd-x"),
        field("copy", "Copy", "cmd-c"),
        field("paste", "Paste", "cmd-v"),
        field("selectAll", "Select All", "cmd-a"),
      ],
    },
    {
      label: "View",
      items: [
        action("reload", "Reload Page", { type: "reload" }, "Cmd+R", !state.tab),
        action("stop", "Stop Loading", { type: "stop" }, undefined, !state.loading),
        separator,
        // Its shortcut is ⌥⌘I (`keyAction`): Mirin's menus know no Option.
        item("devtools", state.devtools === "close" ? "Close Developer Tools" : "Open Developer Tools", () => {
          if (state.tab) dispatch({ type: "devtools", tab: state.tab });
        }, undefined, state.blocked || !state.devtools),
        separator,
        action("sidebar", state.pinned ? "Hide Sidebar" : "Show Sidebar", { type: "toggleSidebar" }, "Cmd+S"),
        action("colour", "Sidebar Colour and Glass…", { type: "customize", open: true, scope: "space" }),
        // AppKit adds Enter/Exit Full Screen to View.
      ],
    },
    {
      label: "History",
      items: [
        action("back", "Back", { type: "back" }, undefined, !state.back),
        action("forward", "Forward", { type: "forward" }, undefined, !state.forward),
        separator,
        item("reopen", "Reopen Closed Tab", () => {
          if (state.closed) dispatch({ type: "restoreCleaned", id: state.closed });
        }, "Cmd+Shift+T", state.blocked || !state.closed),
      ],
    },
    {
      label: "Window",
      items: [
        item("minimize", "Minimize", () => desktop.minimize(), "Cmd+M"),
        item("zoom", "Zoom", () => desktop.toggleZoom()),
        separator,
        action("next", "Select Next Tab", { type: "cycle", by: 1 }, undefined, !state.cycle),
        action("previous", "Select Previous Tab", { type: "cycle", by: -1 }, undefined, !state.cycle),
        separator,
        item("front", "Bring to Front", () => desktop.focus()),
      ],
    },
    {
      label: "Help",
      items: [
        action("shortcuts", "Keyboard Shortcuts", { type: "openPage", page: "settings", section: "shortcuts" }),
      ],
    },
  ];
  return {
    menus,
    select(id) {
      const command = commands.get(id);
      if (command) void Promise.resolve(command()).catch((error: unknown) => console.error("toasti: menu command failed", error));
    },
  };
}

export function useMacMenu(menu: MacMenu | undefined, state: BrowserState, dispatch: Dispatch): void {
  const { blocked, tab, devtools, back, forward, loading, cycle, closed, pinned } = menuState(state);
  const updates = useUpdates();
  const latest = useRef(updates);
  latest.current = updates;
  const updating = updates?.status.kind;
  const updateItem = updating === "ready" || updating === "installing" ? updating : updating && "check";
  useEffect(() => {
    if (!menu) return;
    const { menus, select } = macCommands(menu, { blocked, tab, devtools, back, forward, loading, cycle, closed, pinned }, dispatch, latest.current);
    const off = menu.desktop.onApplicationMenu(select);
    void menu.desktop.setApplicationMenu(menus).catch((error: unknown) => console.error("toasti: menu unavailable", error));
    return off;
  }, [menu, dispatch, blocked, tab, devtools, back, forward, loading, cycle, closed, pinned, updateItem]);
}
