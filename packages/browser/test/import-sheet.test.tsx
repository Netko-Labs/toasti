/** The import sheet from its Import button to what it says came in, drawn without a window. */
import { expect, test } from "bun:test";
import { type NativeTransport, render } from "@mirinjs/metal";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { useReducer } from "react";
import { ImportLayer } from "../src/shell/ImportSheet.tsx";
import { reduce } from "../src/state/reduce.ts";
import { stubState } from "../src/state/stub.ts";
import type { Action } from "../src/state/types.ts";
import { madeUpHelium } from "./fixtures/helium.ts";
import type { Node } from "./fixtures/shown-requests.ts";

/** The sheet over a home that only has a made-up Helium. */
async function sheet(features: string[]) {
  let frame = "";
  let feed: ((event: unknown) => void) | undefined;
  const transport = {
    send(line: string) { if (line.startsWith('{"type"')) frame = line; },
    onEvent(handler: (event: unknown) => void) { feed = handler; },
    onClose() {}, simulate() {}, close() {},
  } as unknown as NativeTransport;
  const actions: Action[] = [];
  let act: (action: Action) => void = () => {};
  function App() {
    const [state, apply] = useReducer(reduce, reduce({ ...stubState(true), welcome: false }, { type: "openImport" }));
    act = (action) => {
      actions.push(action);
      apply(action);
    };
    return <ImportLayer state={state} dispatch={act} features={new Set(features)} />;
  }
  const root = render(<App />, transport);
  const settle = () => Bun.sleep(120);
  await settle();
  const find = (node: Node, label: string): Node | undefined =>
    (node.props?.access as { label?: string } | undefined)?.label === label ? node : node.children?.map((child) => find(child, label)).find(Boolean);
  return {
    says: () => frame,
    actions,
    dispatch: async (action: Action) => { act(action); await settle(); },
    press: async (label: string) => {
      const id = find(JSON.parse(frame), label)?.props?.id;
      if (id === undefined) throw new Error(`No ${label} in the sheet`);
      feed?.({ type: "press", nodeId: String(id) });
      await settle();
    },
    close: () => root.unmount(),
  };
}

async function withHelium(run: () => Promise<void>): Promise<void> {
  const home = mkdtempSync(join(tmpdir(), "toasti-sheet-"));
  const was = process.env.HOME;
  process.env.HOME = home;
  try {
    madeUpHelium(home, 1200);
    await run();
  } finally {
    process.env.HOME = was;
    rmSync(home, { recursive: true, force: true });
  }
}

test("a Helium import waits for Chromium's count, then says it", () => withHelium(async () => {
  const page = await sheet(["bookmarks", "historyImport", "importResults"]);
  await page.press("Import from Helium");
  const [apply] = page.actions;
  if (apply?.type !== "importApply" || apply.request === undefined) throw new Error("Expected an import that asks for its result");
  expect(page.says()).toContain("Bringing bookmarks and history from Helium…");
  await page.dispatch({ type: "importKept", request: apply.request, what: "bookmarks", kept: 2 });
  await page.dispatch({ type: "importKept", request: apply.request, what: "history", kept: 1200 });
  expect(page.says()).toContain("Your things are here");
  expect(page.says()).toContain("Brought 2 bookmarks and 1,200 pages of history from Helium.");
  expect(page.says()).toContain("1 older page stayed behind: Toasti keeps 90 days of history.");
  page.close();
}));

test("a Chrome that doesn't answer isn't asked to, and nothing waits", () => withHelium(async () => {
  const page = await sheet(["bookmarks", "historyImport"]);
  await page.press("Import from Helium");
  expect(page.actions).toMatchObject([{ type: "importApply" }]);
  expect(page.actions[0]).not.toHaveProperty("request");
  expect(page.says()).toContain("Brought 2 bookmarks and 1,200 pages of history from Helium.");
  page.close();
}));
