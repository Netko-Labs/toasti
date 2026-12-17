/**
 * The hands on a menu (findings H6, H7, M4, M5 in tasks/menus/findings): the keys in a menu or a
 * list, one highlight with the pointer, a submenu beside its row, and the keyboard given back to
 * the page after.
 */
import { describe, expect, test } from "bun:test";
import { type NativeTransport, render, type WindowKeyInfo } from "@mirinjs/metal";
import { createElement } from "react";
import type { ShellRequest } from "../src/bridge/protocol.ts";
import { type KeyRow, menuKey, NOTHING_TYPED, TYPEAHEAD_MS } from "../src/state/menu-keys.ts";
import { MenuKeysContext, newMenuKeys, OPEN_MS } from "../src/shell/menu-hands.tsx";
import { Requests } from "../src/shell/Requests.tsx";
import type { Space } from "../src/state/types.ts";

const rows: KeyRow[] = [
  { label: "Back", enabled: false },
  { label: "Forward", enabled: true },
  { label: "Reload", enabled: true },
  { label: "Save page as…", enabled: true },
  { label: "Print", enabled: false },
  { label: "Select all", enabled: true },
  { label: "Open in Space", enabled: true, opens: true },
];
const key = (name: string, more: Partial<WindowKeyInfo> = {}) => ({ key: name, ...more });
const at = (active: number | null, name: string, more: Partial<WindowKeyInfo> = {}, child = false) =>
  menuKey(rows, active, key(name, more), NOTHING_TYPED, 0, child);

describe("H6: the keys in a menu", () => {
  test("↓ and ↑ skip what can't be chosen, and go round", () => {
    expect(at(null, "down")?.active).toBe(1);
    expect(at(3, "down")?.active).toBe(5);
    expect(at(6, "down")?.active).toBe(1);
    expect(at(null, "up")?.active).toBe(6);
    expect(at(1, "up")?.active).toBe(6);
    expect(at(5, "up")?.active).toBe(3);
  });

  test("Home, End, Page Up and Page Down go to the first and last that can be chosen", () => {
    expect(at(3, "home")?.active).toBe(1);
    expect(at(3, "pageup")?.active).toBe(1);
    expect(at(1, "end")?.active).toBe(6);
    expect(at(1, "pagedown")?.active).toBe(6);
  });

  test("Tab and ⇧Tab stay inside, as ↓ and ↑", () => {
    expect(at(6, "tab")?.active).toBe(1);
    expect(at(1, "tab", { shift: true })?.active).toBe(6);
  });

  test("Enter and Space choose the highlighted row; a disabled or no row does nothing", () => {
    expect(at(2, "enter")?.then).toBe("choose");
    expect(at(2, "space")?.then).toBe("choose");
    expect(at(0, "enter")?.then).toBeUndefined();
    expect(at(null, "enter")?.then).toBeUndefined();
  });

  test("a row with a submenu opens it on →, Enter and Space; ← and Escape close a submenu, Escape the menu", () => {
    expect(at(6, "right")?.then).toBe("open");
    expect(at(6, "enter")?.then).toBe("open");
    expect(at(2, "right")?.then).toBeUndefined();
    expect(at(2, "left")?.then).toBeUndefined();
    expect(at(2, "left", {}, true)?.then).toBe("back");
    expect(at(2, "escape", {}, true)?.then).toBe("back");
    expect(at(2, "escape")?.then).toBe("close");
  });

  test("a shortcut is not the menu's: the window hears it", () => {
    expect(at(2, "l", { meta: true, text: "l" })).toBeNull();
    expect(at(2, "c", { ctrl: true, text: "c" })).toBeNull();
  });

  test("typing goes to the row it starts, the same letter again to the next one, skipping disabled rows", () => {
    const first = menuKey(rows, null, key("s", { text: "s" }), NOTHING_TYPED, 1000);
    expect(first?.active).toBe(3);
    const again = menuKey(rows, first?.active ?? null, key("s", { text: "s" }), first?.typed ?? NOTHING_TYPED, 1100);
    expect(again?.active).toBe(5);
    // "P" is only Print, which is disabled: the highlight stays.
    expect(menuKey(rows, 2, key("p", { text: "p" }), NOTHING_TYPED, 1000)?.active).toBe(2);
  });

  test("letters typed together narrow; a pause starts again", () => {
    const o = menuKey(rows, null, key("o", { text: "o" }), NOTHING_TYPED, 1000);
    expect(o?.active).toBe(6);
    const se = menuKey(rows, null, key("e", { text: "e" }), menuKey(rows, null, key("s", { text: "s" }), NOTHING_TYPED, 1000)?.typed ?? NOTHING_TYPED, 1200);
    expect(se?.active).toBe(5);
    const late = menuKey(rows, 3, key("r", { text: "r" }), { text: "sa", at: 1000 }, 1000 + TYPEAHEAD_MS + 1);
    expect(late?.active).toBe(2);
  });
});

type Node = { props?: Record<string, unknown>; children?: Node[] };

/** Renders the requests over a page, with the window's keys going to its menus, as the Shell does. */
async function shown(requests: ShellRequest[], spaces: Space[] = []) {
  let last = "";
  let feed: ((event: unknown) => void) | null = null;
  const transport = {
    send(line: string) {
      if (line.startsWith('{"type"')) last = line;
    },
    onEvent(handler: (event: unknown) => void) {
      feed = handler;
    },
    onClose() {},
    simulate() {},
    close() {},
  } as unknown as NativeTransport;
  const answers: unknown[] = [];
  const actions: unknown[] = [];
  const keys = newMenuKeys();
  const root = render(
    createElement(
      MenuKeysContext.Provider,
      { value: keys },
      createElement(Requests, {
        requests,
        answer: (a) => answers.push(a),
        owners: new Map([["e1", { x: 100, y: 50, width: 900, height: 700 }]]),
        idOf: (tab: number) => `e${tab}`,
        window: { width: 1200, height: 800 },
        menu: {
          platform: "linux",
          tabOf: () => ({ id: "e1", url: "https://a.test/", title: "A" }) as never,
          canZoom: false,
          spaces,
          canSplit: false,
          dispatch: (action) => actions.push(action),
        },
      }),
    ),
    transport,
  );
  const settle = () => new Promise((done) => setTimeout(done, 15));
  // The first draw, and the menu's keys hooked up after it.
  await new Promise((done) => setTimeout(done, 50));
  const nodes = (): Node[] => {
    const out: Node[] = [];
    const walk = (node: Node): void => {
      out.push(node);
      for (const child of node.children ?? []) walk(child);
    };
    if (last) walk(JSON.parse(last));
    return out;
  };
  const access = (node: Node) => (node.props?.access ?? {}) as { role?: string; label?: string; disabled?: boolean; expanded?: boolean; selected?: boolean };
  const row = (label: string) => nodes().find((node) => access(node).label === label && ["menuitem", "option"].includes(access(node).role ?? ""));
  const send = (event: Record<string, unknown>) => (feed as ((event: unknown) => void) | null)?.(event);
  return {
    answers,
    actions,
    nodes,
    access,
    row,
    /** The row highlighted now: the one with a background among the rows. */
    lit: () =>
      nodes()
        .filter((node) => ["menuitem", "option"].includes(access(node).role ?? "") && node.props?.background !== undefined)
        .map((node) => access(node).label),
    key: async (name: string, more: Partial<WindowKeyInfo> = {}) => {
      const took = keys.key({ key: name, ctrl: false, alt: false, shift: false, meta: false, repeat: false, ...more });
      await settle();
      return took;
    },
    hover: async (label: string, hovered = true) => {
      send({ type: "hover", nodeId: String(row(label)?.props?.id), hovered });
      await settle();
    },
    /** The pointer comes into a menu's card (a submenu's), before its rows. */
    enter: async (label: string) => {
      const card = nodes().find((node) => access(node).role === "menu" && access(node).label === label);
      send({ type: "hover", nodeId: String(card?.props?.id), hovered: true });
      await settle();
    },
    layout: async (label: string, bounds: { x: number; y: number; width: number; height: number }) => {
      send({ type: "resize", nodeId: String(row(label)?.props?.id), bounds });
      await settle();
    },
    settle,
    unmount: () => root.unmount(),
  };
}

const menu = (more: Partial<Extract<ShellRequest, { type: "menu" }>> = {}): ShellRequest => ({
  type: "menu",
  id: 7,
  tab: 1,
  x: 20,
  y: 30,
  items: [
    { id: "back", label: "Back", enabled: false },
    { id: "forward", label: "Forward", enabled: true },
    { id: "reload", label: "Reload", enabled: true },
    { separator: true },
    { id: "selectAll", label: "Select all", enabled: true },
  ],
  link: "",
  image: "",
  selection: "",
  ...more,
});

describe("H6, M5: a page's menu by the keys and the pointer", () => {
  test("the arrows move one highlight, which the pointer shares, and Enter chooses it", async () => {
    const page = await shown([menu()]);
    expect(await page.key("down")).toBe(true);
    expect(page.lit()).toEqual(["Forward"]);
    await page.key("down");
    await page.key("down");
    expect(page.lit()).toEqual(["Select all"]);
    // The pointer takes the highlight, and the keys go on from it.
    await page.hover("Forward");
    expect(page.lit()).toEqual(["Forward"]);
    await page.key("down");
    expect(page.lit()).toEqual(["Reload"]);
    await page.key("enter");
    expect(page.answers).toEqual([{ id: 7, choice: "reload" }]);
    page.unmount();
  });

  test("Escape closes the menu; a shortcut is left to the window", async () => {
    const page = await shown([menu()]);
    expect(await page.key("l", { meta: true, text: "l" })).toBe(false);
    expect(await page.key("escape")).toBe(true);
    expect(page.answers).toEqual([{ id: 7 }]);
    page.unmount();
  });

  test("rows say what they are: disabled, a line, a submenu that is open or not", async () => {
    const spaces = [{ id: "s2", name: "Work", icon: "briefcase", color: "sky", tabs: [], folders: [] }] as unknown as Space[];
    const page = await shown(
      [menu({ items: [{ id: "back", label: "Back", enabled: false }, { separator: true }, { id: "openLinkInSplit", label: "Open link in split", enabled: true }], link: "https://b.test/" })],
      spaces,
    );
    expect(page.access(page.row("Back") ?? {}).disabled).toBe(true);
    expect(page.nodes().some((node) => page.access(node).role === "separator")).toBe(true);
    expect(page.access(page.row("Open in Space") ?? {}).expanded).toBe(false);
    page.unmount();
  });
});

describe("M5: a submenu beside its row", () => {
  const spaces = [
    { id: "s2", name: "Work", icon: "briefcase", color: "sky", tabs: [], folders: [] },
    { id: "s3", name: "Play", icon: "shopping-cart", color: "avocado", tabs: [], folders: [] },
  ] as unknown as Space[];
  const linkMenu = menu({ items: [{ id: "openLinkInNewTab", label: "Open link in new tab", enabled: true }, { id: "openLinkInSplit", label: "Open link in split", enabled: true }], link: "https://b.test/" });

  test("→ opens it beside the menu with its first row lit, ← goes back, Escape closes all", async () => {
    const page = await shown([linkMenu], spaces);
    await page.layout("Open in Space", { x: 127, y: 75, width: 234, height: 32 });
    await page.key("end");
    expect(page.lit()).toEqual(["Open in Space"]);
    await page.key("right");
    expect(page.access(page.row("Open in Space") ?? {}).expanded).toBe(true);
    const sub = page.nodes().find((node) => page.access(node).role === "menu" && page.access(node).label === "Open in Space");
    expect(sub).toBeDefined();
    // Beside the menu, its first row in line with the row that opened it.
    const style = sub?.props as { left?: number; top?: number } | undefined;
    expect(style?.left).toBeGreaterThanOrEqual(127 + 234 + 7);
    expect(style?.top).toBe(75 - 7);
    expect(page.lit()).toContain("Work");
    await page.key("left");
    expect(page.row("Work")).toBeUndefined();
    expect(page.lit()).toEqual(["Open in Space"]);
    await page.key("enter");
    await page.key("down");
    expect(page.lit()).toContain("Play");
    await page.key("enter");
    expect(page.actions).toEqual([{ type: "openInSpace", url: "https://b.test/", space: "s3" }]);
    expect(page.answers).toEqual([{ id: 7 }]);
    page.unmount();
  });

  test("the pointer resting on the row opens it; crossing another row toward it keeps it a moment", async () => {
    const page = await shown([linkMenu], spaces);
    await page.layout("Open in Space", { x: 127, y: 75, width: 234, height: 32 });
    await page.hover("Open in Space");
    expect(page.row("Work")).toBeUndefined();
    await new Promise((done) => setTimeout(done, OPEN_MS + 30));
    expect(page.row("Work")).toBeDefined();
    // On its way, the pointer crosses the other row: the submenu stays, then it reaches it.
    await page.hover("Open in Space", false);
    await page.hover("Open in new tab");
    await page.enter("Open in Space");
    await page.hover("Work");
    await new Promise((done) => setTimeout(done, 400));
    expect(page.row("Work")).toBeDefined();
    expect(page.lit()).toContain("Work");
    page.unmount();
  });

  test("resting on another row closes it", async () => {
    const page = await shown([linkMenu], spaces);
    await page.layout("Open in Space", { x: 127, y: 75, width: 234, height: 32 });
    await page.key("end");
    await page.key("right");
    expect(page.row("Work")).toBeDefined();
    await page.hover("Open in new tab");
    await new Promise((done) => setTimeout(done, 400));
    expect(page.row("Work")).toBeUndefined();
    page.unmount();
  });
});

describe("H6: a <select>'s list by the keys", () => {
  const select: ShellRequest = {
    type: "select",
    id: 9,
    tab: 1,
    x: 10,
    y: 10,
    width: 160,
    height: 24,
    selected: 2,
    items: [
      { kind: "option", label: "Apple", enabled: true, checked: false },
      { kind: "option", label: "Banana", enabled: false, checked: false },
      { kind: "option", label: "Cherry", enabled: true, checked: false },
      { kind: "separator", label: "", enabled: true, checked: false },
      { kind: "option", label: "Cranberry", enabled: true, checked: false },
      { kind: "option", label: "Date", enabled: true, checked: false },
    ],
  } as ShellRequest;

  test("it opens on the chosen option, typing finds one, and Enter chooses", async () => {
    const page = await shown([select]);
    expect(page.lit()).toEqual(["Cherry"]);
    expect(page.access(page.row("Cherry") ?? {})).toMatchObject({ role: "option", selected: true });
    await page.key("up");
    expect(page.lit()).toEqual(["Apple"]);
    await page.key("c", { text: "c" });
    expect(page.lit()).toEqual(["Cherry"]);
    await page.key("c", { text: "c" });
    expect(page.lit()).toEqual(["Cranberry"]);
    // A space typed while finding is part of what is typed ("New York"); Enter chooses.
    await page.key("space", { text: " " });
    expect(page.answers).toEqual([]);
    await page.key("enter");
    expect(page.answers).toEqual([{ id: 9, indices: [4] }]);
    page.unmount();
  });
});
