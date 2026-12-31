/** The developer tools as a tab beside the page they are for (macOS). */
import { expect, test } from "bun:test";
import type { EngineTab } from "../src/bridge/protocol.ts";
import { keyAction } from "../src/shell/Shell.tsx";
import { keyOf, passKeys } from "../src/shell/pass-keys.ts";
import { showAddress } from "../src/state/address.ts";
import { activeTab, currentSpace, reduce } from "../src/state/reduce.ts";
import { deleteSpace } from "../src/state/spaces.ts";
import { stubState } from "../src/state/stub.ts";
import type { BrowserState } from "../src/state/types.ts";

const TOOLS = "devtools://devtools/bundled/devtools_app.html";
const MAIL = { id: "mail", title: "Mail", url: "https://mail.example/" };
const page = (id: number, url: string, more: Partial<EngineTab> = {}): EngineTab => ({
  id, window: 1, url, title: url, favicon: "", active: false, loading: false, progress: 1, back: false, forward: false,
  crashed: "", audible: false, muted: false, target: "", ...more,
});
const report = (state: BrowserState, ...tabs: EngineTab[]) => reduce(state, { type: "engineTabs", tabs });
const [a, b] = [page(1, "https://a.example/"), page(2, "https://b.example/")];
const tools = page(3, TOOLS, { inspects: 1, active: true });
const start = () => report({ ...stubState(true), pins: [MAIL] }, { ...a, active: true }, b);

test("they open right after their page and keep its Space", () => {
  const state = report(start(), a, b, tools);
  expect(currentSpace(state).tabs.map((tab) => tab.id)).toEqual(["e1", "e3", "e2"]);
  expect(activeTab(state)).toMatchObject({ id: "e3", inspects: "e1" });
  expect(showAddress(TOOLS).host).toBe("Developer tools");
});

test("a Favorite opening at the same time never takes them", () => {
  const state = report(reduce(start(), { type: "openPin", pin: "mail" }), a, b, tools);
  expect(currentSpace(state).tabs.some((tab) => tab.favorite)).toBe(false);
  expect(state.favoriteOpening).toBe("mail");
});

test("closed, they are nothing to open again", () => {
  const state = report(start(), a, b, tools);
  expect(reduce(state, { type: "close", tab: "e3" }).cleaned).toEqual(state.cleaned);
  const gone = deleteSpace(state, state.space, 1).cleaned.map((tab) => tab.url);
  expect(gone).not.toContain(TOOLS);
});

test("⌥⌘I opens them, skips the page, and is the Mac's only", () => {
  const key = keyOf("super+alt+i");
  expect(keyAction(start(), "mac", key)).toEqual({ type: "devtools", tab: "e1" });
  expect(passKeys("mac")).toContain("super+alt+i");
  expect(passKeys("mac")).not.toContain("super+f");
  expect(keyAction(start(), "dashi", key)).toBeNull();
});
