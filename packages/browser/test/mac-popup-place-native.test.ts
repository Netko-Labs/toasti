/** What Chromium opens in a window of its own (a drop-down, a date's calendar) is by its field, wherever Toasti's window is. */
import { expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { join } from "node:path";
import { startMacEngine } from "../src/bridge/mac-engine.ts";
import type { EngineTab } from "../src/bridge/protocol.ts";
import { hasEngine, until } from "./native-library.ts";
import { connectPage } from "./native-page.ts";

const chrome = process.env.TOASTI_TEST_CHROMIUM ?? "";

const PAGE = `<!doctype html><title>ready</title>
<style>body{margin:0}select,input{position:absolute;box-sizing:border-box;width:200px;height:30px;margin:0;font:13px sans-serif}</style>
<select style="left:100px;top:100px" onchange="document.title = value"><option>one<option>two<option>three</select>
<input type="date" style="left:400px;top:100px">
<p style="position:absolute;left:0;top:560px" onclick="document.title = [event.screenX, event.screenY]">where</p>`;
const SELECT = { x: 100, y: 100, width: 200, height: 30 };
const DATE = { x: 400, y: 100, width: 200, height: 30 };

interface Frame {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** macOS scales every window towards the middle of a locked screen, so places say nothing there. */
const isLocked = hasEngine && Bun.spawnSync(["ioreg", "-n", "Root", "-d1"]).stdout.toString().includes('"CGSSessionScreenIsLocked"=Yes');

/** The window server's own list of the menus and pop-ups on screen (layers 101 and 102), by window number. */
function popups(): Map<number, Frame> {
  const script = `ObjC.import("CoreGraphics"); JSON.stringify(ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo(1, 0)))
    .filter((w) => (w.kCGWindowLayer === 101 || w.kCGWindowLayer === 102) && w.kCGWindowAlpha > 0)
    .map((w) => [w.kCGWindowNumber, { x: w.kCGWindowBounds.X, y: w.kCGWindowBounds.Y, width: w.kCGWindowBounds.Width, height: w.kCGWindowBounds.Height }]))`;
  const { stdout } = Bun.spawnSync(["osascript", "-l", "JavaScript", "-e", script]);
  return new Map(JSON.parse(stdout.toString()) as [number, Frame][]);
}

/** The window that `open` opened. */
async function opened(open: () => void): Promise<Frame> {
  const before = popups();
  open();
  return until(() => [...popups()].find(([id]) => !before.has(id))?.[1], "its window");
}

async function withPage(run: (peer: Awaited<ReturnType<typeof connectPage>>, title: () => string | undefined) => Promise<void>) {
  const dir = realpathSync(mkdtempSync("/tmp/toasti-place-"));
  const web = Bun.serve({ port: 0, fetch: () => new Response(PAGE, { headers: { "content-type": "text/html" } }) });
  const engine = startMacEngine({ chrome, profile: join(dir, "profile"), url: web.url.href, extraFlags: ["--use-mock-keychain"] });
  let tabs: EngineTab[] = [];
  engine.onTabs((next) => { tabs = next; });
  const title = () => tabs.find((tab) => tab.active)?.title;
  let peer: Awaited<ReturnType<typeof connectPage>> | undefined;
  try {
    await until(() => title() === "ready", "the page");
    peer = await connectPage(engine.pageSocket);
    await peer.presented();
    peer.focus();
    await run(peer, title);
  } finally {
    peer?.end();
    await engine.stop();
    web.stop(true);
    rmSync(dir, { recursive: true, force: true });
  }
}

/** As a mouse does: it is over the field before it presses. */
function press(peer: Awaited<ReturnType<typeof connectPage>>, { x, y, width, height }: Frame, right = 20): void {
  peer.move(x + width - right, y + height / 2);
  peer.click(x + width - right, y + height / 2);
}

test.skipIf(!hasEngine || isLocked)("a drop-down opens over its field, and moves with the window", async () => {
  for (const place of [{ x: 310, y: 220 }, { x: 600, y: 400 }]) {
    await withPage(async (peer) => {
      peer.place(place.x, place.y);
      const menu = await opened(() => press(peer, SELECT));
      const field = { x: place.x + SELECT.x, y: place.y + SELECT.y };
      // AppKit puts the chosen row over the field, its label in line with the field's.
      expect(Math.abs(menu.x - field.x)).toBeLessThan(30);
      expect(menu.width).toBeGreaterThanOrEqual(SELECT.width - 10);
      expect(menu.y).toBeLessThanOrEqual(field.y + SELECT.height);
      expect(menu.y + menu.height).toBeGreaterThan(field.y + SELECT.height);
    });
  }
}, 60000);

test.skipIf(!hasEngine || isLocked)("a date's calendar opens under its field, and a page hears where on the desktop it was clicked", async () => {
  await withPage(async (peer, title) => {
    peer.place(310, 220);
    peer.click(10, 585);
    await until(() => title() === "320,805", "the click's place");
    const calendar = await opened(() => press(peer, DATE, 8));
    expect(Math.abs(calendar.x - (310 + DATE.x))).toBeLessThan(30);
    expect(Math.abs(calendar.y - (220 + DATE.y + DATE.height))).toBeLessThan(10);
  });
}, 60000);
