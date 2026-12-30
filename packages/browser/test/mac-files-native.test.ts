import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { startMacEngine } from "../src/bridge/mac-engine.ts";
import type { FileRequest } from "../src/bridge/protocol.ts";
import { connectPage } from "./native-page.ts";

const chrome = process.env.TOASTI_TEST_CHROMIUM;
const native = !["iosurface", "jpeg"].includes(process.env.TOASTI_MAC_TRANSPORT ?? "");

test.skipIf(process.platform !== "darwin" || !native || !chrome)(
  "a page uploads the files, several files or the folder the shell answers with",
  async () => {
    if (!chrome) throw new Error("Set TOASTI_TEST_CHROMIUM");
    const dir = realpathSync(mkdtempSync("/tmp/toasti-files-"));
    const folder = join(dir, "Photos");
    mkdirSync(join(folder, "2026"), { recursive: true });
    const one = join(dir, "one.txt");
    const two = join(folder, "two.txt");
    const three = join(folder, "2026", "three.txt");
    for (const path of [one, two, three]) writeFileSync(path, path.slice(path.lastIndexOf("/") + 1, -4));
    const page = join(dir, "page.html");
    writeFileSync(page, `<!doctype html><title>ready</title><style>body{margin:0}button{display:block;width:100%;height:100px}</style>
      <button>one</button><button>several</button><button>folder</button>
      <input type=file hidden accept=".txt,image/png"><input type=file hidden multiple><input type=file hidden webkitdirectory>
      <script>
        let turn = 0;
        const buttons = document.querySelectorAll('button');
        document.querySelectorAll('input').forEach((input, i) => {
          buttons[i].onclick = () => input.click();
          input.oncancel = () => document.title = ++turn + ' cancelled';
          input.onchange = async () => {
            const read = await Promise.all([...input.files].map(async (f) => (f.webkitRelativePath || f.name) + '=' + await f.text()));
            document.title = ++turn + ' ' + read.sort().join(' ');
          };
        });
      </script>`);
    const engine = startMacEngine({
      chrome, profile: join(dir, "profile"), url: pathToFileURL(page).href, extraFlags: ["--use-mock-keychain"],
    });
    let title = "";
    let tab = 0;
    const requests: FileRequest[] = [];
    const dismissed: number[] = [];
    let answers: string[] | undefined;
    engine.onTabs((tabs) => {
      const active = tabs.find((each) => each.active);
      title = active?.title ?? "";
      tab = active?.id ?? 0;
    });
    engine.onRequest((request) => {
      if (request.type === "dismiss") dismissed.push(request.id);
      if (request.type !== "file") return;
      requests.push(request);
      if (answers) engine.send({ type: "answer", id: request.id, paths: answers });
    });
    async function until(check: () => boolean) {
      const end = Date.now() + 5000;
      while (!check() && Date.now() < end) await Bun.sleep(20);
    }
    try {
      const peer = await connectPage(engine.pageSocket);
      try {
        await until(() => title === "ready");
        await peer.presented();
        async function upload(y: number, paths: string[], expected: string) {
          answers = paths;
          peer.click(400, y);
          await until(() => title === expected);
          expect(title).toBe(expected);
        }
        await upload(50, [one], "1 one.txt=one");
        await upload(150, [one, two], "2 one.txt=one two.txt=two");
        await upload(250, [folder], "3 Photos/2026/three.txt=three Photos/two.txt=two");
        await upload(50, [], "4 cancelled");
        await upload(250, [], "5 cancelled");
        await upload(150, ["one.txt"], "6 cancelled");
        expect(requests.map(({ kind }) => kind)).toEqual(["open", "openMulti", "folder", "open", "folder", "openMulti"]);
        expect(requests[0]?.tab).toBe(tab);
        expect(requests[0]?.accept.flatMap(({ extensions }) => extensions)).toEqual(expect.arrayContaining(["txt", "png"]));

        answers = undefined;
        peer.click(400, 50);
        await until(() => requests.length === 7);
        engine.send({ type: "go", url: "about:blank" });
        engine.send({ type: "close", tab });
        await until(() => dismissed.length === 1);
        expect(dismissed).toEqual([requests[6]?.id ?? 0]);
      } finally {
        peer.end();
      }
    } finally {
      await engine.stop();
      rmSync(dir, { recursive: true, force: true });
    }
  },
  40000,
);
