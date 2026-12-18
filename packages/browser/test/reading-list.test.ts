import { describe, expect, test } from "bun:test";
import { engineCommands } from "../src/bridge/commands.ts";
import { parseEngineLine } from "../src/bridge/protocol.ts";
import type { MenuItem } from "../src/bridge/protocol.ts";
import { type MenuEntry, menuEntries } from "../src/state/menus.ts";
import { type ReadingEntry, readingListItems, readingOrder, readingSections, stubReadingListChange, unreadCount } from "../src/state/reading-list.ts";
import { reduce } from "../src/state/reduce.ts";
import { stubState } from "../src/state/stub.ts";

const entry = (url: string, added: number, read = false): ReadingEntry => ({ url, title: url, read, added, updated: added });

describe("the reading list", () => {
  test("Chrome's message, with pages only", () => {
    const message = parseEngineLine(
      JSON.stringify({
        type: "readingList",
        entries: [
          { url: "https://a.test/", title: "A", read: true, added: 2000, updated: 3000 },
          { url: "file:///etc/passwd", title: "no", read: false, added: 1, updated: 1 },
          { url: "https://b.test/", added: 1000 },
        ],
      }),
    );
    expect(message).toEqual({
      type: "readingList",
      entries: [
        { url: "https://a.test/", title: "A", read: true, added: 2000, updated: 3000 },
        { url: "https://b.test/", title: "", read: false, added: 1000, updated: 0 },
      ],
    });
  });

  test("Chrome's list goes into the state whole", () => {
    const state = reduce({ ...stubState(), engine: true }, { type: "engineReadingList", entries: [entry("https://a.test/", 1)] });
    expect(state.readingList).toEqual([entry("https://a.test/", 1)]);
  });

  test("adding, removing and marking read ask Chrome, web pages only", () => {
    const state = { ...stubState(), engine: true };
    expect(engineCommands(state, { type: "readLater", url: "https://a.test/", title: "A" })).toEqual([{ type: "readingListAdd", url: "https://a.test/", title: "A" }]);
    expect(engineCommands(state, { type: "removeReadLater", url: "https://a.test/" })).toEqual([{ type: "readingListRemove", url: "https://a.test/" }]);
    expect(engineCommands(state, { type: "markRead", url: "https://a.test/", read: false })).toEqual([{ type: "readingListRead", url: "https://a.test/", read: false }]);
    expect(engineCommands(state, { type: "readLater", url: "toasti:settings", title: "" })).toEqual([]);
  });

  test("the stub does what Chrome would", () => {
    const list = [entry("https://a.test/", 1)];
    const added = stubReadingListChange(list, { type: "readLater", url: "https://b.test/", title: "B" }, 5);
    expect(added.map((e) => [e.url, e.title, e.read, e.added])).toEqual([
      ["https://b.test/", "B", false, 5],
      ["https://a.test/", "https://a.test/", false, 1],
    ]);
    expect(stubReadingListChange(added, { type: "readLater", url: "https://b.test/", title: "again" }, 6)).toBe(added);
    const read = stubReadingListChange(added, { type: "markRead", url: "https://a.test/", read: true }, 7);
    expect(read.find((e) => e.url === "https://a.test/")).toMatchObject({ read: true, updated: 7 });
    expect(stubReadingListChange(read, { type: "removeReadLater", url: "https://b.test/" }, 8).map((e) => e.url)).toEqual(["https://a.test/"]);
    // On the stub's own list, through the reducer.
    const state = stubState();
    const kept = reduce(state, { type: "readLater", url: "https://c.test/", title: "C" });
    expect(kept.readingList?.[0]?.url).toBe("https://c.test/");
    expect(unreadCount(kept.readingList)).toBe(unreadCount(state.readingList) + 1);
  });

  test("unread first, newest first, and the command bar's item for the shown page", () => {
    const list = [entry("https://old.test/", 1), entry("https://read.test/", 9, true), entry("https://new.test/", 5)];
    expect(readingOrder(list).map((e) => e.url)).toEqual(["https://new.test/", "https://old.test/", "https://read.test/"]);
    expect(readingListItems(list, { url: "https://x.test/", title: "X" }).map((i) => i.label)).toEqual(["Read later"]);
    expect(readingListItems(list, { url: "https://new.test/", title: "" }).map((i) => i.label)).toEqual(["Remove from Read later"]);
    expect(readingListItems(list, { url: "toasti:history", title: "" })).toEqual([]);
    expect(readingListItems(undefined, { url: "https://x.test/", title: "X" })).toEqual([]);
  });

  test("the Library's Read later: unread, then read, searched by title or address", () => {
    const list = [
      { ...entry("https://old.test/bread", 1), title: "Old bread" },
      { ...entry("https://read.test/", 9, true), title: "Read one" },
      { ...entry("https://new.test/", 5), title: "New rye" },
    ];
    const all = readingSections(list);
    expect(all.unread.map((e) => e.url)).toEqual(["https://new.test/", "https://old.test/bread"]);
    expect(all.read.map((e) => e.url)).toEqual(["https://read.test/"]);
    expect(readingSections(list, "BREAD").unread.map((e) => e.url)).toEqual(["https://old.test/bread"]);
    expect(readingSections(list, "read.test").read.map((e) => e.url)).toEqual(["https://read.test/"]);
    expect(readingSections(undefined)).toEqual({ unread: [], read: [] });
  });

  test("a page's menu opens, and marking it read or removing it closes the menu", () => {
    const state = stubState();
    const url = state.readingList?.[0]?.url ?? "";
    const open = reduce(state, { type: "openReadingMenu", url, x: 10, y: 20 });
    expect(open.overlay).toEqual({ kind: "readingMenu", url, x: 10, y: 20 });
    const read = reduce(open, { type: "markRead", url, read: true });
    expect(read.overlay).toBeNull();
    expect(read.readingList?.find((e) => e.url === url)?.read).toBe(true);
    const gone = reduce(reduce(read, { type: "openReadingMenu", url, x: 0, y: 0 }), { type: "removeReadLater", url });
    expect(gone.overlay).toBeNull();
    expect(gone.readingList?.some((e) => e.url === url)).toBe(false);
  });

  test("the Library button's Read later opens the Library on it, again each time", () => {
    const once = reduce(stubState(), { type: "openPage", page: "library", section: "readLater" });
    expect(once.libraryAt).toEqual({ section: "readLater", n: 1 });
    expect(once.settingsAt).toBeUndefined();
    const twice = reduce(once, { type: "openPage", page: "library", section: "readLater" });
    expect(twice.libraryAt?.n).toBe(2);
    // Opened plainly afterwards (❖⇧O), it starts on All bookmarks again.
    expect(reduce(twice, { type: "openPage", page: "library" }).libraryAt).toBeUndefined();
  });

  test("a web link's menu has Read later after Save link as, or Remove when it is kept", () => {
    const item = (id: string): MenuItem => ({ id, label: id, enabled: true });
    const items = [item("openLinkInNewTab"), { separator: true } as MenuItem, item("copyLink"), item("saveLinkAs")];
    const names = (entries: MenuEntry[]): string[] => entries.map((e) => (e.kind === "chrome" ? e.id : e.kind === "readLater" ? `readLater:${e.kept}` : e.kind));
    const extras = { page: null, zoom: false, link: "https://a.test/x", spaces: false, split: true };
    expect(names(menuEntries(items, "dashi", { ...extras, readingList: [] }))).toEqual(["openLinkInNewTab", "line", "copyLink", "cleanLink", "saveLinkAs", "readLater:false"]);
    expect(names(menuEntries(items, "dashi", { ...extras, readingList: [{ url: "https://a.test/x" }] })).at(-1)).toBe("readLater:true");
    // Without Chrome's list, or for a link that isn't a web page's, none.
    expect(names(menuEntries(items, "dashi", extras))).not.toContain("readLater:false");
    expect(names(menuEntries(items, "dashi", { ...extras, link: "mailto:a@b.test", readingList: [] }))).not.toContain("readLater:false");
    // No Save link as: after Copy link's clean link.
    expect(names(menuEntries(items.slice(0, 3), "dashi", { ...extras, readingList: [] })).at(-1)).toBe("readLater:false");
  });
});
