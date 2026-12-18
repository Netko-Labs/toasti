import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { startMacEngine } from "../src/bridge/mac-engine.ts";
import type { EngineTab } from "../src/bridge/protocol.ts";
import { parseFaviconUrl } from "../src/favicon-files.ts";

const chrome = process.env.TOASTI_TEST_CHROMIUM;
const native = !["iosurface", "jpeg"].includes(process.env.TOASTI_MAC_TRANSPORT ?? "");

test.skipIf(process.platform !== "darwin" || !native || !chrome)(
  "Mac Chromium supplies, updates and clears sidebar icons independently for each tab",
  async () => {
    if (!chrome) throw new Error("Set TOASTI_TEST_CHROMIUM");
    const dir = mkdtempSync("/tmp/toasti-favicons-");
    const change = Promise.withResolvers<void>();
    const site = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      async fetch(request) {
        const path = new URL(request.url).pathname;
        if (path === "/change") {
          await change.promise;
          return new Response("ok");
        }
        if (path === "/blue.svg" || path === "/red.svg") {
          const color = path === "/blue.svg" ? "blue" : "red";
          return new Response(
            `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><circle cx="16" cy="16" r="16" fill="${color}"/></svg>`,
            { headers: { "Content-Type": "image/svg+xml" } },
          );
        }
        if (path === "/favicon.ico") return new Response(null, { status: 404 });
        const icon = path === "/plain" ? "" : '<link rel="icon" href="/blue.svg">';
        const script = path === "/first" ? `<script>
          fetch("/change").then(() => document.querySelector("link").href = "/red.svg");
        </script>` : "";
        return new Response(`<!doctype html><title>${path}</title>${icon}${script}`, {
          headers: { "Content-Type": "text/html" },
        });
      },
    });
    const url = (path: string) => new URL(path, site.url).href;
    const engine = startMacEngine({ chrome, profile: join(dir, "profile"), url: url("/first"), extraFlags: ["--use-mock-keychain"] });
    let tabs: EngineTab[] = [];
    engine.onTabs((snapshot) => { tabs = snapshot; });
    async function until(label: string, check: (tab: EngineTab) => boolean) {
      const end = Date.now() + 8000;
      while (Date.now() < end) {
        const match = tabs.find(check);
        if (match) return match;
        await Bun.sleep(25);
      }
      throw new Error(`Timed out waiting for ${label}: ${tabs.map((tab) => [tab.title, tab.favicon.length])}`);
    }
    try {
      const first = await until("initial icon", (tab) => tab.title === "/first" && !!tab.favicon);
      expect(engine.features().has("faviconDeltas")).toBe(true);
      const image = parseFaviconUrl(first.favicon);
      expect(image?.extension).toBe("png");
      expect(image?.bytes.slice(0, 4)).toEqual(Buffer.from([137, 80, 78, 71]));
      change.resolve();
      const updated = await until("replacement", (tab) => !!tab.favicon && tab.favicon !== first.favicon);
      engine.send({ type: "go", url: url("/second"), background: true });
      await until("background icon", (tab) => tab.title === "/second" && tab.favicon === first.favicon);
      expect(tabs.find((tab) => tab.id === first.id)?.favicon).toBe(updated.favicon);
      engine.send({ type: "go", tab: first.id, url: url("/plain") });
      const plain = await until("page without an icon", (tab) => tab.title === "/plain" && !tab.loading);
      expect(plain.favicon).toBe("");
      expect(tabs.find((tab) => tab.title === "/second")?.favicon).toBe(first.favicon);
    } finally {
      change.resolve();
      await engine.stop();
      site.stop(true);
      rmSync(dir, { recursive: true, force: true });
    }
  },
  40000,
);
