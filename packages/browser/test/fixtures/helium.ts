/** A Helium that never was, in a home of the test's own. */
import { Database } from "bun:sqlite";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const DAY = 24 * 60 * 60 * 1000;
/** Chrome's clock: microseconds since 1601. */
const chromeTime = (ms: number) => (ms + 11644473600000) * 1000;

/** `count` pages visited in the last days, one long ago, and two bookmarks. */
export function madeUpHelium(home: string, count: number): void {
  const parent = process.platform === "darwin" ? "Library/Application Support" : ".config";
  const profile = join(home, parent, "net.imput.helium/Default");
  mkdirSync(profile, { recursive: true });
  const bread = { type: "folder", name: "Bread", children: [{ type: "url", name: "Rye", url: "https://rye.example/" }] };
  writeFileSync(join(profile, "Bookmarks"), JSON.stringify({
    roots: { bookmark_bar: { type: "folder", children: [bread, { type: "url", name: "Crème", url: "https://creme.example/" }] } },
  }));
  const db = new Database(join(profile, "History"));
  db.run("CREATE TABLE urls (id INTEGER PRIMARY KEY, url TEXT, title TEXT, visit_count INTEGER, typed_count INTEGER, last_visit_time INTEGER, hidden INTEGER)");
  const add = db.prepare("INSERT INTO urls (url, title, visit_count, typed_count, last_visit_time, hidden) VALUES (?, ?, 2, 0, ?, 0)");
  db.transaction(() => {
    for (let i = 0; i < count; i++) add.run(`https://pages.example/recipes/${i}`, `Página número ${i} de las recetas`, chromeTime(Date.now() - 60000 - i * 1000));
    add.run("https://old.example/", "Old", chromeTime(Date.now() - 200 * DAY));
  })();
  db.close();
}
