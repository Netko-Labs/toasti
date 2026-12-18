/**
 * Toasti on a TV, drawn: the shell with `tv` on stub data, read from the tree Metal is sent. The
 * page fills the window (no sidebar), each of the TV's screens shows with the ring on one thing,
 * the remote's keys walk them, and nothing round is squeezed.
 */
import { expect, test } from "bun:test";
import { type NativeTransport, render } from "@mirinjs/metal";
import { Shell } from "../src/shell/Shell.tsx";
import { MENU_HINT } from "../src/shell/tv/Menu.tsx";
import { START_HINT } from "../src/shell/tv/Start.tsx";
import { TABS_HINT } from "../src/shell/tv/Tabs.tsx";
import { TYPING_HINT } from "../src/shell/tv/Typing.tsx";
import type { TvOptions } from "../src/shell/tv/use-tv.ts";

type Node = { type: string; props?: Record<string, unknown>; children?: unknown[] };

function walk(node: unknown, each: (node: Node) => void): void {
  if (!node || typeof node !== "object") return;
  const at = node as Node;
  each(at);
  for (const child of at.children ?? []) walk(child, each);
}

/** Every word drawn, and the labels of what the ring is on. */
function read(tree: unknown): { words: string[]; ringed: string[]; squeezed: string[] } {
  const words: string[] = [];
  const ringed: string[] = [];
  const squeezed: string[] = [];
  walk(tree, ({ type, props = {}, children = [] }) => {
    if (type === "text") words.push(children.filter((child) => typeof child === "string").join(""));
    const access = props.access as { label?: string; selected?: boolean } | undefined;
    if (access?.selected === true && typeof access.label === "string") ringed.push(access.label);
    const { width, height, cornerRadius, shrink, absolute } = props as Record<string, number | boolean | undefined>;
    if (type === "view" && typeof width === "number" && width === height && typeof cornerRadius === "number" && cornerRadius * 2 >= width && absolute !== true && shrink !== false) {
      squeezed.push(`${width}×${height}`);
    }
  });
  return { words, ringed, squeezed };
}

/** The node read out as `label`. */
function labelled(tree: unknown, label: string): Node | undefined {
  let found: Node | undefined;
  walk(tree, (node) => {
    if (!found && (node.props?.access as { label?: string } | undefined)?.label === label) found = node;
  });
  return found;
}

/** Each text drawn with these words. */
function texts(tree: unknown, words: string): Node[] {
  const found: Node[] = [];
  walk(tree, (node) => {
    if (node.type === "text" && (node.children ?? []).join("") === words) found.push(node);
  });
  return found;
}

/** The shell as a TV's, and the hands a test presses its keys with. */
function tvShell(options: TvOptions = {}): {
  tree: () => Promise<unknown>;
  key: (key: string, more?: object) => Promise<void>;
  press: (label: string) => Promise<void>;
  close: () => void;
} {
  let last = "";
  let listener: ((event: unknown) => void) | null = null;
  const transport: NativeTransport = {
    send(line) {
      if (line.startsWith('{"type"')) last = line;
    },
    onEvent(next) {
      listener = next as (event: unknown) => void;
    },
    onClose() {},
    simulate() {},
    close() {},
  };
  const root = render(<Shell platform="dashi" theme="dark" tv={options} />, transport);
  const settle = (): Promise<void> => new Promise((done) => setTimeout(done, 20));
  return {
    tree: async () => {
      await settle();
      return JSON.parse(last);
    },
    key: async (key, more = {}) => {
      await settle();
      const tree = JSON.parse(last) as Node;
      listener?.({ type: "windowkey", nodeId: String(tree.props?.id), key, ctrl: false, alt: false, shift: false, meta: false, repeat: false, ...more });
    },
    press: async (label) => {
      await settle();
      listener?.({ type: "press", nodeId: String(labelled(JSON.parse(last), label)?.props?.id) });
    },
    close: () => root.unmount(),
  };
}

test("on a TV the stub's page has the whole window, and the remote's keys reach Toasti's screens", async () => {
  const left: string[] = [];
  const shell = tvShell({ onLeave: () => left.push("left") });
  // A page shows: no sidebar, none of the TV's screens over it.
  let seen = read(await shell.tree());
  expect(seen.words).not.toContain(START_HINT);
  expect(seen.words).not.toContain("Favorites");
  expect(seen.ringed).toEqual([]);
  // Back, with no page before: Start.
  await shell.key("escape");
  seen = read(await shell.tree());
  expect(seen.words).toContain(START_HINT);
  expect(seen.ringed).toEqual(["Search or type an address"]);
  expect(seen.squeezed).toEqual([]);
  // Down to the favorites, across, and back up to the search.
  await shell.key("down");
  await shell.key("right");
  seen = read(await shell.tree());
  expect(seen.ringed.length).toBe(1);
  expect(seen.ringed).not.toEqual(["Search or type an address"]);
  await shell.key("up");
  // Center on the search: Typing, on the first letter.
  await shell.key("enter");
  seen = read(await shell.tree());
  expect(seen.words).toContain(TYPING_HINT);
  expect(seen.ringed).toEqual(["a"]);
  expect(seen.squeezed).toEqual([]);
  await shell.key("enter");
  await shell.key("m", { text: "m" });
  seen = read(await shell.tree());
  expect(seen.words).toContain("am");
  // Back deletes, then closes; Back on Start leaves.
  await shell.key("escape");
  await shell.key("escape");
  await shell.key("escape");
  seen = read(await shell.tree());
  expect(seen.words).toContain(START_HINT);
  expect(left).toEqual([]);
  await shell.key("escape");
  expect(left).toEqual(["left"]);
  shell.close();
});

test("the menu over a page, and the tabs from it", async () => {
  const shell = tvShell();
  await shell.key("f10");
  let seen = read(await shell.tree());
  expect(seen.words).toContain(MENU_HINT);
  expect(seen.words).toEqual(expect.arrayContaining(["Back", "Forward", "Reload", "Start", "Tabs", "Smaller", "Larger", "Close tab"]));
  expect(seen.ringed).toEqual(["Back"]);
  expect(seen.squeezed).toEqual([]);
  for (let step = 0; step < 4; step += 1) await shell.key("right");
  seen = read(await shell.tree());
  expect(seen.ringed).toEqual(["Tabs"]);
  await shell.key("enter");
  seen = read(await shell.tree());
  expect(seen.words).toContain(TABS_HINT);
  expect(seen.ringed).toEqual(["New tab"]);
  expect(seen.squeezed).toEqual([]);
  // Back is the menu again, and Back once more the page.
  await shell.key("escape");
  expect(read(await shell.tree()).words).toContain(MENU_HINT);
  await shell.key("escape");
  seen = read(await shell.tree());
  expect(seen.words).not.toContain(MENU_HINT);
  shell.close();
});

test("Dashi is told what touch is for as the screen changes", async () => {
  const asked: string[] = [];
  const shell = tvShell({ touch: { ask: (use) => void asked.push(use), close() {} } });
  await shell.tree();
  await shell.key("f10");
  await shell.key("escape");
  await shell.tree();
  expect(asked).toEqual(["pointer", "steps", "pointer"]);
  shell.close();
});

test("what the desktop has up keeps Back: Find closes before the page goes back", async () => {
  const shell = tvShell();
  await shell.key("f", { ctrl: true });
  expect(read(await shell.tree()).words.join(" ")).not.toContain(START_HINT);
  // Back closes Find and leaves the page where it is; the next Back is the TV's (Start: no page before).
  await shell.key("escape");
  expect(read(await shell.tree()).words).not.toContain(START_HINT);
  await shell.key("escape");
  expect(read(await shell.tree()).words).toContain(START_HINT);
  shell.close();
});

test("off a TV nothing of it is drawn", async () => {
  let last = "";
  const transport: NativeTransport = { send: (line) => void (line.startsWith('{"type"') ? (last = line) : null), onEvent() {}, onClose() {}, simulate() {}, close() {} };
  const root = render(<Shell platform="dashi" theme="dark" />, transport);
  await new Promise((done) => setTimeout(done, 20));
  root.unmount();
  const seen = read(JSON.parse(last));
  // The sidebar is there, its shown tab selected; none of the TV's screens.
  expect(seen.ringed.length).toBeGreaterThan(0);
  expect(seen.words).not.toContain(START_HINT);
});

test("a press at a page's top edge opens the menu, as a press on its pill does", async () => {
  const shell = tvShell();
  // A pointer pushed up stops at the edge: the remote's click there needs no aim at the pill.
  await shell.press("Show the menu");
  expect(read(await shell.tree()).words).toContain(MENU_HINT);
  shell.close();
});

test("words are centred where they stand alone: a key's, a menu button's, a hint's", async () => {
  // A one-line text is as wide as its box (mirin), so it is centred by its own alignment or by a box of its own.
  const shell = tvShell();
  await shell.key("escape");
  let tree = await shell.tree();
  expect(texts(tree, START_HINT)[0]?.props?.align).toBe("center");
  await shell.key("enter");
  tree = await shell.tree();
  // A row's keys share its width by their spans, so every row ends where the field does.
  expect(labelled(tree, "a")?.props?.flex).toBe(1);
  expect(labelled(tree, "Space")?.props?.flex).toBe(4);
  expect(labelled(tree, "Go")?.props?.flex).toBe(2);
  for (const label of ["a", "Space", "Go"]) {
    const cap = (labelled(tree, label)?.children?.[0] as Node | undefined) ?? { type: "none" };
    expect(cap.props?.width).toBeUndefined();
    expect(cap.props?.center).toBe(true);
    const word = (cap.children ?? []).at(-1) as Node;
    expect(word.type).toBe("view");
    expect(word.props?.shrink).toBe(false);
  }
  await shell.key("escape");
  await shell.key("f10");
  tree = await shell.tree();
  for (const words of ["Back", "Close tab", MENU_HINT]) expect(texts(tree, words)[0]?.props?.align).toBe("center");
  shell.close();
});
