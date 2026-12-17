import { describe, expect, test } from "bun:test";
import { changeText, mergeReads, pageChange } from "../src/agents/tools.ts";

describe("an action says what it changed", () => {
  test("the lines gone and come on the same page", () => {
    const before = { doc: "d", text: '# Rye form\n[1] textbox "Name"\nNothing yet\nNo key' };
    const after = { doc: "d", text: '# Rye form\n[1] textbox "Name" value="Tostada"\nClicked\nNo key' };
    const change = pageChange(before, after);
    expect(change).toEqual({ page: "same", removed: ['[1] textbox "Name"', "Nothing yet"], added: ['[1] textbox "Name" value="Tostada"', "Clicked"], more: false });
    expect(changeText(change)).toBe('What changed on the page:\n<page-text>\n- [1] textbox "Name"\n- Nothing yet\n+ [1] textbox "Name" value="Tostada"\n+ Clicked\n</page-text>');
  });

  test("a repeated line counts as often as it shows", () => {
    expect(pageChange({ doc: "d", text: "$5\nA" }, { doc: "d", text: "$5\nA\n$5" })).toMatchObject({ removed: [], added: ["$5"] });
  });

  test("nothing changed is said", () => {
    expect(changeText(pageChange({ doc: "d", text: "a" }, { doc: "d", text: "a" }))).toBe("Nothing on the page changed.");
  });

  test("a new page is its text, bounded", () => {
    const long = "x".repeat(5000);
    const change = pageChange({ doc: "d", text: "a" }, { doc: "e", text: long });
    expect(change).toMatchObject({ page: "new", more: true });
    expect(change.text).toHaveLength(3000);
    expect(changeText(change)).toEndWith("More: read_page.");
    expect(pageChange(undefined, { doc: "e", text: "b" })).toEqual({ page: "new", text: "b", more: false });
  });

  test("many changed lines are bounded", () => {
    const many = Array.from({ length: 100 }, (_, i) => `row ${i}`).join("\n");
    const change = pageChange({ doc: "d", text: "" }, { doc: "d", text: many });
    expect(change.added).toHaveLength(40);
    expect(change.more).toBe(true);
  });
});

describe("read --all", () => {
  test("a list that grows is read once, the footer after it", () => {
    const first = "# Feed\n[1] link A\nA text\n[2] link B\nB text\nFooter";
    const second = "# Feed\n[1] link A\nA text\n[2] link B\nB text\n[3] link C\nC text\nFooter";
    expect(mergeReads([first, second])).toBe("# Feed\n[1] link A\nA text\n[2] link B\nB text\n[3] link C\nC text\nFooter");
  });

  test("a virtualized list, which drops what scrolled away, is read whole", () => {
    const top = "# Feed\n[1] link A\nA text\n[2] link B\nB text";
    const middle = "# Feed\n[2] link B\nB text\n[3] link C\nC text";
    const end = "# Feed\n[3] link C\nC text\n[4] link D\nD text";
    expect(mergeReads([top, middle, end])).toBe("# Feed\n[1] link A\nA text\n[2] link B\nB text\n[3] link C\nC text\n[4] link D\nD text");
  });
});

describe("a redrawn element keeps its number", async () => {
  class FakeElement {
    isConnected = true;
    constructor(
      readonly tagName: string,
      readonly textContent: string,
      readonly attrs: Record<string, string> = {},
    ) {}
    getAttribute(name: string): string | null {
      return this.attrs[name] ?? null;
    }
  }
  (globalThis as { Element?: unknown }).Element = FakeElement;
  const { adoptRedrawn, elementOf, noteFresh, refOf } = await import("../src/agents/page/dom.ts");
  const mark = (ref: number) => `<${ref}>`;
  const read = (elements: FakeElement[]) => {
    noteFresh();
    const text = elements.map((element) => mark(refOf(element as unknown as Node))).join(" ");
    return adoptRedrawn(text, mark);
  };

  test("one gone, one like it: the same number, and it names the new one", () => {
    const save = new FakeElement("BUTTON", "Save");
    const cancel = new FakeElement("BUTTON", "Cancel");
    expect(read([save, cancel])).toBe("<1> <2>");
    save.isConnected = false;
    const redrawn = new FakeElement("BUTTON", "Save");
    expect(read([redrawn, cancel])).toBe("<1> <2>");
    expect(elementOf(1)).toBe(redrawn as unknown as Element);
  });

  test("when there's doubt, a new number", () => {
    const rows = [new FakeElement("BUTTON", "Delete"), new FakeElement("BUTTON", "Delete")];
    const first = read(rows);
    for (const row of rows) row.isConnected = false;
    const again = [new FakeElement("BUTTON", "Delete"), new FakeElement("BUTTON", "Delete")];
    const second = read(again);
    expect(second.split(" ").some((part) => first.includes(part))).toBe(false);
    // One gone, one new, but another like them still on the page: no adoption either.
    const kept = new FakeElement("A", "More", { href: "/more" });
    const going = new FakeElement("A", "More", { href: "/more" });
    const before = read([kept, going]);
    going.isConnected = false;
    const after = read([kept, new FakeElement("A", "More", { href: "/more" })]);
    expect(after.split(" ")[1]).not.toBe(before.split(" ")[1]);
  });
});
