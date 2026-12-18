/**
 * What a page's menu sends when it makes a request (contents finding H1): the referrer Chrome's own
 * menu sends, from the clicked frame and as its referrer policy allows, never the top page's whole
 * address. Two origins (two ports of 127.0.0.1), every command that makes a request, and Save link
 * as cancelled in the chooser too (its request is made before the chooser asks). A real Chrome:
 * `TOASTI_ENGINE_TESTS=1 bun test test/engine` (harness.ts).
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Server as BunServer } from "bun";

type Server = BunServer<undefined>;
import { ENGINE_TESTS, type Engine, startEngine } from "./harness.ts";

interface Seen {
  path: string;
  case: string;
  via: string;
  referer: string | null;
}

describe.skipIf(!ENGINE_TESTS)("the page's menu sends Chrome's referrer", () => {
  let engine: Engine;
  let a: Server;
  let b: Server;
  const seen: Seen[] = [];
  const origin = (server: Server) => `http://127.0.0.1:${server.port}`;

  function page(via: string, policy: string): string {
    const other = origin(b);
    const meta = policy ? `<meta name="referrer" content="${policy}">` : "";
    return `<!doctype html><html><head>${meta}<style>
      body { margin: 0 } a, img, iframe { position: absolute; left: 0; display: block; width: 200px; height: 40px; border: 0 }
    </style></head><body>
      <a style="top: 0" href="${other}/target?case=plain&via=${via}">plain</a>
      <a style="top: 60px" rel="noreferrer" href="${other}/target?case=noreferrer&via=${via}">noreferrer</a>
      <a style="top: 120px" href="/target?case=same&via=${via}">same</a>
      <img style="top: 180px" src="${other}/image.png?case=image&via=${via}">
      <iframe style="top: 240px; width: 300px; height: 100px" src="${other}/frame?via=${via}"></iframe>
    </body></html>`;
  }

  // A 1×1 PNG.
  const PNG = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));

  function serve(): Server {
    return Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch(request) {
        const url = new URL(request.url);
        const via = url.searchParams.get("via") ?? "";
        seen.push({ path: url.pathname, case: url.searchParams.get("case") ?? "", via, referer: request.headers.get("referer") });
        const fresh = { "cache-control": "no-store" };
        if (url.pathname === "/page") return new Response(page(via, url.searchParams.get("policy") ?? ""), { headers: { ...fresh, "content-type": "text/html" } });
        if (url.pathname === "/frame")
          return new Response(
            `<!doctype html><body style="margin: 0"><a style="display: block; width: 200px; height: 40px" href="${origin(a)}/target?case=frame&via=${via}">frame</a></body>`,
            { headers: { ...fresh, "content-type": "text/html" } },
          );
        if (url.pathname === "/image.png") return new Response(PNG, { headers: { ...fresh, "content-type": "image/png" } });
        return new Response("target", { headers: { ...fresh, "content-type": "text/plain" } });
      },
    });
  }

  beforeAll(async () => {
    a = serve();
    b = serve();
    engine = await startEngine();
  }, 60_000);

  afterAll(async () => {
    await engine?.stop();
    a?.stop(true);
    b?.stop(true);
  });

  async function waitUntil(what: string, ready: () => boolean, ms = 10_000): Promise<void> {
    const start = Date.now();
    while (!ready()) {
      if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}`);
      await Bun.sleep(25);
    }
  }

  async function open(via: string, policy = ""): Promise<string> {
    const url = `${origin(a)}/page?utm_source=test&p=2&via=${via}${policy ? `&policy=${policy}` : ""}`;
    await engine.cdp("Page.navigate", { url });
    await waitUntil("the page", () => seen.some((s) => s.path === "/frame" && s.via === via) && seen.some((s) => s.case === "image" && s.via === via));
    // The frame's link laid out.
    await Bun.sleep(300);
    return url;
  }

  /** Right-clicks (x, y) and picks `choice` in the menu Chrome asks the shell to show. */
  async function choose(x: number, y: number, choice: string): Promise<void> {
    const before = engine.messages.length;
    await engine.cdp("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "right", buttons: 2, clickCount: 1 });
    await engine.cdp("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "right", buttons: 0, clickCount: 1 });
    const menu = await engine.next((m) => m.type === "menu" && engine.messages.indexOf(m) >= before);
    const ids = (menu.items as { id?: string }[]).map((item) => item.id);
    expect(ids).toContain(choice);
    engine.send({ type: "answer", id: menu.id, choice });
  }

  /** Every request for `name` from `via` (at least one), each with `referer`. */
  async function expectReferer(name: string, via: string, referer: string | null): Promise<void> {
    await waitUntil(`the request for ${name} (${via})`, () => seen.some((s) => s.case === name && s.via === via));
    // Late ones (a download's retry) too.
    await Bun.sleep(200);
    const requests = seen.filter((s) => s.case === name && s.via === via);
    expect(requests.map((s) => s.referer)).toEqual(requests.map(() => referer));
  }

  /** Cancels the chooser Save link as opens: its request has gone already. */
  async function cancelChooser(after: number): Promise<void> {
    const chooser = await engine.next((m) => m.type === "file" && engine.messages.indexOf(m) >= after);
    engine.send({ type: "answer", id: chooser.id });
  }

  const LINKS = [
    ["plain", 20, 20],
    ["noreferrer", 20, 80],
    ["same", 20, 140],
    ["frame", 20, 260],
  ] as const;

  function expected(name: string, page: string): string | null {
    if (name === "noreferrer") return null;
    if (name === "same") return page;
    // Cross-origin, Chrome's default policy (strict-origin-when-cross-origin): the frame's origin.
    if (name === "frame") return `${origin(b)}/`;
    return `${origin(a)}/`;
  }

  for (const [command, via] of [
    ["openLinkInNewTab", "newtab"],
    ["openLinkInGlance", "glance"],
    ["openLinkInSplit", "split"],
  ] as const) {
    test(`${command} sends the frame's referrer, as its policy allows`, async () => {
      for (const [name, x, y] of LINKS) {
        const page = await open(`${via}-${name}`);
        await choose(x, y, command);
        await expectReferer(name, `${via}-${name}`, expected(name, page));
      }
    }, 60_000);
  }

  test("Save link as sends the frame's referrer before the chooser, cancelled too", async () => {
    for (const [name, x, y] of LINKS) {
      const via = `save-${name}`;
      const page = await open(via);
      const before = engine.messages.length;
      await choose(x, y, "saveLinkAs");
      await expectReferer(name, via, expected(name, page));
      await cancelChooser(before);
    }
  }, 60_000);

  test("an image opened or saved sends the frame's referrer", async () => {
    for (const command of ["openImageInNewTab", "saveImage"]) {
      const via = `image-${command}`;
      await open(via);
      await choose(20, 200, command);
      await waitUntil(`the image again (${command})`, () => seen.filter((s) => s.case === "image" && s.via === via).length >= 2);
      await expectReferer("image", via, `${origin(a)}/`);
    }
  }, 60_000);

  test("a page whose policy is no-referrer sends none from any command", async () => {
    for (const command of ["openLinkInNewTab", "openLinkInGlance", "openLinkInSplit", "saveLinkAs"]) {
      const via = `policy-${command}`;
      await open(via, "no-referrer");
      const before = engine.messages.length;
      await choose(20, 140, command);
      await expectReferer("same", via, null);
      if (command === "saveLinkAs") await cancelChooser(before);
    }
  }, 60_000);
});
