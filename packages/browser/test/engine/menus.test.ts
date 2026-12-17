// Context menus come from Chrome's own model (docs/bridge.md, "Context menu
// rows"): its rows for what was clicked, today's ids for the ones the shell
// words, Toasti's own added, what Toasti doesn't offer left out, and its
// commands run on the frame. Runs the real Chrome (`harness.ts`).

import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import type { Server as BunServer } from "bun";
import type { MenuItem, MenuRow } from "../../src/bridge/protocol.ts";
import { ENGINE_TESTS, type Engine, startEngine } from "./harness.ts";

type Server = BunServer<undefined>;

/** A second of silence, 8 kHz 8-bit mono WAV: something an <audio> can play. */
function wav(): Uint8Array<ArrayBuffer> {
  const samples = 8000;
  const out = new Uint8Array(44 + samples);
  const view = new DataView(out.buffer);
  const text = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF");
  view.setUint32(4, 36 + samples, true);
  text(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 8000, true);
  view.setUint32(28, 8000, true);
  view.setUint16(32, 1, true);
  view.setUint16(34, 8, true);
  text(36, "data");
  view.setUint32(40, samples, true);
  out.fill(128, 44);
  return out;
}

const PAGE = `<!doctype html><body style="margin:0;font:20px sans-serif">
<a href="/target" style="position:absolute;left:0;top:0;width:200px;height:40px;display:block">target</a>
<textarea id="field" style="position:absolute;left:0;top:60px;width:300px;height:60px"></textarea>
<p id="words" style="position:absolute;left:0;top:140px;margin:0">some words to select</p>
<audio id="sound" controls src="/sound.wav" style="position:absolute;left:0;top:200px;width:300px"></audio>
</body>`;

/** What Toasti doesn't offer, as Chrome words it. */
const LEFT_OUT = /print|cast|qr code|google|lens|reading mode|incognito|new window|split view|reading list/i;

describe.skipIf(!ENGINE_TESTS)("context menus from Chrome's model", () => {
  let server: Server;
  let engine: Engine;

  beforeAll(async () => {
    server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch(request) {
        const path = new URL(request.url).pathname;
        if (path === "/sound.wav") return new Response(wav(), { headers: { "content-type": "audio/wav" } });
        return new Response(path === "/page" ? PAGE : "target", { headers: { "content-type": "text/html" } });
      },
    });
    engine = await startEngine();
    await engine.cdp("Page.navigate", { url: `http://127.0.0.1:${server.port}/page` });
    await Bun.sleep(1500);
  }, 60_000);

  // A menu left open (a test that failed before answering) holds off the next.
  afterEach(async () => {
    const menus = engine.messages.filter((m) => m.type === "menu");
    const last = menus[menus.length - 1];
    if (last) await answer(last.id as number);
  });

  afterAll(async () => {
    await engine?.stop();
    server?.stop(true);
  });

  /** Right-clicks (x, y): the menu's id and rows. */
  async function menuAt(x: number, y: number): Promise<{ id: number; rows: MenuItem[] }> {
    const before = engine.messages.length;
    await engine.cdp("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "right", buttons: 2, clickCount: 1 });
    await engine.cdp("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "right", buttons: 0, clickCount: 1 });
    const menu = await engine.next((m) => m.type === "menu" && engine.messages.indexOf(m) >= before);
    return { id: menu.id as number, rows: menu.items as MenuItem[] };
  }

  function rowsOf(rows: MenuItem[]): MenuRow[] {
    return rows.flatMap((row) => ("separator" in row ? [] : [row, ...rowsOf(row.items ?? [])]));
  }

  /** Answers menu `id` (nothing chosen: dismissed). */
  async function answer(id: number, choice?: string): Promise<void> {
    engine.send(choice ? { type: "answer", id, choice } : { type: "answer", id });
    await Bun.sleep(200);
  }

  async function evaluate(expression: string): Promise<unknown> {
    const reply = await engine.cdp("Runtime.evaluate", { expression, returnByValue: true });
    return (reply.result as { value?: unknown } | undefined)?.value;
  }

  function expectNothingLeftOut(rows: MenuItem[]): void {
    // Toasti's own split row is its split view, not Chrome's.
    const chromes = rowsOf(rows).filter((row) => row.id !== "openLinkInSplit");
    expect(chromes.filter((row) => LEFT_OUT.test(row.label)).map((row) => row.label)).toEqual([]);
  }

  test("the page's menu: today's ids, Find added, nothing Toasti doesn't offer", async () => {
    const { id, rows } = await menuAt(600, 500);
    const ids = rowsOf(rows).map((row) => row.id);
    for (const known of ["back", "forward", "reload", "savePage", "find", "viewSource", "inspect"]) expect(ids).toContain(known);
    expect(ids.indexOf("find")).toBe(ids.indexOf("savePage") + 1);
    expect(rowsOf(rows).find((row) => row.id === "reload")?.keys).toBe("Ctrl+R");
    expectNothingLeftOut(rows);
    // No line first or last, none twice.
    expect("separator" in rows[0]!).toBe(false);
    expect("separator" in rows[rows.length - 1]!).toBe(false);
    expect(rows.some((row, i) => "separator" in row && i > 0 && "separator" in rows[i - 1]!)).toBe(false);
    await answer(id);
  }, 30_000);

  test("a link's menu: Chrome's rows with Glance and split after Open in new tab", async () => {
    const { id, rows } = await menuAt(20, 20);
    const ids = rowsOf(rows).map((row) => row.id);
    const open = ids.indexOf("openLinkInNewTab");
    expect(open).toBeGreaterThanOrEqual(0);
    expect(ids.slice(open, open + 3)).toEqual(["openLinkInNewTab", "openLinkInGlance", "openLinkInSplit"]);
    expect(ids).toContain("copyLink");
    expect(ids).toContain("saveLinkAs");
    expectNothingLeftOut(rows);
    await answer(id);
  }, 30_000);

  test("a field's menu offers Undo once something was typed, with its keys", async () => {
    await engine.cdp("Input.dispatchMouseEvent", { type: "mousePressed", x: 50, y: 80, button: "left", buttons: 1, clickCount: 1 });
    await engine.cdp("Input.dispatchMouseEvent", { type: "mouseReleased", x: 50, y: 80, button: "left", buttons: 0, clickCount: 1 });
    await engine.cdp("Input.insertText", { text: "typed" });
    await Bun.sleep(200);
    const { id, rows } = await menuAt(50, 80);
    const undo = rowsOf(rows).find((row) => row.id === "undo");
    expect(undo?.enabled).toBe(true);
    expect(undo?.keys).toBe("Ctrl+Z");
    expect(rowsOf(rows).map((row) => row.id)).toEqual(expect.arrayContaining(["cut", "copy", "paste", "selectAll"]));
    await answer(id, "undo");
    expect(await evaluate("document.getElementById('field').value")).toBe("");
  }, 30_000);

  test("a selection's menu offers searching it, which is the shell's to run", async () => {
    await evaluate("getSelection().selectAllChildren(document.getElementById('words'))");
    const { id, rows } = await menuAt(40, 150);
    const ids = rowsOf(rows).map((row) => row.id);
    expect(ids).toContain("copy");
    expect(rowsOf(rows).find((row) => row.id === "searchSelection")?.label).toBe("Search for “some words to select”");
    expectNothingLeftOut(rows);
    await answer(id, "searchSelection");
    expect(engine.messages.filter((m) => m.type === "menu").length).toBeGreaterThan(0);
  }, 30_000);

  test("an audio element's menu has Chrome's checked rows, and choosing one runs it", async () => {
    await evaluate("document.getElementById('sound').load()");
    await Bun.sleep(800);
    const { id, rows } = await menuAt(150, 215);
    const loop = rowsOf(rows).find((row) => row.check === "box" && /loop/i.test(row.label));
    expect(loop?.id).toMatch(/^chrome:\d+$/);
    expect(loop?.checked).toBe(false);
    await answer(id, loop!.id);
    expect(await evaluate("document.getElementById('sound').loop")).toBe(true);
    const again = await menuAt(150, 215);
    expect(rowsOf(again.rows).find((row) => row.id === loop!.id)?.checked).toBe(true);
    await answer(again.id);
  }, 30_000);
});
