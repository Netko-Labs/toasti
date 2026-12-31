/**
 * Extensions on the Mac, in a Chromium with Toasti's pipe: the shell is asked before one is added,
 * more is granted or one goes, and what an extension does with tabs, windows and its popup happens
 * in Toasti's tabs.
 */
import { expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startMacEngine } from "../src/bridge/mac-engine.ts";
import type { EngineTab } from "../src/bridge/protocol.ts";
import type { ExtensionInfo, ExtensionInstallRequest, ExtensionNews, ExtensionPopup } from "../src/state/extensions.ts";
import { hasEngine, until } from "./native-library.ts";
import { connectPage } from "./native-page.ts";

const chrome = process.env.TOASTI_TEST_CHROMIUM ?? "";

/** Serves pages that say their path, and keeps what the extension posts. */
function site() {
  const reports: Record<string, unknown>[] = [];
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      const { pathname } = new URL(request.url);
      if (request.method !== "POST") return new Response(`<!doctype html><title>${pathname}</title>${pathname}`, { headers: { "content-type": "text/html" } });
      reports.push(await request.json());
      return new Response();
    },
  });
  return { reports, origin: `http://localhost:${server.port}`, stop: () => server.stop(true) };
}

function open(profile: string, url: string, binary = chrome) {
  const engine = startMacEngine({ chrome: binary, profile, url, extraFlags: ["--use-mock-keychain"] });
  const heard = {
    tabs: [] as EngineTab[],
    asked: [] as ExtensionInstallRequest[],
    popup: null as ExtensionPopup | null,
    extensions: undefined as ExtensionInfo[] | undefined,
    news: [] as ExtensionNews[],
    loaded: undefined as { id: string; error: string } | undefined,
  };
  engine.onTabs((tabs) => { heard.tabs = tabs; });
  engine.onPopup?.((popup) => { heard.popup = popup; });
  engine.onRequest((request) => { if (request.type === "extensionInstall") heard.asked.push(request); });
  engine.onLibrary((message) => {
    if (message.type === "extensions") heard.extensions = message.extensions;
    if (message.type === "extensionLoaded") heard.loaded = message;
    if (message.type === "extensionNews") heard.news.push(message.news);
  });
  return {
    engine,
    heard,
    shown: () => heard.tabs.find((tab) => tab.active),
    async question() {
      const request = await until(() => heard.asked[0], "its question");
      heard.asked.length = 0;
      return request;
    },
  };
}

async function inProfile(run: (dir: string, origin: string, reports: Record<string, unknown>[]) => Promise<void>) {
  const dir = realpathSync(mkdtempSync("/tmp/toasti-extensions-"));
  const { reports, origin, stop } = site();
  try {
    cpSync(join(import.meta.dir, "fixtures/extension"), join(dir, "crumbs"), { recursive: true });
    await run(dir, origin, reports);
  } finally {
    stop();
    rmSync(dir, { recursive: true, force: true });
  }
}

test.skipIf(!hasEngine)("an extension sees Toasti's tabs as one window, and changes them", async () => {
  await inProfile(async (dir, origin, reports) => {
    const { engine, heard } = open(join(dir, "profile"), `${origin}/start`);
    try {
      await until(() => heard.tabs.some((tab) => tab.title === "/start"), "the page");
      engine.send({ type: "extensionDeveloperMode", on: true });
      engine.send({ type: "extensionLoadUnpacked", path: join(dir, "crumbs") });
      expect((await until(() => heard.loaded, "the extension")).error).toBe("");
      engine.send({ type: "go", url: `${origin}/tour` });
      const report = await until(() => reports[0], "the tour's report");
      expect(report).toMatchObject({
        first: { path: "/tour", title: "crumbs /tour", index: 1 },
        window: 2,
        background: true,
        answer: "heard hello",
        text: "/second",
        shown: ["/second"],
        matched: 1,
        opened: 1,
        moved: true,
        private: "Browser windows not allowed.",
      });
      expect(report.left).toEqual(["/start", "/tour"]);
      expect(new Set(report.events as string[])).toEqual(new Set(["created", "activated", "complete", "removed"]));
      await until(() => heard.tabs.length === 2, "the tabs it closed");
    } finally {
      await engine.stop();
    }
  });
}, 60000);

test.skipIf(!hasEngine)("its popup opens over the page, asks for more, and its options are a tab", async () => {
  await inProfile(async (dir, origin, reports) => {
    const { engine, heard, shown, question } = open(join(dir, "profile"), `${origin}/start`);
    const page = await connectPage(engine.pageSocket);
    try {
      await until(() => shown()?.title === "/start", "the page");
      await page.presented();
      engine.send({ type: "extensionDeveloperMode", on: true });
      engine.send({ type: "extensionLoadUnpacked", path: join(dir, "crumbs") });
      const { id } = await until(() => heard.loaded, "the extension");
      const tab = shown()?.id ?? 0;
      const click = async () => {
        engine.send({ type: "extensionAction", id, tab });
        await until(() => heard.popup?.height === 240, "its popup");
        const popup = await connectPage(engine.popupSocket ?? "");
        await popup.presented();
        return popup;
      };

      let popup = await click();
      expect(heard.popup).toEqual({ extension: id, tab, width: 240, height: 240 });
      popup.click(120, 30);
      const request = await question();
      expect(request).toMatchObject({ kind: "permissions", name: "Crumbs", tab, extension: id });
      expect(request.permissions.map(({ text }) => text)).toEqual(["Read and change your bookmarks"]);
      engine.send({ type: "answer", id: request.id, accept: true });
      expect(await until(() => reports[0], "the answer")).toEqual({ granted: true });
      popup.click(120, 150);
      await until(() => heard.popup === null, "the popup's end");
      popup.end();

      popup = await click();
      engine.send({ type: "popupClose" });
      await until(() => heard.popup === null, "the popup's end");
      popup.end();

      // The tab takes the popup's place while the popup's own page is still asking for it.
      popup = await click();
      popup.click(120, 210);
      await until(() => shown()?.title === "crumbs /linked", "the tab it opened");
      expect(heard.popup).toBeNull();
      popup.end();
      engine.send({ type: "close", tab: shown()?.id ?? 0 });
      await until(() => shown()?.id === tab, "the page again");

      popup = await click();
      popup.click(120, 90);
      await until(() => shown()?.title === "Crumbs options", "its options");
      expect(heard.popup).toBeNull();
      popup.end();
      engine.send({ type: "close", tab: shown()?.id ?? 0 });
      await until(() => shown()?.id === tab, "the page again");

      // The shell opens them from its button's menu.
      const optionsPage = heard.extensions?.find((each) => each.id === id)?.optionsPage;
      expect(optionsPage).toBe(`chrome-extension://${id}/options.html`);
      engine.send({ type: "go", url: optionsPage ?? "" });
      await until(() => shown()?.title === "Crumbs options", "its options, from the shell");

      // It asks to be removed: no first, then yes.
      page.click(400, 300);
      const remove = await question();
      expect(remove).toMatchObject({ kind: "remove", name: "Crumbs", extension: id, permissions: [] });
      engine.send({ type: "answer", id: remove.id, accept: false });
      page.click(400, 300);
      engine.send({ type: "answer", id: (await question()).id, accept: true });
      await until(() => heard.extensions?.length === 0, "the extension's end");
    } finally {
      page.end();
      await engine.stop();
    }
  });
}, 60000);

test.skipIf(!hasEngine)("it reaches the Mac app that left its file for Chrome, and only if the file names it", async () => {
  await inProfile(async (dir, origin, reports) => {
    // Its home is the test's, so this Mac's own Chrome isn't read. (Bun.spawn doesn't pass on what a test sets in process.env.)
    const atHome = join(dir, "chromium.sh");
    writeFileSync(atHome, `#!/bin/sh\nCFFIXED_USER_HOME='${dir}' exec '${chrome}' "$@"\n`, { mode: 0o755 });
    const { engine, heard } = open(join(dir, "profile"), `${origin}/start`, atHome);
    try {
      await until(() => heard.tabs.some((tab) => tab.title === "/start"), "the page");
      engine.send({ type: "extensionDeveloperMode", on: true });
      engine.send({ type: "extensionLoadUnpacked", path: join(dir, "crumbs") });
      const { id } = await until(() => heard.loaded, "the extension");
      const answer = async () => {
        reports.length = 0;
        engine.send({ type: "go", url: `${origin}/native` });
        return until(() => reports[0], "the app's answer");
      };
      expect(await answer()).toEqual({ error: "Specified native messaging host not found." });

      const app = join(dir, "app.sh");
      writeFileSync(app, `#!/bin/sh\nprintf '\\021\\000\\000\\000{"heard":"hello"}'\n`, { mode: 0o755 });
      const folder = join(dir, "Library/Application Support/Google/Chrome/NativeMessagingHosts");
      mkdirSync(folder, { recursive: true });
      const allow = (extension: string) =>
        writeFileSync(
          join(folder, "dev.netko.crumbs.json"),
          JSON.stringify({ name: "dev.netko.crumbs", description: "Crumbs", path: app, type: "stdio", allowed_origins: [`chrome-extension://${extension}/`] }),
        );
      allow("a".repeat(32));
      expect(await answer()).toEqual({ error: "Access to the specified native messaging host is forbidden." });
      allow(id);
      expect(await answer()).toEqual({ heard: "hello" });
    } finally {
      await engine.stop();
    }
  });
}, 60000);

test.skipIf(!hasEngine)("a packed one is added only when the person says so, and stays", async () => {
  await inProfile(async (dir, origin) => {
    const packed = Bun.spawnSync([chrome, `--pack-extension=${join(dir, "crumbs")}`, `--user-data-dir=${join(dir, "packer")}`, "--no-message-box", "--use-mock-keychain"]);
    expect(packed.exitCode).toBe(0);
    const profile = join(dir, "profile");
    const first = open(profile, `${origin}/start`);
    try {
      await until(() => first.shown()?.title === "/start", "the page");
      first.engine.send({ type: "extensionDeveloperMode", on: true });
      const install = async (accept: boolean) => {
        first.engine.send({ type: "extensionInstallFile", path: join(dir, "crumbs.crx") });
        const request = await first.question();
        expect(request).toMatchObject({ kind: "install", name: "Crumbs", version: "1.2", webStore: false });
        first.engine.send({ type: "answer", id: request.id, accept });
      };
      await install(false);
      await install(true);
      await until(() => first.heard.news.some((news) => news.kind === "installed"), "that it was added");
      expect(first.heard.news).toEqual([{ kind: "installed", id: expect.any(String), name: "Crumbs" }]);
    } finally {
      await first.engine.stop();
    }
    const second = open(profile, `${origin}/start`);
    try {
      await until(() => second.shown()?.title === "crumbs /start", "the page the extension changed");
      expect(second.heard.extensions?.map(({ name, enabled, unpacked }) => ({ name, enabled, unpacked }))).toEqual([{ name: "Crumbs", enabled: true, unpacked: false }]);
      expect(second.heard.asked).toEqual([]);
    } finally {
      await second.engine.stop();
    }
  });
}, 90000);
