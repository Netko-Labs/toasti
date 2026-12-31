/** Chromium's developer tools as one of Toasti's tabs, in the real engine. */
import { expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { join } from "node:path";
import { startMacEngine } from "../src/bridge/mac-engine.ts";
import type { EngineTab, MenuItem, MenuRow, ShellRequest } from "../src/bridge/protocol.ts";
import { hasEngine, until } from "./native-library.ts";
import { connectPage } from "./native-page.ts";

type Menu = Extract<ShellRequest, { type: "menu" }>;

const isRow = (item: MenuItem): item is MenuRow => "id" in item;

async function withPage(run: (page: Awaited<ReturnType<typeof open>>) => Promise<void>) {
  const dir = realpathSync(mkdtempSync("/tmp/toasti-tools-"));
  const page = await open(dir);
  try {
    await run(page);
  } finally {
    await page.end();
    rmSync(dir, { recursive: true, force: true });
  }
}

async function open(dir: string) {
  const seen: string[] = [];
  const server = Bun.serve({
    port: 0,
    fetch(request) {
      const { pathname } = new URL(request.url);
      seen.push(pathname);
      return new Response(`<!doctype html><title>${pathname}</title><body><h1>${pathname}</h1>`, { headers: { "content-type": "text/html" } });
    },
  });
  const origin = `http://localhost:${server.port}`;
  const engine = startMacEngine({
    chrome: process.env.TOASTI_TEST_CHROMIUM ?? "", profile: join(dir, "profile"), url: `${origin}/one`, extraFlags: ["--use-mock-keychain"],
  });
  const menus: Menu[] = [];
  const exits: number[] = [];
  let tabs: EngineTab[] = [];
  engine.onTabs((next) => { tabs = next; });
  engine.onExit((code) => exits.push(code));
  engine.onRequest((request) => { if (request.type === "menu") menus.push(request); });
  const shown = () => tabs.find((tab) => tab.active);
  await until(() => shown()?.title === "/one" && !shown()?.loading, "the page");
  const peer = await connectPage(engine.pageSocket);
  await peer.presented();
  const one = shown()?.id ?? 0;
  return {
    engine, peer, menus, exits, seen, origin, one, shown,
    tabs: () => tabs,
    /** The tools for `tab`, shown and joined to it: they take its address for their title then. */
    tools: (tab: number, path: string) =>
      until(() => tabs.find((each) => each.active && each.inspects === tab && each.title.endsWith(path)), `the tools for ${path}`),
    async end() {
      peer.end();
      await engine.stop();
      server.stop(true);
    },
  };
}

test.skipIf(!hasEngine)("the command opens a page's tools, shows the ones it has, and puts them away", async () => {
  await withPage(async ({ engine, origin, one, seen, shown, tabs, tools }) => {
    expect(engine.features().has("devtools")).toBe(true);
    engine.send({ type: "devtools", tab: one });
    const first = await tools(one, "/one");
    expect(first.url).toStartWith("devtools://");

    engine.send({ type: "activate", tab: one });
    await until(() => shown()?.id === one, "the page");
    engine.send({ type: "devtools", tab: one });
    expect((await tools(one, "/one")).id).toBe(first.id);
    expect(tabs()).toHaveLength(2);

    // Reload is the page's, and an address leaves the tools where they are.
    engine.send({ type: "reload", tab: first.id });
    await until(() => seen.filter((path) => path === "/one").length === 2, "the page again");
    engine.send({ type: "go", tab: first.id, url: `${origin}/two` });
    await until(() => shown()?.title === "/two", "the address in a tab of its own");
    expect(tabs().find((tab) => tab.id === first.id)?.url).toStartWith("devtools://");

    engine.send({ type: "activate", tab: first.id });
    await tools(one, "/one");
    engine.send({ type: "devtools", tab: first.id });
    await until(() => shown()?.id === one && tabs().length === 2, "their page back");
  });
}, 60000);

test.skipIf(!hasEngine)("Inspect opens them from the page's menu", async () => {
  await withPage(async ({ engine, menus, one, peer, tools }) => {
    peer.rightClick(60, 40);
    const menu = await until(() => menus[0], "the menu");
    expect(menu.items.filter(isRow).at(-1)).toMatchObject({ id: "inspect", enabled: true });
    engine.send({ type: "answer", id: menu.id, choice: "inspect" });
    await tools(one, "/one");
  });
}, 60000);

test.skipIf(!hasEngine)("picking an element on the page brings the tools forward", async () => {
  await withPage(async ({ engine, one, peer, shown, tools }) => {
    engine.send({ type: "devtools", tab: one });
    const { id } = await tools(one, "/one");
    // The picker is the first button of their toolbar; they draw a moment after they join.
    await Bun.sleep(1500);
    peer.click(15, 13);
    await Bun.sleep(300);
    engine.send({ type: "activate", tab: one });
    await until(() => shown()?.id === one, "the page");
    await Bun.sleep(300);
    // It picks what the pointer last moved over.
    for (const x of [60, 62]) {
      peer.move(x, 40);
      await Bun.sleep(200);
    }
    peer.click(62, 40);
    await until(() => shown()?.id === id, "the tools again");
  });
}, 60000);

test.skipIf(!hasEngine)("they close with their page, the last tabs too, and Chromium stays", async () => {
  await withPage(async ({ engine, origin, exits, one, shown, tabs, tools }) => {
    engine.send({ type: "go", url: `${origin}/two` });
    const two = await until(() => (shown()?.title === "/two" ? shown()?.id : undefined), "another tab");
    engine.send({ type: "devtools", tab: one });
    await tools(one, "/one");
    engine.send({ type: "close", tab: one });
    await until(() => tabs().length === 1 && shown()?.id === two, "only the other tab");

    engine.send({ type: "devtools", tab: two });
    await tools(two, "/two");
    engine.send({ type: "close", tab: two });
    await until(() => tabs().length === 1 && shown()?.url.startsWith("about:blank"), "a new tab");
    expect(exits).toEqual([]);

    // Quitting with them open is clean too: `end` stops it.
    const last = shown()?.id ?? 0;
    engine.send({ type: "go", tab: last, url: `${origin}/three` });
    await until(() => shown()?.title === "/three", "a page again");
    engine.send({ type: "devtools", tab: last });
    await tools(last, "/three");
  });
}, 60000);
