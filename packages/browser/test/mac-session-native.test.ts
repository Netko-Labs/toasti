import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { startMacEngine } from "../src/bridge/mac-engine.ts";
import type { EngineTab } from "../src/bridge/protocol.ts";

const chrome = process.env.TOASTI_TEST_CHROMIUM;

test.skipIf(process.platform !== "darwin" || !chrome)(
  "Mac Chromium loads the last run's tabs one at a time, and keeps them through a crash",
  async () => {
    if (!chrome) throw new Error("Set TOASTI_TEST_CHROMIUM");
    const dir = mkdtempSync("/tmp/toasti-session-");
    const profile = join(dir, "profile");
    const asked: string[] = [];
    const site = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch(request) {
        const { pathname } = new URL(request.url);
        if (pathname !== "/favicon.ico") asked.push(pathname);
        return new Response(`<!doctype html><title>Page ${pathname}</title>`, { headers: { "Content-Type": "text/html" } });
      },
    });
    const url = (path: string) => new URL(path, site.url).href;
    const engine = startMacEngine({
      chrome, profile, extraFlags: ["--use-mock-keychain"],
      tabs: [{ url: url("/a"), title: "Kept A" }, { url: url("/b"), title: "Kept B", front: true }, { url: url("/c") }],
    });
    let tabs: EngineTab[] = [];
    let lost = 0;
    engine.onTabs((snapshot) => { tabs = snapshot; });
    engine.onExit(() => { lost++; });
    async function until(label: string, check: () => boolean) {
      const end = Date.now() + 8000;
      while (!check()) {
        if (Date.now() > end) throw new Error(`${label}: ${JSON.stringify({ asked, tabs })}`);
        await Bun.sleep(25);
      }
    }
    const loaded = (path: string) => tabs.some((tab) => tab.active && !tab.loading && tab.title === `Page ${path}`);
    try {
      await until("the front tab", () => loaded("/b"));
      expect(tabs.map(({ url }) => url)).toEqual(["/a", "/b", "/c"].map(url));
      expect(tabs[0]?.title).toBe("Kept A");
      expect(asked).toEqual(["/b"]);
      const ids = tabs.map(({ id }) => id);

      engine.send({ type: "activate", tab: ids[0] as number });
      await until("a waiting tab", () => loaded("/a"));
      expect(tabs.map(({ id }) => id)).toEqual(ids);
      expect(asked).toEqual(["/b", "/a"]);

      Bun.spawnSync(["pkill", "-KILL", "-f", profile]);
      await until("the crash", () => lost === 1);
      engine.restart();
      await until("the tab shown before it", () => asked.length === 3 && loaded("/a"));
      expect(asked.at(-1)).toBe("/a");
      expect(tabs.map(({ id }) => id)).toEqual(ids);

      engine.send({ type: "close", tab: ids[0] as number });
      await until("the loaded tab gone", () => tabs.length === 2);
      engine.send({ type: "activate", tab: ids[2] as number });
      await until("the last waiting tab", () => loaded("/c"));
      expect(tabs.map(({ id }) => id)).toEqual(ids.slice(1));
    } finally {
      await engine.stop();
      site.stop(true);
      rmSync(dir, { recursive: true, force: true });
    }
  },
  40000,
);
