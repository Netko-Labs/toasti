import { describe, expect, test } from "bun:test";
import { type NativeTransport, render } from "@mirinjs/metal";
import type { ReactElement } from "react";
import type { ShellRequest } from "../src/bridge/protocol.ts";
import { GlanceLayer } from "../src/shell/Glance.tsx";
import { Outside } from "../src/shell/popup-parts.tsx";
import { arrive, inWindow, isMenuOverlay, type Owners, shownRequests, stalePopups } from "../src/state/popups.ts";
import type { Tab } from "../src/state/types.ts";

const menu = (id: number, tab: number, x = 10, y = 20): ShellRequest => ({ type: "menu", id, tab, x, y, items: [], link: "", image: "", selection: "" });
const select = (id: number, tab: number): ShellRequest => ({
  type: "select", id, tab, x: 5, y: 6, width: 100, height: 24, selected: 0, multiple: false, items: [],
});
const alert = (id: number, tab: number): ShellRequest => ({ type: "dialog", id, tab, kind: "alert", title: "", message: "hi", default: "", reload: false });
const idOf = (tab: number) => `e${tab}`;
const box = (x: number, y: number, width = 600, height = 400) => ({ x, y, width, height });
const tabs = (list: { id: string; url: string; crashed?: string }[]) => (engineTab: number) => list.find((t) => t.id === idOf(engineTab));

describe("a popup belongs to its page", () => {
  test("H1: under a Glance only the Glance takes input, so the page behind it opens no menu", async () => {
    let frame = "";
    const transport: NativeTransport = {
      send(line) {
        if (line.startsWith('{"type"')) frame = line;
      },
      onEvent() {}, onClose() {}, simulate() {}, close() {},
    };
    const glance = { id: "e2", title: "", url: "https://b.test/" } as Tab;
    const root = render(
      <GlanceLayer glance={glance} area={{ width: 1200, height: 800 }} canSplit platform="linux" dispatch={() => {}}>
        {null}
      </GlanceLayer>,
      transport,
    );
    await Bun.sleep(50);
    root.unmount();
    // The layer over the page area blocks every button and the wheel from the embeds under it.
    expect(JSON.parse(frame).props.occlude).toBe(true);
    // A menu the page behind asked for is not its to show while the Glance is up.
    const owners: Owners = new Map([["e2", box(80, 60)]]);
    const known = tabs([{ id: "e1", url: "https://a.test/" }, { id: "e2", url: "https://b.test/" }]);
    expect(stalePopups([menu(1, 1)], owners, known, new Map())).toEqual([1]);
    expect(stalePopups([menu(2, 2)], owners, known, new Map())).toEqual([]);
  });

  test("H2 (the shell's half): a page that navigates, crashes or closes takes its popup with it", () => {
    const owners: Owners = new Map([["e1", box(8, 8)]]);
    const opened = new Map([[1, "https://a.test/back"]]);
    expect(stalePopups([menu(1, 1)], owners, tabs([{ id: "e1", url: "https://a.test/back" }]), opened)).toEqual([]);
    expect(stalePopups([menu(1, 1)], owners, tabs([{ id: "e1", url: "https://a.test/other" }]), opened)).toEqual([1]);
    expect(stalePopups([select(1, 1)], owners, tabs([{ id: "e1", url: "https://a.test/back", crashed: "crashed" }]), opened)).toEqual([1]);
    expect(stalePopups([menu(1, 1)], owners, tabs([]), opened)).toEqual([1]);
  });

  test("H3: a pane's menu shows at the pane, from its own embed's box", () => {
    const owners: Owners = new Map([["e1", box(258, 8, 680, 900)], ["e2", box(948, 8, 680, 900)]]);
    const requests = [menu(7, 2, 227, 358)];
    expect(shownRequests(requests, owners, idOf).map((r) => r.id)).toEqual([7]);
    const placed = inWindow(requests[0] as Extract<ShellRequest, { type: "menu" }>, owners.get("e2")!);
    expect([placed.x, placed.y]).toEqual([1175, 366]);
  });

  test("H8: in Zen mode and fullscreen the page has the window, so the point is the page's own", () => {
    // The embed's painted box says where the page is: no sidebar or gutter is added by hand.
    expect(inWindow(menu(1, 1, 602, 301) as Extract<ShellRequest, { type: "menu" }>, box(0, 0, 1646, 930))).toMatchObject({ x: 602, y: 301 });
    // The sidebar on the right: the page starts at the gutter.
    expect(inWindow(menu(1, 1, 100, 50) as Extract<ShellRequest, { type: "menu" }>, box(8, 8))).toMatchObject({ x: 108, y: 58 });
  });

  test("H9: a newer popup replaces the older ones (answered as dismissed); dialogs keep their queue", () => {
    let requests: ShellRequest[] = [];
    const replaced: number[] = [];
    for (const message of [alert(1, 1), menu(2, 1), menu(3, 1), select(4, 1), menu(5, 1)]) {
      const next = arrive(requests, message);
      requests = next.requests;
      replaced.push(...next.replaced);
    }
    expect(requests.map((r) => r.id)).toEqual([1, 5]);
    expect(replaced).toEqual([2, 3, 4]);
    expect(arrive(requests, { type: "dismiss", id: 5 }).requests.map((r) => r.id)).toEqual([1]);
  });

  test("M1: switching tab or Space ends the menu; the queue of dialogs stays", () => {
    const known = tabs([{ id: "e1", url: "https://a.test/" }, { id: "e3", url: "https://c.test/" }]);
    const elsewhere: Owners = new Map([["e3", box(8, 8)]]);
    expect(stalePopups([alert(1, 1), menu(2, 1)], elsewhere, known, new Map())).toEqual([2]);
    expect(shownRequests([alert(1, 1)], elsewhere, idOf)).toEqual([]);
  });

  test("M2: one popup at a time across the page and the shell; a right click outside puts it away", () => {
    expect(isMenuOverlay({ kind: "tabMenu", tab: "a", x: 0, y: 0, moving: false })).toBe(true);
    expect(isMenuOverlay({ kind: "sidebarMenu", x: 0, y: 0 })).toBe(true);
    expect(isMenuOverlay({ kind: "sheet", draft: {} as never })).toBe(false);
    expect(isMenuOverlay(null)).toBe(false);
    let closed = 0;
    const outside = Outside({ onPress: () => closed++ }) as ReactElement<{ occlude?: boolean; onPress?: () => void; onContextMenu?: () => void }>;
    expect(outside.props.occlude).toBe(true);
    outside.props.onContextMenu?.();
    outside.props.onPress?.();
    expect(closed).toBe(2);
  });
});
