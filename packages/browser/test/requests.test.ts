import { describe, expect, test } from "bun:test";
import { type ShellRequest, parseEngineLine } from "../src/bridge/protocol.ts";
import { type NativeTransport, render } from "@mirinjs/metal";
import { createElement } from "react";
import { Requests, frontRequest, siteOf, wants } from "../src/shell/Requests.tsx";

const line = (value: unknown) => parseEngineLine(JSON.stringify(value));

describe("Chrome's requests", () => {
  test("a context menu keeps its items and lines", () => {
    expect(
      line({
        type: "menu",
        id: 1,
        tab: 3,
        x: 10,
        y: 20,
        items: [{ id: "back", label: "Back", enabled: false }, { separator: true }, { id: "reload", label: "Reload" }],
      }),
    ).toEqual({
      type: "menu",
      id: 1,
      tab: 3,
      x: 10,
      y: 20,
      items: [
        { id: "back", label: "Back", enabled: false },
        { separator: true },
        { id: "reload", label: "Reload", enabled: true },
      ],
      link: "",
      image: "",
      selection: "",
    });
  });

  test("a link's menu carries what was clicked", () => {
    const menu = line({ type: "menu", id: 2, tab: 3, x: 0, y: 0, items: [], link: "https://a.test/p", image: "https://a.test/i.png", selection: "words" });
    expect(menu?.type === "menu" ? [menu.link, menu.image, menu.selection] : null).toEqual(["https://a.test/p", "https://a.test/i.png", "words"]);
  });

  test("a select's options, groups and choice", () => {
    const select = line({
      type: "select",
      id: 2,
      tab: 3,
      x: 1,
      y: 2,
      width: 120,
      height: 24,
      selected: 1,
      items: [
        { label: "Fruit", kind: "group" },
        { label: "Apple", kind: "option" },
        { label: "Pear", kind: "bogus", enabled: false },
      ],
    });
    expect(select?.type).toBe("select");
    if (select?.type !== "select") return;
    expect(select.selected).toBe(1);
    expect(select.items.map((item) => item.kind)).toEqual(["group", "option", "option"]);
    expect(select.items[2]?.enabled).toBe(false);
  });

  test("dialogs: known kinds only", () => {
    expect(line({ type: "dialog", id: 3, tab: 1, kind: "prompt", message: "Name?", default: "Ana" })).toEqual({
      type: "dialog",
      id: 3,
      tab: 1,
      kind: "prompt",
      title: "",
      message: "Name?",
      default: "Ana",
      reload: false,
    });
    expect(line({ type: "dialog", id: 3, tab: 1, kind: "print" })).toBeNull();
  });

  test("permissions keep the critical kinds and drop the rest", () => {
    expect(line({ type: "permission", id: 4, tab: 1, origin: "https://a.test", kinds: ["camera", "midi"] })).toEqual({
      type: "permission",
      id: 4,
      tab: 1,
      origin: "https://a.test",
      kinds: ["camera"],
      quiet: false,
    });
    expect(line({ type: "permission", id: 4, tab: 1, kinds: ["midi"] })).toBeNull();
  });

  test("dismiss, logins, and requests without a tab", () => {
    expect(line({ type: "dismiss", id: 9 })).toEqual({ type: "dismiss", id: 9 });
    expect(line({ type: "auth", id: 5, tab: 1, authority: "a.test", proxy: true })).toEqual({
      type: "auth",
      id: 5,
      tab: 1,
      authority: "a.test",
      explanation: "",
      proxy: true,
    });
    expect(line({ type: "menu", id: 6, items: [] })).toBeNull();
  });
});

describe("drawing them", () => {
  const sheet: ShellRequest = { type: "auth", id: 1, tab: 1, authority: "", explanation: "", proxy: false };
  const quiet: ShellRequest = {
    type: "permission",
    id: 2,
    tab: 1,
    origin: "",
    kinds: ["notifications"],
    quiet: true,
  };
  const menu: ShellRequest = { type: "menu", id: 3, tab: 1, x: 0, y: 0, items: [], link: "", image: "", selection: "" };

  test("a menu comes first, then the oldest sheet; a quiet request is never in front", () => {
    expect(frontRequest([sheet, menu])?.id).toBe(3);
    expect(frontRequest([quiet, sheet])?.id).toBe(1);
    expect(frontRequest([quiet])).toBeNull();
  });

  // A page with the keyboard keeps it while the shell redraws (mirin #93), so a request takes it
  // as it appears: Escape then reaches the shell, not the page behind it.
  test("the request in front is a trap of its own; quiet chips aren't", async () => {
    const traps = async (requests: ShellRequest[]) => {
      let frame = "";
      const transport: NativeTransport = {
        send(line) {
          if (line.startsWith('{"type"')) frame = line;
        },
        onEvent() {}, onClose() {}, simulate() {}, close() {},
      };
      const owners = new Map([["e1", { x: 0, y: 0, width: 800, height: 600 }]]);
      const root = render(
        createElement(Requests, { requests, answer: () => {}, owners, idOf: (tab: number) => `e${tab}`, window: { width: 800, height: 600 } }),
        transport,
      );
      await Bun.sleep(30);
      root.unmount();
      const found: string[] = [];
      const walk = (node: { props?: Record<string, unknown>; children?: unknown[] }, inTrap: boolean): void => {
        const trap = inTrap || node.props?.focusTrap === true;
        const role = (node.props?.access as { role?: string } | undefined)?.role;
        if (trap && (role === "menu" || role === "dialog")) found.push(role);
        for (const child of node.children ?? []) walk(child as typeof node, trap);
      };
      if (frame) walk(JSON.parse(frame), false);
      return found;
    };
    expect(await traps([sheet, menu])).toEqual(["menu"]);
    expect(await traps([quiet, sheet])).toEqual(["dialog"]);
    expect(await traps([quiet])).toEqual([]);
  });

  test("what a site wants, in words", () => {
    expect(wants(["camera", "microphone"])).toBe("use your camera and microphone");
    expect(wants(["location"])).toBe("know your location");
    expect(wants(["camera", "location"])).toBe("use your camera and know your location");
    expect(siteOf("https://meet.example.com/abc")).toBe("meet.example.com");
    expect(siteOf("not a url")).toBe("not a url");
  });
});
