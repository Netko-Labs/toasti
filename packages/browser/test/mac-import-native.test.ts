import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { engineCommands } from "../src/bridge/commands.ts";
import { startMacEngine } from "../src/bridge/mac-engine.ts";
import { findBrowsers } from "../src/import/find.ts";
import { keptBy } from "../src/import/kept.ts";
import { readProfile } from "../src/import/profile.ts";
import { walkBookmarks } from "../src/state/bookmarks.ts";
import { importResult } from "../src/state/import-result.ts";
import { reduce } from "../src/state/reduce.ts";
import { stubState } from "../src/state/stub.ts";
import type { Action, BrowserState } from "../src/state/types.ts";
import { hasEngine, until } from "./native-library.ts";

const chrome = process.env.TOASTI_TEST_CHROMIUM;
const native = !["iosurface", "jpeg"].includes(process.env.TOASTI_MAC_TRANSPORT ?? "");

test.skipIf(process.platform !== "darwin" || !native || !chrome)(
  "tabs still open during a long import, and Chromium's own clean exit isn't the person's",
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

/** A Helium of the test's own: `count` pages visited in the last days, one long ago, and two bookmarks. */
function madeUpHelium(home: string, count: number): void {
  const profile = join(home, "Library/Application Support/net.imput.helium/Default");
  mkdirSync(profile, { recursive: true });
  const bread = { type: "folder", name: "Bread", children: [{ type: "url", name: "Rye", url: "https://rye.example/" }] };
  writeFileSync(join(profile, "Bookmarks"), JSON.stringify({
    roots: { bookmark_bar: { type: "folder", children: [bread, { type: "url", name: "Crème", url: "https://creme.example/" }] } },
  }));
  const db = new Database(join(profile, "History"));
  db.run("CREATE TABLE urls (id INTEGER PRIMARY KEY, url TEXT, title TEXT, visit_count INTEGER, typed_count INTEGER, last_visit_time INTEGER, hidden INTEGER)");
  const add = db.prepare("INSERT INTO urls (url, title, visit_count, typed_count, last_visit_time, hidden) VALUES (?, ?, 2, 0, ?, 0)");
  // Chrome's clock: microseconds since 1601.
  const time = (ms: number) => (ms + 11644473600000) * 1000;
  db.transaction(() => {
    for (let i = 0; i < count; i++) add.run(`https://pages.example/recipes/${i}`, `Página número ${i} de las recetas`, time(Date.now() - 60000 - i * 1000));
    add.run("https://old.example/", "Old", time(Date.now() - 200 * 24 * 60 * 60 * 1000));
  })();
  db.close();
}

test.skipIf(!hasEngine)("a Helium import lands in Chromium, and the sheet says how much of it", async () => {
  if (!chrome) throw new Error("Set TOASTI_TEST_CHROMIUM");
  const dir = mkdtempSync("/tmp/toasti-helium-");
  madeUpHelium(dir, 12000);
  const engine = startMacEngine({ chrome, profile: join(dir, "profile"), url: "about:blank", extraFlags: ["--use-mock-keychain"] });
  try {
    let state: BrowserState = { ...stubState(true) };
    const dispatch = (action: Action) => {
      for (const command of engineCommands(state, action)) engine.send(command);
      state = reduce(state, action);
    };
    // As `Shell.tsx` hears them.
    engine.onLibrary((message) => {
      if (message.type === "bookmarks") dispatch({ type: "engineBookmarks", tree: message.tree });
      if (message.type === "bookmarkAdded") dispatch({ type: "importKept", request: message.request, what: "bookmarks", kept: message.added ?? 0 });
      if (message.type === "historyImported") dispatch({ type: "importKept", request: message.request, what: "history", kept: message.added });
    });
    await new Promise<void>((resolve) => engine.onHello(resolve));
    const [helium] = findBrowsers({ home: dir, platform: "darwin", env: {} });
    if (!helium?.profiles[0]) throw new Error("Expected the made-up Helium");
    const { data, left } = keptBy(engine.features(), readProfile(helium.profiles[0]));
    expect(left).toBeNull();

    dispatch({ type: "importApply", data, picks: { spaces: true, tabs: true, favorites: true }, request: 1 });
    const said = () => state.lastImport && importResult(state.lastImport);
    expect(said()?.lines).toEqual(["Bringing bookmarks and history from Helium…"]);
    await until(() => said()?.title === "Your things are here", "both answers");
    expect(said()?.lines).toEqual([
      "Brought 2 bookmarks and 12,000 pages of history from Helium.",
      "1 older page stayed behind: Toasti keeps 90 days of history.",
    ]);
    const tree = await until(() => (state.bookmarks?.other.children?.length ?? 0) > 0 && state.bookmarks, "the bookmarks");
    const rye = [...walkBookmarks(tree)].find(({ node }) => node.title === "Rye");
    expect(rye?.path.map((folder) => folder.title).slice(1)).toEqual(["Imported from Helium", "Bookmarks bar", "Bread"]);
  } finally {
    await engine.stop();
    rmSync(dir, { recursive: true, force: true });
  }
}, 60000);
