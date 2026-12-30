import { describe, expect, test } from "bun:test";
import { type Bookmark, type BookmarkTree, bookmarkItems, countItems } from "../src/state/bookmarks.ts";
import type { ImportedBookmark } from "../src/import/types.ts";
import { hasEngine, withProfile } from "./native-library.ts";

/** A folder as its titles and addresses, in order. */
type Shape = string | [string, Shape[]];
const shape = (node: Bookmark): Shape => (node.children ? [node.title, node.children.map(shape)] : `${node.title} ${node.url}`);
const folder = (tree: BookmarkTree, title: string): Bookmark | undefined =>
  [tree.bar, tree.other, tree.mobile].flatMap((root) => root.children ?? []).find((node) => node.title === title);

describe.skipIf(!hasEngine)("bookmarks in Chromium on macOS", () => {
  test("an import keeps its folders and their order, over a restart too", () => withProfile(async (open) => {
    const found: ImportedBookmark[] = [
      { title: "Zeta", url: "https://zeta.example/", path: ["Bar"] },
      { title: "パン屋", url: "https://pan.example/", path: ["Bar", "料理 🍞"] },
      { title: "Älpha", url: "https://alpha.example/", path: ["Bar", "料理 🍞", "Deep"] },
      { title: "Beta", url: "https://beta.example/", path: ["Bar"] },
      { title: "Loose", url: "https://loose.example/", path: [] },
    ];
    const title = "Imported from Helium";
    const wanted: Shape = [title, [
      ["Bar", [
        "Zeta https://zeta.example/",
        ["料理 🍞", ["パン屋 https://pan.example/", ["Deep", ["Älpha https://alpha.example/"]]]],
        "Beta https://beta.example/",
      ]],
      "Loose https://loose.example/",
    ]];
    const first = await open();
    const answer = await first.imported({ type: "bookmarkImport", title, items: bookmarkItems(found) });
    expect(answer).toMatchObject({ added: found.length });
    const made = folder(await first.tree((tree) => folder(tree, title) !== undefined), title);
    expect(made && shape(made)).toEqual(wanted);
    expect(answer).toMatchObject({ id: made?.id });
    await first.stop();

    const kept = folder(await (await open()).tree(), title);
    expect(kept && shape(kept)).toEqual(wanted);
  }), 60000);

  test("a bookmark can be added, edited, moved and removed", () => withProfile(async (open) => {
    const library = await open();
    const { bar, other } = await library.tree();
    library.send({ type: "bookmarkAdd", parent: bar.id, title: "Flour", url: "https://flour.example/" });
    library.send({ type: "bookmarkAdd", parent: other.id, title: "Bread" });
    let tree = await library.tree((now) => folder(now, "Bread") !== undefined);
    const [flour] = tree.bar.children ?? [];
    const bread = folder(tree, "Bread");
    if (!flour || !bread) throw new Error("Expected both bookmarks");
    library.send({ type: "bookmarkEdit", id: flour.id, title: "Rye", url: "https://rye.example/" });
    library.send({ type: "bookmarkMove", id: flour.id, parent: bread.id });
    tree = await library.tree((now) => (folder(now, "Bread")?.children?.length ?? 0) > 0);
    expect(shape(folder(tree, "Bread")!)).toEqual(["Bread", ["Rye https://rye.example/"]]);
    expect(tree.bar.children).toEqual([]);
    library.send({ type: "bookmarkRemove", id: bread.id });
    await library.tree((now) => folder(now, "Bread") === undefined);
    expect(library.exits).toEqual([]);
  }), 60000);

  test("a list longer than the pipe's line arrives whole, and Chromium goes on", () => withProfile(async (open) => {
    const count = 15000;
    const found = Array.from({ length: count }, (_, i): ImportedBookmark => ({
      title: `Bookmark with a title of some length, à la carte, ${i}`, url: `https://many.example/some/path/${i}`, path: [`Folder ${i % 40}`],
    }));
    const items = bookmarkItems(found);
    expect(Buffer.byteLength(JSON.stringify(items))).toBeGreaterThan(1024 * 1024);
    const first = await open();
    expect(await first.imported({ type: "bookmarkImport", title: "Many", items })).toMatchObject({ added: count });
    const isWhole = (tree: BookmarkTree) => countItems(folder(tree, "Many")?.children ?? []) === count;
    const { other } = await first.tree(isWhole);
    first.send({ type: "bookmarkAdd", parent: other.id, title: "After", url: "https://after.example/" });
    await first.tree((tree) => folder(tree, "After") !== undefined && isWhole(tree));
    expect(first.exits).toEqual([]);
    await first.stop();
    await (await open()).tree(isWhole);
  }), 90000);
});
