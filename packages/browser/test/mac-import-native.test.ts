import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { startMacEngine } from "../src/bridge/mac-engine.ts";

const chrome = process.env.TOASTI_TEST_CHROMIUM;
const native = !["iosurface", "jpeg"].includes(process.env.TOASTI_MAC_TRANSPORT ?? "");

test.skipIf(process.platform !== "darwin" || !native || !chrome)(
  "an import too large for the pipe leaves Chromium running, and its own clean exit isn't the person's",
  async () => {
    if (!chrome) throw new Error("Set TOASTI_TEST_CHROMIUM");
    const dir = mkdtempSync("/tmp/toasti-import-");
    const engine = startMacEngine({ chrome, profile: join(dir, "profile"), url: "about:blank", extraFlags: ["--use-mock-keychain"] });
    const exits: number[] = [];
    let open = 0;
    engine.onExit((code) => exits.push(code));
    engine.onTabs((tabs) => { open = tabs.length; });
    const opened = async (count: number) => {
      const deadline = Date.now() + 10000;
      while (open < count && exits.length === 0 && Date.now() < deadline) await Bun.sleep(25);
    };
    try {
      await opened(1);
      const entries = Array.from({ length: 20000 }, (_, i) => ({
        url: `https://example.com/a/long/enough/page/${i}`, title: `Page ${i}`, last: 1, visits: 1, typed: 0,
      }));
      engine.send({ type: "historyImport", from: "helium", entries });
      engine.send({ type: "go", url: "about:blank", background: true });
      await opened(2);
      expect({ exits, open }).toEqual({ exits: [], open: 2 });

      // It ends cleanly, but nobody asked: the shell must offer it again, not quit with it.
      const [pid] = Bun.spawnSync(["pgrep", "-f", `Chromium .*--user-data-dir=${dir}/profile`]).stdout.toString().split("\n");
      process.kill(Number(pid), "SIGTERM");
      const deadline = Date.now() + 10000;
      while (exits.length === 0 && Date.now() < deadline) await Bun.sleep(25);
      expect(exits).toHaveLength(1);
      expect(exits[0]).not.toBe(0);
    } finally {
      await engine.stop();
      rmSync(dir, { recursive: true, force: true });
    }
  }, 30000);
