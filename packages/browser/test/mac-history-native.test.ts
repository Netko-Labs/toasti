import { describe, expect, test } from "bun:test";
import { hasEngine, madeUpPages, until, withProfile } from "./native-library.ts";

const PIPE_LINE = 1024 * 1024;

describe.skipIf(!hasEngine)("history in Chromium on macOS", () => {
  test("an import far longer than the pipe's line arrives whole, and a restart keeps it", () => withProfile(async (open) => {
    // Three bytes a character: sized in characters it would seem to fit.
    const pages = madeUpPages(12000, (i) => ({ url: `https://history.example/${i}`, title: `${"履歴".repeat(30)} ${i}` }));
    expect(Buffer.byteLength(JSON.stringify(pages))).toBeGreaterThan(3 * PIPE_LINE);
    const first = await open();
    expect(await first.imported({ type: "historyImport", from: "helium", entries: pages })).toMatchObject({ added: pages.length });
    expect(first.exits).toEqual([]);
    await first.stop();

    const second = await open();
    const kept = await second.everyPage();
    expect(kept.length).toBe(pages.length);
    expect(kept.map(({ url, title }) => ({ url, title }))).toEqual(pages.map(({ url, title }) => ({ url, title })));
  }), 90000);

  test("quitting right after an import still keeps all of it", () => withProfile(async (open) => {
    const pages = madeUpPages(12000, (i) => ({ url: `https://quit.example/${i}`, title: `${"long title ".repeat(10)}${i}` }));
    const first = await open();
    first.send({ type: "historyImport", from: "chrome", entries: pages, request: 1 });
    await first.stop();
    expect((await (await open()).everyPage()).length).toBe(pages.length);
  }), 90000);

  test("pages Chromium won't keep are counted out", () => withProfile(async (open) => {
    const library = await open();
    const fresh = madeUpPages(3, (i) => ({ url: `https://fresh.example/${i}`, title: "Fresh" }));
    const old = madeUpPages(2, (i) => ({ url: `https://old.example/${i}`, title: "Old" }), 120);
    expect(await library.imported({ type: "historyImport", from: "brave", entries: [...fresh, ...old] })).toMatchObject({ added: 3 });
    expect((await library.everyPage()).map((page) => page.url)).toEqual(fresh.map((page) => page.url));
  }), 60000);

  test("a title that is half an emoji doesn't take Chromium down", () => withProfile(async (open) => {
    const library = await open();
    const entries = madeUpPages(1, () => ({ url: "https://emoji.example/", title: "cut 🍞".slice(0, -1) }));
    expect(await library.imported({ type: "historyImport", from: "edge", entries })).toMatchObject({ added: 1 });
    expect(library.exits).toEqual([]);
  }), 60000);

  test("an answer longer than the pipe's line arrives whole", () => withProfile(async (open) => {
    const library = await open();
    const pages = madeUpPages(500, (i) => ({ url: `https://wide.example/${i}?${"q".repeat(1900)}`, title: "é".repeat(400) + i }));
    expect(await library.imported({ type: "historyImport", from: "vivaldi", entries: pages })).toMatchObject({ added: pages.length });
    const { entries } = await library.history();
    expect(Buffer.byteLength(JSON.stringify(entries))).toBeGreaterThan(PIPE_LINE);
    expect(entries.map((entry) => entry.url)).toEqual(pages.map((page) => page.url));
  }), 60000);

  test("a visit is recorded, found, and forgotten", () => withProfile(async (open) => {
    const site = Bun.serve({
      hostname: "127.0.0.1", port: 0,
      fetch: (request) => new Response(`<title>Crème ${new URL(request.url).pathname}</title>`, { headers: { "Content-Type": "text/html; charset=utf-8" } }),
    });
    try {
      const url = (path: string) => new URL(path, site.url).href;
      const library = await open(url("/one"));
      await until(() => library.title() === "Crème /one", "the first page");
      library.send({ type: "go", url: url("/two") });
      await until(() => library.title() === "Crème /two", "the second page");
      const urls = async (text: string) => (await library.history(text)).entries.map((entry) => entry.url);
      const deadline = Date.now() + 5000;
      while ((await urls("Crème")).length < 2 && Date.now() < deadline) await Bun.sleep(50);
      expect((await library.history("Crème")).entries.map(({ url: at, title }) => [at, title])).toEqual([
        [url("/two"), "Crème /two"],
        [url("/one"), "Crème /one"],
      ]);

      library.send({ type: "historyDelete", urls: [url("/one")] });
      expect(await urls("")).toEqual([url("/two")]);
      library.send({ type: "historyClear", from: 0, to: 0 });
      expect(await urls("")).toEqual([]);
      expect(library.exits).toEqual([]);
    } finally {
      site.stop(true);
    }
  }), 60000);
});
