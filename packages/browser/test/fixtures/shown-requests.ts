/**
 * The requests drawn over a page with the window's keys going to its menus, as the Shell does, and
 * the drawn tree read back: for the menus' tests (`menu-keys.test.tsx`, `menu-rows.test.tsx`).
 */
import { type NativeTransport, render, type WindowKeyInfo } from "@mirinjs/metal";
import { createElement } from "react";
import type { ShellRequest } from "../../src/bridge/protocol.ts";
import { MenuKeysContext, newMenuKeys } from "../../src/shell/menu-hands.tsx";
import type { MenuContext } from "../../src/shell/PageMenu.tsx";
import { Requests } from "../../src/shell/Requests.tsx";
import type { Space } from "../../src/state/types.ts";

export type Node = { props?: Record<string, unknown>; children?: Node[] };

/** Renders the requests over a page, with the window's keys going to its menus, as the Shell does. */
export async function shown(requests: ShellRequest[], spaces: Space[] = [], context: Partial<MenuContext> = {}) {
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
          ...context,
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
    /** An event from the host, as it would send it (a `protocol` line, a `contextmenu`, a `press`). */
    send: async (event: Record<string, unknown>) => {
      send(event);
      await settle();
    },
    unmount: () => root.unmount(),
  };
}
