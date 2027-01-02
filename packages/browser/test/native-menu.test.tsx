/** macOS's own menus: what the host is sent for the shell's rows, and what a chosen row does. */
import { expect, test } from "bun:test";
import { DesktopError, type NativeTransport, type PopupMenuItem, render } from "@mirinjs/metal";
import { useState } from "react";
import { Divider, Item, nativeRows } from "../src/shell/menu-parts.tsx";
import { NativeMenuContext, type OpenNativeMenu } from "../src/shell/native-menu.tsx";
import { SpaceOverlays } from "../src/shell/SpaceOverlays.tsx";
import { Requests } from "../src/shell/Requests.tsx";
import { NativeChoices, nativeLabel, nativeShortcut } from "../src/state/native-menu.ts";
import type { GlassLook } from "../src/glass.ts";
import type { Answer, ShellRequest } from "../src/bridge/protocol.ts";
import { stubState } from "../src/state/stub.ts";
import type { Action, BrowserState } from "../src/state/types.ts";

const LOOK = { material: undefined, materialTint: undefined, tint: null, solid: "#222", ink: null } as unknown as GlassLook;

const transport = () => ({ send() {}, onEvent() {}, onClose() {}, simulate() {}, close() {} }) as unknown as NativeTransport;

/** A host's `popupMenu` that shows nothing and is answered by the test. */
function fakeMenus() {
  const opened: { items: readonly PopupMenuItem[]; at: { x: number; y: number }; answer: (id: string | null) => void; isClosed: boolean }[] = [];
  const open: OpenNativeMenu = (items, at) => {
    const { promise, resolve } = Promise.withResolvers<string | null>();
    const menu = { items, at, answer: resolve, isClosed: false };
    opened.push(menu);
    return {
      chosen: promise,
      update: async (next) => { menu.items = next; },
      close: async () => { menu.isClosed = true; },
    };
  };
  const idOf = (label: string, items = opened.at(-1)?.items ?? []): string | undefined => {
    for (const item of items) {
      if (item.type === "command" && item.label === label) return item.id;
      const nested = item.type === "submenu" ? idOf(label, item.items) : undefined;
      if (nested) return nested;
    }
  };
  return { opened, open, idOf };
}

test("shortcuts become the host's, and words that are none are left out", () => {
  expect(["⌘T", "⌘⇧O", "⌃⇧N", "⌥⌘i", "⌘["].map(nativeShortcut)).toEqual(["Cmd+T", "Cmd+Shift+O", "Ctrl+Shift+N", "Cmd+Alt+I", "Cmd+["]);
  expect([null, undefined, "", "⌥ click", "Frees memory", "⌘←", "T", "⌘"].map(nativeShortcut)).toEqual(Array(8).fill(undefined));
});

test("labels fit the host's rules", () => {
  expect(nativeLabel("Two\nlines\u0000here")).toBe("Two lines here");
  expect(nativeLabel("  ")).toBe("Untitled");
  expect(nativeLabel("\u2003Inner")).toBe("\u2003Inner");
  const long = nativeLabel("😀".repeat(200));
  expect(Array.from(long)).toHaveLength(60);
  expect(Buffer.byteLength(long)).toBeLessThanOrEqual(256);
});

test("an id keeps naming its row when the rows before it change", () => {
  const ran: string[] = [];
  const row = (key: string) => ({ kind: "item" as const, key, label: key, run: () => ran.push(key) });
  const choices = new NativeChoices();
  const id = (items: PopupMenuItem[] | null, label: string) => items?.find((item) => item.type === "command" && item.label === label);
  const before = id(choices.items([row("copy"), row("reload")]), "reload");
  const after = id(choices.items([row("spelling"), row("reload")]), "reload");
  expect(after).toEqual(before as PopupMenuItem);
  if (before?.type === "command") choices.run(before.id);
  expect(ran).toEqual(["reload"]);
  const twins = choices.items([row("same"), row("same")]);
  expect(new Set(twins?.map((item) => item.type === "command" && item.id)).size).toBe(2);
  expect(choices.items(Array.from({ length: 513 }, (_, i) => row(`${i}`)))).toBeNull();
});

test("a menu of rows alone is the system's; anything else in it is drawn", () => {
  const rows = nativeRows([<Item key="a" label="A" detail="⌘A" />, null, false, <Divider key="line" />, <Item key="b" label="B" sub={<Item label="C" />} />]);
  expect(rows).toMatchObject([{ key: "a", keys: "⌘A" }, { kind: "line" }, { key: "b", items: [{ label: "C" }] }]);
  expect(nativeRows([<Item key="a" label="A" />, <input key="field" />])).toBeNull();
});

function overlays(state: BrowserState, open: OpenNativeMenu, dispatch: (action: Action) => void) {
  return (
    <NativeMenuContext.Provider value={open}>
      <SpaceOverlays state={state} dispatch={dispatch} platform="mac" look={LOOK} />
    </NativeMenuContext.Provider>
  );
}

test("the sidebar's menu opens at the pointer, runs the chosen row, then goes", async () => {
  const { opened, open, idOf } = fakeMenus();
  const actions: Action[] = [];
  const state = { ...stubState(), overlay: { kind: "sidebarMenu" as const, x: 40, y: 300 } };
  const root = render(overlays(state, open, (action) => actions.push(action)), transport());
  await Bun.sleep(20);
  expect(opened).toHaveLength(1);
  expect(opened[0]?.at).toEqual({ x: 40, y: 300 });
  expect(opened[0]?.items[0]).toMatchObject({ type: "command", label: "New tab", shortcut: "Cmd+T" });
  opened[0]?.answer(idOf("New tab") ?? null);
  await Bun.sleep(20);
  expect(actions).toEqual([{ type: "newTab" }, { type: "closeOverlay" }]);
  root.unmount();
});

test("Escape or a press outside puts the overlay away", async () => {
  const { opened, open } = fakeMenus();
  const actions: Action[] = [];
  const state = { ...stubState(), overlay: { kind: "sidebarMenu" as const, x: 1, y: 1 } };
  const root = render(overlays(state, open, (action) => actions.push(action)), transport());
  await Bun.sleep(20);
  opened[0]?.answer(null);
  await Bun.sleep(20);
  expect(actions).toEqual([{ type: "closeOverlay" }]);
  root.unmount();
  await Bun.sleep(20);
  expect(opened[0]?.isClosed).toBe(true);
});

test("a page's menu opens at its place in the window, follows late rows and answers once", async () => {
  const { opened, open, idOf } = fakeMenus();
  const answers: Answer[] = [];
  const request = { type: "menu", id: 9, tab: 1, x: 10, y: 20, link: "", selection: "", items: [{ id: "reload", label: "Reload", enabled: true }] } as unknown as Extract<ShellRequest, { type: "menu" }>;
  let suggest = (_: typeof request.items): void => {};
  const Page = () => {
    const [items, setItems] = useState(request.items);
    suggest = setItems;
    return (
    <NativeMenuContext.Provider value={open}>
      <Requests
        requests={[{ ...request, items }]}
        answer={(answer) => answers.push(answer)}
        owners={new Map([["page", { x: 200, y: 50, width: 800, height: 600 }]])}
        idOf={() => "page"}
        window={{ width: 1000, height: 700 }}
      />
    </NativeMenuContext.Provider>
    );
  };
  const root = render(<Page />, transport());
  await Bun.sleep(20);
  expect(opened[0]?.at).toEqual({ x: 210, y: 70 });
  suggest([{ id: "chrome:1", label: "spelling", enabled: true }, ...request.items]);
  await Bun.sleep(20);
  expect(opened).toHaveLength(1);
  expect(opened[0]?.items).toHaveLength(2);
  opened[0]?.answer(idOf("spelling") ?? null);
  await Bun.sleep(20);
  expect(answers).toEqual([{ id: 9, choice: "chrome:1" }]);
  root.unmount();
});

test("a page's menu the host can't show is drawn, and takes the keys from the page", async () => {
  const request = { type: "menu", id: 9, tab: 1, x: 10, y: 20, link: "", selection: "", items: [{ id: "reload", label: "Reload", enabled: true }] } as unknown as ShellRequest;
  const open: OpenNativeMenu = () => ({ chosen: Promise.reject(new DesktopError("unsupported")), update: async () => {}, close: async () => {} });
  const root = render(
    <NativeMenuContext.Provider value={open}>
      <Requests requests={[request]} answer={() => {}} owners={new Map([["page", { x: 200, y: 50, width: 800, height: 600 }]])} idOf={() => "page"} window={{ width: 1000, height: 700 }} />
    </NativeMenuContext.Provider>,
    transport(),
  );
  await Bun.sleep(40);
  expect(root.lastTree()).toContain('"Reload"');
  expect(root.lastTree()).toContain('"focusTrap":true');
  root.unmount();
});
