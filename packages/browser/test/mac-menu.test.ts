import { expect, test } from "bun:test";
import { macCommands, type MacMenu, menuState } from "../src/shell/mac-menu.ts";
import { stubState } from "../src/state/stub.ts";
import type { Action } from "../src/state/types.ts";

function fixture(changes: Partial<ReturnType<typeof menuState>> = {}) {
  const log: (string | Action)[] = [];
  const menu: MacMenu = {
    desktop: {
      minimize: async () => { log.push("minimize"); },
      toggleZoom: async () => { log.push("zoom"); },
      focus: async () => { log.push("focus"); },
      setApplicationMenu: async () => {},
      onApplicationMenu: () => () => {},
    },
    edit: (key) => log.push(key),
    quit: () => log.push("quit"),
  };
  const state = { ...menuState(stubState(false)), ...changes };
  const commands = macCommands(menu, state, (action) => log.push(action));
  return { ...commands, log };
}

test("the Window menu restores the same host, even during setup", () => {
  const { menus, select, log } = fixture({ blocked: true });
  expect(menus.map((menu) => menu.label)).toEqual(["Toasti", "File", "Edit", "View", "History", "Window", "Help"]);
  for (const command of ["new", "minimize", "front", "zoom", "quit"]) select(command);
  expect(log).toEqual(["minimize", "focus", "zoom", "quit"]);
});

test("Edit commands reach the focused field without registering a shortcut that calls itself", () => {
  const { menus, select, log } = fixture();
  const items = menus.find((menu) => menu.label === "Edit")?.items ?? [];
  for (const item of items) {
    if (item.type === "separator") continue;
    expect(item.shortcut).toBeUndefined();
    select(item.id);
  }
  expect(log).toEqual(["cmd-z", "cmd-shift-z", "cmd-x", "cmd-c", "cmd-v", "cmd-a"]);
});

test("menu commands follow the active tab, navigation state and sidebar", () => {
  const { menus, select, log } = fixture({ tab: "a", back: true, forward: false, pinned: false, closed: "b" });
  expect(menus.find((menu) => menu.label === "View")?.items).toContainEqual(
    expect.objectContaining({ label: "Show Sidebar", shortcut: "Cmd+S" }),
  );
  for (const id of ["forward", "back", "sidebar", "closeTab", "reopen", "shortcuts"]) select(id);
  expect(log).toEqual([
    { type: "back" },
    { type: "toggleSidebar" },
    { type: "close", tab: "a" },
    { type: "restoreCleaned", id: "b" },
    { type: "openPage", page: "settings", section: "shortcuts" },
  ]);
});

test("Toasti's new tab page has no developer tools, though Chromium holds a tab for it", () => {
  const blank = (url: string) => {
    const state = stubState(true);
    return menuState({ ...state, spaces: state.spaces.map((space) => ({ ...space, active: "e1", tabs: [{ id: "e1", title: "", url }] })) }).devtools;
  };
  expect(blank("toasti:newtab")).toBeUndefined();
  expect(blank("https://a.example/")).toBe("open");
});

test("the developer tools open and close from View, for a page of Chromium's only", () => {
  const label = (menus: ReturnType<typeof fixture>["menus"]) =>
    menus.find((menu) => menu.label === "View")?.items.find((item) => item.type === "command" && item.id === "devtools");
  const page = fixture({ tab: "e1", devtools: "open" });
  expect(label(page.menus)).toMatchObject({ label: "Open Developer Tools", disabled: false });
  page.select("devtools");
  expect(page.log).toEqual([{ type: "devtools", tab: "e1" }]);
  expect(label(fixture({ tab: "e2", devtools: "close" }).menus)).toMatchObject({ label: "Close Developer Tools" });
  expect(label(fixture({ tab: "toasti-1", devtools: undefined }).menus)).toMatchObject({ disabled: true });
});
