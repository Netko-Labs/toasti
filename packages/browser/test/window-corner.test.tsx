/** Exercise the real Metal control commands and the corner's hit areas. */
import { expect, test } from "bun:test";
import { render, View, type NativeEvent, type NativeTransport } from "@mirinjs/metal";
import { useState } from "react";
import { WindowCorner } from "../src/shell/WindowCorner.tsx";
import type { Node } from "./fixtures/shown-requests.ts";

test("only the top right reveals the Windows controls, which stay usable over native buttons", async () => {
  let feed: (event: NativeEvent) => void = () => {};
  let update: (props: { enabled: boolean; width: number }) => void = () => {};
  const visibility: boolean[] = [];
  const origins: unknown[] = [];
  const host: NativeTransport = {
    send(line) {
      const message = JSON.parse(line);
      if ("windowControls" in message) visibility.push(message.windowControls);
      if ("windowControlsOrigin" in message) origins.push(message.windowControlsOrigin);
    },
    onEvent(handler) { feed = handler; },
    onClose() {}, simulate() {}, close() {},
  };
  function Probe() {
    const [props, set] = useState({ enabled: true, width: 1120 });
    update = set;
    return <View><WindowCorner {...props} /></View>;
  }
  const root = render(<Probe />, host);
  const nodes = () => (JSON.parse(root.lastTree() ?? "{}") as Node).children ?? [];
  const listener = (prop: string) => String(nodes().find((node) => node.props?.[prop])?.props?.id);
  const enter = () => feed({ type: "hover", nodeId: listener("onHover"), hovered: true });
  const move = (x: number, y: number) => feed({ type: "pointer", nodeId: listener("pointerHover"), phase: "hover", x, y });
  const settle = () => Bun.sleep(30);
  try {
    await settle();
    feed({ type: "protocol", nodeId: "root", patches: 0, windowControls: true, windowControlsOrigin: true });
    feed({ type: "chrome", nodeId: "root", titleBar: "unified", movable: true, controls: { x: 0, y: 0, width: 99, height: 48 } });
    await settle();
    expect(visibility).toEqual([false]);
    expect(origins.at(-1)).toEqual({ x: 1017, y: 0 });
    expect(nodes()).toHaveLength(1);
    expect(nodes()[0]?.props).toMatchObject({ right: 0, top: 0, width: 28, height: 10, onHover: true });
    expect(nodes()[0]?.props?.occlude).toBeFalsy();
    enter();
    await settle();
    expect(visibility.at(-1)).toBe(true);
    expect(nodes().find((n) => n.props?.occlude)?.props).toMatchObject({ right: 0, top: 0, width: 103, height: 48, padding: 8 });
    // A brief excursion and return to maximize cancels dismissal.
    move(600, 100);
    await settle();
    move(1069, 24);
    await Bun.sleep(400);
    expect(visibility).toEqual([false, true]);
    // Moving straight off the top edge also ends the reveal.
    move(1119, -1);
    await Bun.sleep(400);
    expect(visibility).toEqual([false, true, false]);
    enter();
    await settle();
    update({ enabled: true, width: 1280 });
    await settle();
    expect(origins.at(-1)).toEqual({ x: 1177, y: 0 });
    expect(visibility.at(-1)).toBe(false);
    enter();
    await settle();
    update({ enabled: false, width: 1280 });
    await settle();
    expect(visibility.at(-1)).toBe(false);
    expect(nodes()).toHaveLength(0);
  } finally {
    root.unmount();
  }
});
