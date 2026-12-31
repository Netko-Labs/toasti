/** A page's context menu on the Mac: Chromium's rows over the pipe, and what the shell picks run in the engine. */
import { expect, test } from "bun:test";
import { cpSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { join } from "node:path";
import { startMacEngine } from "../src/bridge/mac-engine.ts";
import type { EngineTab, FileRequest, MenuItem, MenuRow, MenuUpdate, ShellRequest } from "../src/bridge/protocol.ts";
import { hasEngine, until } from "./native-library.ts";
import { connectPage } from "./native-page.ts";

type Menu = Extract<ShellRequest, { type: "menu" }>;

const chrome = process.env.TOASTI_TEST_CHROMIUM ?? "";
const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

/** Each kind of place, 100 pixels tall. */
const PAGE = `<!doctype html><title>ready</title>
<style>body{margin:0;font:40px/100px sans-serif}body>*{display:block;box-sizing:border-box;width:100%;height:100px;margin:0;border:0;padding:0}</style>
<a href="/linked?utm_source=crumbs">linked</a>
<img src="/pixel.png">
<textarea spellcheck=true oninput="document.title = value">mispeled</textarea>
<iframe src="/framed"></iframe>
<p oncontextmenu="event.preventDefault(); document.title = 'its own menu'">own</p>
<p>words</p>`;
const AT = { link: 50, image: 150, field: 220, frame: 350, own: 450, words: 550, x: 60, blank: 700 };

function site() {
  const seen: string[] = [];
  const reports: unknown[] = [];
  const html = (body: string) => new Response(body, { headers: { "content-type": "text/html" } });
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      const { pathname } = new URL(request.url);
      if (request.method === "POST") {
        reports.push(await request.json());
        return new Response();
      }
      seen.push(pathname);
      if (pathname === "/pixel.png") return new Response(PIXEL, { headers: { "content-type": "image/png" } });
      if (pathname === "/framed") return html(`<style>body{margin:0;font:40px/100px sans-serif}</style><a href="/inside">inside</a>`);
      return html(pathname === "/" ? PAGE : `<!doctype html><title>${pathname}</title>`);
    },
  });
  return { seen, reports, origin: `http://localhost:${server.port}`, stop: () => server.stop(true) };
}

const isRow = (item: MenuItem): item is MenuRow => "id" in item;
const ids = (menu: Menu) => menu.items.filter(isRow).map((row) => row.id);
const rowNamed = (menu: Menu, id: string) => menu.items.filter(isRow).find((row) => row.id === id);

async function withPage(run: (page: Awaited<ReturnType<typeof open>>) => Promise<void>) {
  const dir = realpathSync(mkdtempSync("/tmp/toasti-menu-"));
  const web = site();
  const page = await open(dir, web);
  try {
    await run(page);
  } finally {
    await page.end();
    web.stop();
    rmSync(dir, { recursive: true, force: true });
  }
}

async function open(dir: string, web: ReturnType<typeof site>) {
  const engine = startMacEngine({ chrome, profile: join(dir, "profile"), url: `${web.origin}/`, extraFlags: ["--use-mock-keychain"] });
  const menus: Menu[] = [];
  const files: FileRequest[] = [];
  const updates: MenuUpdate[] = [];
  const dismissed: number[] = [];
  let tabs: EngineTab[] = [];
  engine.onTabs((next) => { tabs = next; });
  engine.onMenuUpdate((update) => updates.push(update));
  engine.onRequest((request) => {
    if (request.type === "menu") menus.push(request);
    if (request.type === "file") files.push(request);
    if (request.type === "dismiss") dismissed.push(request.id);
  });
  const shown = () => tabs.find((tab) => tab.active);
  await until(() => shown()?.title === "ready" && !shown()?.loading, "the page");
  const peer = await connectPage(engine.pageSocket);
  await peer.presented();
  const menuAt = async (y: number, x = AT.x): Promise<Menu> => {
    menus.length = 0;
    peer.rightClick(x, y);
    return until(() => menus[0], `the menu at ${y}`);
  };
  const pick = (menu: Menu, choice?: string) => engine.send({ type: "answer", id: menu.id, ...(choice ? { choice } : {}) });
  /** The menu once it has the row `label`: a spelling or an extension's worker takes a moment. */
  const menuWith = async (y: number, label: string): Promise<{ menu: Menu; row: MenuRow }> => {
    for (let tries = 0; tries < 40; tries++) {
      const menu = await menuAt(y);
      const find = () => [...(updates.findLast(({ id }) => id === menu.id)?.items ?? menu.items)].filter(isRow).find((row) => row.label === label);
      await Bun.sleep(100);
      const row = find();
      if (row) return { menu, row };
      pick(menu);
    }
    throw new Error(`No row ${label}`);
  };
  return {
    dir, web, engine, peer, menus, files, dismissed, shown, menuAt, menuWith, pick,
    tabs: () => tabs,
    async end() {
      peer.end();
      await engine.stop();
    },
  };
}

test.skipIf(!hasEngine)("each place offers its own rows, none that the Mac can't run", async () => {
  await withPage(async ({ web, menuAt, pick, shown }) => {
    // First: beside a selection macOS keeps it, and the menu is the selection's.
    const blank = await menuAt(AT.words, 700);
    expect(ids(blank)).toEqual(["back", "forward", "reload", "savePage", "viewSource", "inspect"]);
    expect(blank.items.filter(isRow).map((row) => row.enabled)).toEqual([false, false, true, true, true, true]);
    pick(blank);

    const link = await menuAt(AT.link);
    expect(link).toMatchObject({ tab: shown()?.id, x: AT.x, y: AT.link, link: `${web.origin}/linked?utm_source=crumbs`, image: "" });
    expect(ids(link)).toEqual(expect.arrayContaining(["openLinkInNewTab", "saveLinkAs", "copyLink"]));
    pick(link);

    const image = await menuAt(AT.image);
    expect(image).toMatchObject({ link: "", image: `${web.origin}/pixel.png` });
    expect(ids(image)).toEqual(expect.arrayContaining(["openImageInNewTab", "saveImage", "copyImage", "copyImageAddress"]));
    pick(image);

    const field = await menuAt(AT.field);
    expect(ids(field)).toEqual(expect.arrayContaining(["undo", "redo", "cut", "copy", "paste"]));
    expect(rowNamed(field, "redo")?.keys).toBe("Ctrl+Shift+Z");
    pick(field);

    const frame = await menuAt(AT.frame);
    expect(frame).toMatchObject({ x: AT.x, y: AT.frame, link: `${web.origin}/inside` });
    pick(frame);

    // macOS takes the word under the pointer.
    const words = await menuAt(AT.words);
    expect(words.selection).toBe("words");
    expect(ids(words)).toEqual(expect.arrayContaining(["copy", "searchSelection"]));
    pick(words);

    for (const menu of [link, image, field, frame, words, blank]) {
      for (const id of ["find", "openLinkInGlance", "openLinkInSplit"]) expect(ids(menu)).not.toContain(id);
    }
  });
}, 60000);

test.skipIf(!hasEngine)("the row picked runs on the place clicked", async () => {
  await withPage(async ({ dir, web, engine, files, menuAt, pick, shown, tabs }) => {
    const start = shown()?.id ?? 0;
    pick(await menuAt(AT.link), "openLinkInNewTab");
    const opened = await until(() => tabs().find((tab) => tab.title === "/linked"), "the link's tab");
    expect(opened.active).toBe(false);

    pick(await menuAt(AT.image), "saveImage");
    const save = await until(() => files[0], "where to save");
    expect(save).toMatchObject({ kind: "save", tab: start });
    const saved = join(dir, "saved.png");
    engine.send({ type: "answer", id: save.id, paths: [saved] });
    await until(() => { try { return readFileSync(saved).equals(PIXEL); } catch { return false; } }, "the image");

    const before = web.seen.filter((path) => path === "/").length;
    pick(await menuAt(AT.words, 700), "reload");
    await until(() => web.seen.filter((path) => path === "/").length === before + 1 && shown()?.loading === false, "the page again");

    pick(await menuAt(AT.words, 700), "savePage");
    const whole = await until(() => files[1], "where to save the page");
    expect(whole.path).toEndWith("ready.mhtml");
    engine.send({ type: "answer", id: whole.id });

    pick(await menuAt(AT.words, 700), "viewSource");
    await until(() => shown()?.url === `view-source:${web.origin}/`, "its source");
    expect(tabs()).toHaveLength(3);
  });
}, 60000);

test.skipIf(!hasEngine)("a misspelled word is put right, and the page's own menu stays the page's", async () => {
  await withPage(async ({ menus, peer, menuWith, pick, shown }) => {
    // A field is checked once it has the keyboard.
    peer.click(600, AT.field);
    const { menu: field, row: fix } = await menuWith(AT.field, "misspelled");
    expect(field.selection).toBe("mispeled");
    pick(field, fix.id);
    await until(() => shown()?.title === "misspelled", "the word put right");

    menus.length = 0;
    peer.rightClick(AT.x, AT.own);
    await until(() => shown()?.title === "its own menu", "the page's own menu");
    await Bun.sleep(200);
    expect(menus).toEqual([]);
  });
}, 60000);

test.skipIf(!hasEngine)("a menu closes with its page, and its answer then runs nothing", async () => {
  await withPage(async ({ web, engine, dismissed, menuAt, pick, shown, tabs }) => {
    const menu = await menuAt(AT.link);
    engine.send({ type: "go", url: `${web.origin}/next`, tab: shown()?.id });
    await until(() => dismissed.includes(menu.id), "the menu's end");
    pick(menu, "openLinkInNewTab");
    await until(() => shown()?.title === "/next", "the next page");
    await Bun.sleep(200);
    expect(tabs()).toHaveLength(1);
  });
}, 60000);

test.skipIf(!hasEngine)("an extension's rows show, and it hears its click", async () => {
  await withPage(async ({ dir, web, engine, menuWith, pick }) => {
    cpSync(join(import.meta.dir, "fixtures/extension"), join(dir, "crumbs"), { recursive: true });
    let error: string | undefined;
    engine.onLibrary((message) => { if (message.type === "extensionLoaded") error = message.error; });
    engine.send({ type: "extensionDeveloperMode", on: true });
    engine.send({ type: "extensionLoadUnpacked", path: join(dir, "crumbs") });
    expect(await until(() => (error === undefined ? undefined : { error }), "the extension")).toEqual({ error: "" });
    const { menu, row } = await menuWith(AT.link, "Keep this crumb");
    pick(menu, row.id);
    expect(await until(() => web.reports[0], "its click")).toEqual({ item: "keep", link: `${web.origin}/linked?utm_source=crumbs`, tab: "/" });
  });
}, 60000);
