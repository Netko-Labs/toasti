import { expect, spyOn, test } from "bun:test";
import { homedir } from "node:os";
import type { Engine } from "../src/bridge/engine.ts";
import { type FilePanels, withFilePanels } from "../src/bridge/mac-files.ts";
import type { Dismiss, EngineCommand, FileRequest, ShellRequest } from "../src/bridge/protocol.ts";

function fixture(panels: Partial<FilePanels>) {
  const sent: EngineCommand[] = [];
  const heard: (ShellRequest | Dismiss)[] = [];
  let request: (message: ShellRequest | Dismiss) => void = () => {};
  let exit: (code: number) => void = () => {};
  const engine = withFilePanels({
    send: (command: EngineCommand) => { sent.push(command); },
    onRequest: (listener: typeof request) => { request = listener; return () => {}; },
    onExit: (listener: typeof exit) => { exit = listener; return () => {}; },
  } as unknown as Engine, {
    openDialog: async () => null, saveDialog: async () => null, confirm: async () => false, ...panels,
  });
  engine.onRequest((message) => { heard.push(message); });
  const ask = (kind: FileRequest["kind"], id = 1, path = "") =>
    request({ type: "file", id, tab: 1, kind, title: "", path, accept: [], allFiles: true });
  return { sent, heard, ask, request: (message: ShellRequest | Dismiss) => request(message), exit: () => exit(1) };
}

test("files come from the system's panel, and a cancel answers with none", async () => {
  const asked: unknown[] = [];
  const answers = [["/a.png"], ["/a.png", "/b.png"], null];
  const { sent, heard, ask } = fixture({ openDialog: async (options) => { asked.push(options); return answers.shift() ?? null; } });
  for (const [id, kind] of (["open", "openMulti", "open"] as const).entries()) {
    ask(kind, id + 1);
    await Bun.sleep(0);
  }
  expect(asked).toEqual([{ multiple: false }, { multiple: true }, { multiple: false }]);
  expect(sent).toEqual([
    { type: "answer", id: 1, paths: ["/a.png"] },
    { type: "answer", id: 2, paths: ["/a.png", "/b.png"] },
    { type: "answer", id: 3 },
  ]);
  expect(heard).toEqual([]);
});

test("a page gets a folder only after the person confirms it", async () => {
  const said: string[] = [];
  let isSure = false;
  const { sent, ask } = fixture({
    openDialog: async () => ["/Users/x/Photos"],
    confirm: async (message) => { said.push(message); return isSure; },
  });
  ask("folder", 1);
  await Bun.sleep(0);
  isSure = true;
  ask("folder", 2);
  await Bun.sleep(0);
  expect(said[0]).toContain("“Photos”");
  expect(sent).toEqual([{ type: "answer", id: 1 }, { type: "answer", id: 2, paths: ["/Users/x/Photos"] }]);
});

test("a save opens on the suggested folder and name", async () => {
  const asked: unknown[] = [];
  const { sent, ask } = fixture({ saveDialog: async (options) => { asked.push(options); return "/tmp/b.pdf"; } });
  ask("save", 1, "/tmp/a.pdf");
  await Bun.sleep(0);
  ask("save", 2, "a.pdf");
  await Bun.sleep(0);
  expect(asked).toEqual([{ directory: "/tmp", name: "a.pdf" }, { directory: homedir(), name: "a.pdf" }]);
  expect(sent).toContainEqual({ type: "answer", id: 1, paths: ["/tmp/b.pdf"] });
});

test("one panel at a time, and none answers a page that went away", async () => {
  const open: ((paths: string[]) => void)[] = [];
  const { sent, heard, ask, request, exit } = fixture({ openDialog: () => new Promise((done) => { open.push(done); }) });
  ask("open", 1);
  ask("open", 2);
  await Bun.sleep(0);
  expect(open).toHaveLength(1);
  expect(sent).toEqual([{ type: "answer", id: 2 }]);
  request({ type: "dismiss", id: 1 });
  open[0]?.(["/a"]);
  await Bun.sleep(0);
  ask("open", 1);
  exit();
  open[1]?.(["/a"]);
  await Bun.sleep(0);
  expect(sent).toHaveLength(1);
  request({ type: "dismiss", id: 9 });
  expect(heard).toEqual([{ type: "dismiss", id: 9 }]);
});

test("a failed panel or too many files cancels", async () => {
  const log = spyOn(console, "error").mockImplementation(() => {});
  const answers = [Promise.reject(new Error("no panel")), Promise.resolve(Array.from({ length: 30000 }, (_, i) => `/folder/with/a/long/name/for/files/${i}.png`))];
  const { sent, ask } = fixture({ openDialog: () => answers.shift() ?? Promise.resolve(null) });
  ask("openMulti", 1);
  await Bun.sleep(0);
  ask("openMulti", 2);
  await Bun.sleep(0);
  expect(sent).toEqual([{ type: "answer", id: 1 }, { type: "answer", id: 2 }]);
  expect(log).toHaveBeenCalledTimes(2);
  log.mockRestore();
});
