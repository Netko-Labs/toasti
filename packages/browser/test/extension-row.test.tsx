/** The pinned extensions' row under the address: what it draws, runs, moves and opens. */
import { describe, expect, test } from "bun:test";
import { type NativeEvent, type NativeTransport, render } from "@mirinjs/metal";
import { glassLook } from "../src/glass.ts";
import type { Engine } from "../src/bridge/engine.ts";
import { ExtensionMenus } from "../src/shell/ExtensionMenus.tsx";
import { ExtensionPopupLayer } from "../src/shell/ExtensionPopup.tsx";
import { ExtensionRow } from "../src/shell/ExtensionRow.tsx";
import { newGeometry } from "../src/shell/drag.ts";
import { movedTo } from "../src/shell/order-drag.ts";
import { EXTENSION, extensionFit, extensionSlot } from "../src/shell/sidebar-fit.ts";
import type { ExtensionPopup } from "../src/state/extensions.ts";
import { pinMoved } from "../src/state/extensions-page.ts";
import { reduce } from "../src/state/reduce.ts";
import { stubState } from "../src/state/stub.ts";
import { stubExtensions } from "../src/state/stub-bookmarks.ts";
import type { Action, BrowserState } from "../src/state/types.ts";
import type { Node } from "./fixtures/shown-requests.ts";

const [COUNTER, READABLE, NOTES, KEYS] = stubExtensions().extensions.map(({ id }) => id) as [string, string, string, string];
const STEP = EXTENSION.width + EXTENSION.gap;

const withPinned = (...pinnedExtensions: string[]): BrowserState => {
  const state = stubState();
  return { ...state, extensions: stubExtensions(), prefs: { ...state.prefs, pinnedExtensions } };
};

function buttons(node: Node, out: { id: string; label: string; expanded?: boolean }[] = []): typeof out {
  const access = node.props?.access as { role?: string; label?: string; expanded?: boolean } | undefined;
  if (access?.role === "button" && access.label) out.push({ id: String(node.props?.id), label: access.label, ...(access.expanded ? { expanded: true } : {}) });
  for (const child of (node.children ?? []) as Node[]) buttons(child, out);
  return out;
}

function draw(element: (dispatch: (action: Action) => void) => React.ReactElement) {
  let frame = "";
  const listeners: ((event: NativeEvent) => void)[] = [];
  const actions: Action[] = [];
  const transport = {
    send(line: string) { if (line.startsWith('{"type"')) frame = line; },
    onEvent(handler: (event: NativeEvent) => void) { listeners.push(handler); },
    onClose() {}, simulate() {}, close() {},
  } as unknown as NativeTransport;
  const root = render(element((action) => actions.push(action)), transport);
  const settle = () => Bun.sleep(20);
  return {
    actions,
    settle,
    end: () => root.unmount(),
    frame: () => frame,
    /** The press-catcher around a popup. */
    outside: () => {
      let id = "";
      JSON.parse(frame, (_, value) => {
        if (value?.props?.access?.label === "Close the extension") id = value.props.id;
        return value;
      });
      return id;
    },
    shown: () => buttons(JSON.parse(frame) as Node),
    node: (label: string) => buttons(JSON.parse(frame) as Node).find((each) => each.label === label)?.id ?? "",
    rowId: () => {
      let id = "";
      JSON.parse(frame, (_, value) => {
        if (value?.props?.access?.label === "Extensions") id = value.props.id;
        return value;
      });
      return id;
    },
    send: async (event: Record<string, unknown>) => {
      for (const listener of listeners) listener(event as NativeEvent);
      await settle();
    },
  };
}

const row = (state: BrowserState, width = 230) => draw((dispatch) => <ExtensionRow state={state} dispatch={dispatch} width={width} geometry={newGeometry()} />);

describe("the row", () => {
  test("shows the pinned ones that are on and have a button, in their order; the open popup's is lit", async () => {
    const view = row({ ...withPinned(READABLE, KEYS, COUNTER), extensionPopup: COUNTER });
    await view.settle();
    expect(view.shown().map(({ label, expanded }) => [label, expanded ?? false])).toEqual([["Readable", false], ["Tab Counter", true]]);
    view.end();
  });

  test("keeps its place until Chrome sends its extensions, and takes none with none pinned", async () => {
    const drawn = async (state: BrowserState) => {
      const view = row(state);
      await view.settle();
      const frame = view.frame();
      view.end();
      return frame;
    };
    const { extensions: _, ...early } = withPinned(READABLE);
    const waiting = await drawn(early);
    expect(waiting).toContain(`"minHeight":${EXTENSION.height}`);
    // The host says where a view is only as that changes, so a drag needs it heard from the start.
    expect(waiting).toContain('"onLayout":true');
    expect(await drawn(withPinned())).not.toContain("Extensions");
  });

  test("a press runs one; a right click opens its button's menu there", async () => {
    const view = row(withPinned(READABLE));
    await view.settle();
    const nodeId = view.node("Readable");
    await view.send({ type: "press", nodeId, modifiers: {} });
    await view.send({ type: "contextmenu", nodeId, x: 40, y: 90 });
    expect(view.actions).toEqual([
      { type: "runExtension", id: READABLE },
      { type: "openExtensionMenu", id: READABLE, x: 40, y: 90, step: "button" },
    ]);
    view.end();
  });

  test("a drag moves one, the others making room; let go off the row, it stays where it was", async () => {
    const view = row(withPinned(COUNTER, KEYS, READABLE, NOTES));
    await view.settle();
    await view.send({ type: "resize", nodeId: view.rowId(), bounds: { x: 10, y: 80, width: 230, height: 28 } });
    const drag = async (...at: [number, number][]) => {
      const nodeId = view.node("Tab Counter");
      await view.send({ type: "pointer", nodeId, phase: "down", x: 25, y: 94 });
      for (const [x, y] of at) await view.send({ type: "pointer", nodeId, phase: "move", x, y });
    };
    const drop = async () => {
      const nodeId = view.node("Tab Counter");
      await view.send({ type: "pointer", nodeId, phase: "up", x: 0, y: 0 });
      await view.send({ type: "press", nodeId, modifiers: {} });
    };
    const third = 13 + 2 * STEP + 5;
    await drag([third, 94]);
    expect(view.shown().map(({ label }) => label)).toEqual(["Readable", "Price Notes", "Tab Counter"]);
    await drag([third, 94], [third, 300]);
    expect(view.shown()[0]?.label).toBe("Tab Counter");
    await drop();
    expect(view.actions).toEqual([]);
    await drag([13 + STEP + 5, 94]);
    await drop();
    // The one that is off keeps its place, and the drag's end is no click.
    expect(view.actions).toEqual([{ type: "setPrefs", prefs: { pinnedExtensions: [KEYS, READABLE, COUNTER, NOTES] } }]);
    view.end();
  });

  test("past what a line holds, a +N opens the rest", async () => {
    const view = row(withPinned(COUNTER, READABLE, NOTES), 2 * STEP + 6);
    await view.settle();
    expect(view.shown().map(({ label }) => label)).toEqual(["Tab Counter", "2 more extensions"]);
    await view.send({ type: "press", nodeId: view.node("2 more extensions"), modifiers: {} });
    expect(view.shown().map(({ label }) => label)).toEqual(["Tab Counter", "Hide the other extensions", "Readable", "Price Notes"]);
    view.end();
  });
});

test("its menu offers its options only when it has some, and its site access only when it asks for sites", async () => {
  const items = async (id: string) => {
    const state = reduce(withPinned(id), { type: "openExtensionMenu", id, x: 10, y: 10, step: "button" });
    const found: string[] = [];
    const overlay = state.overlay;
    if (overlay?.kind !== "extensionMenu") throw new Error("no menu");
    let frame = "";
    const transport = { send(line: string) { if (line.startsWith('{"type"')) frame = line; }, onEvent() {}, onClose() {}, simulate() {}, close() {} } as unknown as NativeTransport;
    const look = glassLook(state.glass, false, { available: false, drawing: false });
    const root = render(<ExtensionMenus overlay={overlay} state={state} dispatch={() => {}} look={look} size={{ width: 900, height: 700 }} />, transport);
    await Bun.sleep(20);
    root.unmount();
    JSON.parse(frame, (key, value) => {
      if (key === "access" && value?.role === "menuitem") found.push(value.label);
      return value;
    });
    return found;
  };
  expect(await items(READABLE)).toEqual(["Options", "Site access…", "Unpin", "Manage extensions"]);
  expect(await items(COUNTER)).toEqual(["Unpin", "Manage extensions"]);
});

test("an open popup keeps a peeking sidebar out until it closes", () => {
  let state = reduce(reduce(stubState(), { type: "toggleSidebar" }), { type: "peekSidebar", open: true });
  state = reduce(state, { type: "extensionPopup", id: READABLE });
  state = reduce(state, { type: "peekSidebar", open: false });
  expect(state.sidebar).toBe("peek");
  expect(reduce(state, { type: "extensionPopup", id: null }).sidebar).toBe("hidden");
});

describe("pressing another extension while one's popup is open", () => {
  async function swap() {
    let publish: (popup: ExtensionPopup | null) => void = () => {};
    const sent: string[] = [];
    const engine = {
      popupSocket: "/tmp/none",
      onPopup: (heard: typeof publish) => { publish = heard; return () => {}; },
      send: ({ type }: { type: string }) => sent.push(type),
    } as unknown as Engine;
    const buttons = new Map([[COUNTER, { x: 10, y: 80, width: 30, height: 28 }], [READABLE, { x: 42, y: 80, width: 30, height: 28 }]]);
    const onClosed = () => {};
    const area = { x: 250, y: 8, width: 700, height: 600 };
    const view = draw((dispatch) => (
      <ExtensionPopupLayer engine={engine} area={area} side="left" buttons={buttons} isCovered={false} dispatch={dispatch} onClosed={onClosed} />
    ));
    await view.settle();
    const open = (extension: string) => publish({ extension, tab: 1, width: 240, height: 150 });
    open(COUNTER);
    await view.settle();
    const press = async (x: number) => {
      const nodeId = view.outside();
      await view.send({ type: "pointer", nodeId, phase: "down", x, y: 90 });
      await view.send({ type: "press", nodeId, modifiers: {} });
    };
    const lit = () => view.actions.flatMap((action) => (action.type === "extensionPopup" ? [action.id] : []));
    return { view, open, close: () => publish(null), press, lit, sent };
  }

  test("opens its popup, and nothing says none is open in between", async () => {
    const { view, open, close, press, lit, sent } = await swap();
    await press(50);
    expect(view.actions).toContainEqual({ type: "runExtension", id: READABLE });
    close();
    await view.settle();
    open(READABLE);
    await view.settle();
    expect(lit()).toEqual([null, COUNTER, READABLE]);
    await press(500);
    expect(sent).toEqual(["popupClose"]);
    close();
    await view.settle();
    expect(lit().at(-1)).toBeNull();
    view.end();
  });

  test("lets go when it has no popup", async () => {
    const { view, close, press, lit } = await swap();
    await press(50);
    close();
    await view.settle();
    expect(lit().at(-1)).toBe(READABLE);
    await Bun.sleep(1050);
    expect(lit().at(-1)).toBeNull();
    view.end();
  });
});

describe("places in the row", () => {
  test("seven fit at the usual width; more keep the last place for +N", () => {
    expect(extensionFit(7, 224)).toEqual({ line: 7, shown: 7 });
    expect(extensionFit(9, 224)).toEqual({ line: 7, shown: 6 });
    expect(extensionFit(3, 10)).toEqual({ line: 2, shown: 1 });
  });

  test("a point's place, line by line, never the +N's", () => {
    const fit = extensionFit(9, 224);
    expect(extensionSlot(0, 10, 9, fit)).toBe(0);
    expect(extensionSlot(6 * STEP + 5, 10, 9, fit)).toBe(5);
    expect(extensionSlot(5, 40, 9, fit)).toBe(6);
    expect(extensionSlot(6 * STEP, 40, 9, fit)).toBe(8);
    expect(extensionSlot(5, 40, 6, fit)).toBe(0);
    expect(extensionSlot(5, 200, 9, fit)).toBeNull();
    expect(extensionSlot(-60, 10, 9, fit)).toBeNull();
  });

  test("moving one leaves the rest in order", () => {
    expect(movedTo(["a", "b", "c"], "a", 1)).toEqual(["b", "a", "c"]);
    expect(pinMoved(["a", "off", "b", "c"], "c", "a")).toEqual(["c", "a", "off", "b"]);
    expect(pinMoved(["a", "off", "b"], "a", null)).toEqual(["off", "b", "a"]);
    expect(pinMoved(["a", "b"], "b", "gone")).toEqual(["a", "b"]);
  });
});
