/**
 * Presses that behave as a desktop menu's (findings M2 and M4 in tasks/menus/findings/behaviour.md),
 * through mirin's `passRightPress` and `pressOnRelease` (`shell/presses.ts`):
 *
 * - M2: a right press outside a menu or a list answers it at once (Chrome shows no second menu
 *   while one is out) and is handed on, by the host, to what is under it once the outside has gone:
 *   one press closes the menu and opens the next one there;
 * - M4: every row that can be chosen chooses on a release over it, though the press began elsewhere
 *   (the host asks for some travel, so a plain click chooses nothing); disabled rows can't, and a
 *   submenu's row opens its submenu.
 *
 * Each prop is sent only to a host whose protocol line says it: the host's own half is mirin's
 * (`press/gpui_tests.rs`). With an `@mirinjs/metal` from before them, the tests of what is drawn are
 * skipped, and the shell still answers as before.
 */
import { describe, expect, test } from "bun:test";
import { type NativeTransport, render, View } from "@mirinjs/metal";
import type { MenuItem, ShellRequest } from "../src/bridge/protocol.ts";
import { CHOOSE_ON_RELEASE, PASS_RIGHT_PRESS } from "../src/shell/presses.ts";
import { Item } from "../src/shell/SpaceOverlays.tsx";
import type { Space } from "../src/state/types.ts";
import { type Node, shown } from "./fixtures/shown-requests.ts";

const PROTOCOL = { type: "protocol", nodeId: "root", patches: 0, pressOnRelease: true, passRightPress: true };

/** What a host that takes them is sent for a view with them, or null when this `@mirinjs/metal` sends neither. */
async function drawn(element: React.ReactElement): Promise<Node | null> {
  let frame = "";
  let feed: ((event: unknown) => void) | null = null;
  const transport = {
    send(line: string) {
      if (line.startsWith('{"type"')) frame = line;
    },
    onEvent(handler: (event: unknown) => void) {
      feed = handler;
    },
    onClose() {},
    simulate() {},
    close() {},
  } as unknown as NativeTransport;
  const root = render(element, transport);
  await Bun.sleep(30);
  (feed as ((event: unknown) => void) | null)?.(PROTOCOL);
  await Bun.sleep(30);
  root.unmount();
  return frame ? (JSON.parse(frame) as Node) : null;
}

// An `@mirinjs/metal` that knows them sends them to a host that says so.
const knows = (await drawn(<View onPress={() => {}} {...CHOOSE_ON_RELEASE} />))?.props?.pressOnRelease === true;

const ITEMS: MenuItem[] = [
  { enabled: false, id: "back", label: "Back" },
  { enabled: true, id: "reload", label: "Reload" },
  {
    enabled: true,
    id: "chrome:1",
    label: "Writing direction",
    items: [{ check: "radio", checked: true, enabled: true, id: "chrome:2", label: "Default" }],
  },
];
const menu: ShellRequest = { type: "menu", id: 9, tab: 1, x: 20, y: 30, items: ITEMS, link: "", image: "", selection: "" };
const select: ShellRequest = {
  type: "select",
  id: 4,
  tab: 1,
  x: 5,
  y: 6,
  width: 100,
  height: 24,
  selected: 0,
  multiple: false,
  items: [
    { kind: "option", label: "Apple", enabled: true, checked: false },
    { kind: "option", label: "Banana", enabled: false, checked: false },
    { kind: "option", label: "Cherry", enabled: true, checked: false },
  ],
} as ShellRequest;

describe("M2: a right press outside a menu closes it and goes on to what is under it", () => {
  test("the page's menu is answered as the outside hears the press, before it goes on", async () => {
    const page = await shown([menu]);
    const outside = page.nodes().find((node) => page.access(node).label === "Close");
    expect(outside).toBeDefined();
    await page.send({ type: "contextmenu", nodeId: String(outside?.props?.id), x: 900, y: 500 });
    // Answered as dismissed: Chrome takes the next press's menu.
    expect(page.answers).toEqual([{ id: 9 }]);
    page.unmount();
  });

  test.skipIf(!knows)("a page's menu and a list hand the right press on; their outside says so to the host", async () => {
    for (const request of [menu, select]) {
      const page = await shown([request]);
      await page.send(PROTOCOL);
      const outside = page.nodes().find((node) => page.access(node).label === "Close");
      expect(outside?.props?.passRightPress).toBe(true);
      expect(outside?.props?.occlude).toBe(true);
      page.unmount();
    }
  });
});

describe("M4: hold the button, move onto a row, let go: it chooses", () => {
  test.skipIf(!knows)("a page's menu: every row that can be chosen, a submenu's row too; a disabled one not", async () => {
    const spaces = [{ id: "s2", name: "Work", icon: "briefcase", color: "sky", tabs: [], folders: [] }] as unknown as Space[];
    const page = await shown([menu], spaces);
    await page.send(PROTOCOL);
    expect(page.row("Reload")?.props?.pressOnRelease).toBe(true);
    // Its release opens the submenu: the menu stays.
    expect(page.row("Writing direction")?.props?.pressOnRelease).toBe(true);
    expect(page.row("Back")?.props?.pressOnRelease).toBeUndefined();
    // The release is a press: the row is chosen.
    await page.send({ type: "press", nodeId: String(page.row("Reload")?.props?.id) });
    expect(page.answers).toEqual([{ id: 9, choice: "reload" }]);
    page.unmount();
  });

  test.skipIf(!knows)("a list's options, a disabled one not", async () => {
    const page = await shown([select]);
    await page.send(PROTOCOL);
    expect(page.row("Cherry")?.props?.pressOnRelease).toBe(true);
    expect(page.row("Banana")?.props?.pressOnRelease).toBeUndefined();
    await page.send({ type: "press", nodeId: String(page.row("Cherry")?.props?.id) });
    expect(page.answers).toEqual([{ id: 4, indices: [2] }]);
    page.unmount();
  });

  test.skipIf(!knows)("the shell's own menus' rows", async () => {
    const tree = await drawn(<Item label="Close tab" onPress={() => {}} />);
    const find = (node: Node | undefined): Node | undefined =>
      node?.props?.access && (node.props.access as { label?: string }).label === "Close tab" ? node : (node?.children ?? []).map(find).find(Boolean);
    expect(find(tree ?? undefined)?.props?.pressOnRelease).toBe(true);
  });
});

test("the props are mirin's names", () => {
  expect(CHOOSE_ON_RELEASE).toEqual({ pressOnRelease: true });
  expect(PASS_RIGHT_PRESS).toEqual({ passRightPress: true });
});
