// A page's popups end with the page (docs/bridge.md, "Popups and dialogs"):
// a menu or a <select> is dismissed when its document goes or its renderer
// is lost, an answer after that does nothing, and a menu showing holds off
// another. Runs the real Chrome (`harness.ts`).

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Server as BunServer } from "bun";
import { type BridgeMessage, ENGINE_TESTS, type Engine, startEngine } from "./harness.ts";

type Server = BunServer<undefined>;

const PAGE = `<!doctype html><body style="margin:0">
<a href="/target" style="position:absolute;left:0;top:0;width:200px;height:40px;display:block">target</a>
<select style="position:absolute;left:0;top:100px;width:200px;height:30px"><option>one</option><option>two</option></select>
</body>`;

describe.skipIf(!ENGINE_TESTS)("a page's popups end with the page", () => {
  let server: Server;
  let engine: Engine;
  const asked: string[] = [];

  beforeAll(async () => {
    server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch(request) {
        const path = new URL(request.url).pathname;
        asked.push(path);
        const headers = { "cache-control": "no-store", "content-type": "text/html" };
        return new Response(path.startsWith("/page") ? PAGE : "other", { headers });
      },
    });
    engine = await startEngine();
  }, 60_000);

  afterAll(async () => {
    await engine?.stop();
    server?.stop(true);
  });

  const origin = () => `http://127.0.0.1:${server.port}`;

  async function open(path: string): Promise<void> {
    await engine.cdp("Page.navigate", { url: `${origin()}${path}` });
    const start = Date.now();
    while (!asked.includes(path)) {
      if (Date.now() - start > 10_000) throw new Error(`no ${path}`);
      await Bun.sleep(25);
    }
    await Bun.sleep(300);
  }

  async function press(x: number, y: number, button: "left" | "right"): Promise<void> {
    const buttons = button === "right" ? 2 : 1;
    await engine.cdp("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button, buttons, clickCount: 1 });
    await engine.cdp("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button, buttons: 0, clickCount: 1 });
  }

  /** The next `type` request after message `after`. */
  function request(type: string, after: number): Promise<BridgeMessage> {
    return engine.next((m) => m.type === type && engine.messages.indexOf(m) >= after);
  }

  function dismissed(id: unknown, after: number): Promise<BridgeMessage> {
    return engine.next((m) => m.type === "dismiss" && m.id === id && engine.messages.indexOf(m) >= after);
  }

  async function targetAsked(ms: number): Promise<boolean> {
    const start = Date.now();
    while (Date.now() - start < ms) {
      if (asked.includes("/target")) return true;
      await Bun.sleep(25);
    }
    return false;
  }

  test("a menu is dismissed when its page navigates, and its late answer runs nothing", async () => {
    await open("/page-navigates");
    const before = engine.messages.length;
    await press(20, 20, "right");
    const menu = await request("menu", before);
    await open("/other");
    await dismissed(menu.id, before);
    asked.length = 0;
    engine.send({ type: "answer", id: menu.id, choice: "openLinkInNewTab" });
    expect(await targetAsked(800)).toBe(false);
  }, 30_000);

  test("a <select> is dismissed when its page navigates", async () => {
    await open("/page-select");
    const before = engine.messages.length;
    await press(20, 115, "left");
    const list = await request("select", before);
    await open("/other-select");
    await dismissed(list.id, before);
  }, 30_000);

  test("a same-document navigation keeps the menu", async () => {
    await open("/page-same");
    const before = engine.messages.length;
    await press(20, 20, "right");
    const menu = await request("menu", before);
    await engine.cdp("Runtime.evaluate", { expression: "history.pushState({}, '', '/page-same#moved')" });
    await Bun.sleep(300);
    expect(engine.messages.some((m) => m.type === "dismiss" && m.id === menu.id)).toBe(false);
    asked.length = 0;
    engine.send({ type: "answer", id: menu.id, choice: "openLinkInNewTab" });
    expect(await targetAsked(5_000)).toBe(true);
  }, 30_000);

  test("a second right-click while a menu shows queues no menu; after it closes, one opens", async () => {
    await open("/page-newer");
    const before = engine.messages.length;
    await press(20, 20, "right");
    const first = await request("menu", before);
    // As in Chrome (WebContentsImpl::ShowContextMenu): a page that stalled
    // and sent several leaves one menu, not a queue of them.
    const between = engine.messages.length;
    await press(30, 20, "right");
    await Bun.sleep(500);
    expect(engine.messages.slice(between).some((m) => m.type === "menu")).toBe(false);
    engine.send({ type: "answer", id: first.id });
    await Bun.sleep(100);
    const after = engine.messages.length;
    await press(30, 20, "right");
    const second = await request("menu", after);
    asked.length = 0;
    engine.send({ type: "answer", id: first.id, choice: "openLinkInNewTab" });
    expect(await targetAsked(800)).toBe(false);
    engine.send({ type: "answer", id: second.id, choice: "openLinkInNewTab" });
    expect(await targetAsked(5_000)).toBe(true);
  }, 30_000);

  test("a menu is dismissed when its renderer is lost", async () => {
    await open("/page-crash");
    const before = engine.messages.length;
    await press(20, 20, "right");
    const menu = await request("menu", before);
    // The renderer goes before it can reply.
    void engine.cdp("Page.crash").catch(() => {});
    await dismissed(menu.id, before);
    asked.length = 0;
    engine.send({ type: "answer", id: menu.id, choice: "openLinkInNewTab" });
    expect(await targetAsked(800)).toBe(false);
  }, 30_000);
});
