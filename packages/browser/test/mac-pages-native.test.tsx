import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { Embed, render, spawnNativeHost, View } from "@mirinjs/metal";
import { useState } from "react";
import { Shell } from "../src/shell/Shell.tsx";
import { ENGINE_NEW_TAB } from "../src/state/internal.ts";
import { startMacEngine } from "../src/bridge/mac-engine.ts";
import type { EngineTab } from "../src/bridge/protocol.ts";

const native = !["iosurface", "jpeg"].includes(process.env.TOASTI_MAC_TRANSPORT ?? "");
const chrome = process.env.TOASTI_TEST_CHROMIUM;
const binary = process.env.MIRIN_METAL_TEST_HOST;

test.skipIf(process.platform !== "darwin" || !chrome || !binary)(
  "Perf pages receive Metal input, resize, navigate and switch behind the shell",
  async () => {
    if (!chrome || !binary) throw new Error("Set both native test binaries");
    const dir = mkdtempSync("/tmp/toasti-native-");
    const url = (name: string) => pathToFileURL(join(dir, name + ".html")).href;
    writeFileSync(join(dir, "one.html"), `<!doctype html><meta charset=utf-8>
      <style>body{margin:0;height:3000px}input{height:80px;width:400px}</style>
      <input onfocus="document.title='focused'" oninput="document.title='typed '+this.value">
      <script>
        onresize = onload = () => document.title = 'size '+innerWidth;
        onscroll = () => { document.title = 'scrolled'; onscroll = null; };
        let ticks = 0;
        function motion(time) {
          if (++ticks % 30 === 0 && innerWidth === 800 && ${native} && document.title.startsWith("size ")) {
            document.title = navigator.webdriver || /Headless/.test(navigator.userAgent) ? 'unexpected mode' : 'animated';
          }
          document.body.style.background = 'hsl('+Math.floor(time / 8)+' 65% 80%)';
          requestAnimationFrame(motion);
        }
        requestAnimationFrame(motion);
      </script>`);
    writeFileSync(join(dir, "two.html"), "<!doctype html><title>second</title><h1>Page two</h1>");
    const frame = native ? Bun.serve({
      hostname: "127.0.0.1", port: 0,
      fetch() {
        return new Response(`<!doctype html><button style="width:250px;height:100px"
          onclick="parent.postMessage('pressed', '*')">Press</button>
          <script>requestAnimationFrame(() => requestAnimationFrame(() => parent.postMessage('ready', '*')))</script>`,
          { headers: { "Content-Type": "text/html" } });
      },
    }) : null;
    if (frame) {
      writeFileSync(join(dir, "frame.html"), `<!doctype html>
        <script>onmessage = ({data,origin}) => {
          if (origin !== '${frame.url.origin}') return;
          document.title = data === "pressed" ? prompt("Confirm frame") : data;
        }</script>
        <iframe src="${frame.url.href}"></iframe>`);
    }
    const engine = startMacEngine({ chrome, profile: join(dir, "profile"), url: url("one"), extraFlags: ["--use-mock-keychain"] });
    let frames = 0;
    let retina = false;
    let shared = 0;
    let decoded = 0;
    let layers = 0;
    let resized = false;
    let tabs: EngineTab[] = [];
    engine.onTabs((snapshot) => { tabs = snapshot; });
    const active = () => tabs.find((tab) => tab.active);
    const host = spawnNativeHost(binary, {
      title: "Toasti integration check", width: 800, height: 580, titleBar: "unified",
      env: { MIRIN_METAL_TRACE: "1", MIRIN_METAL_CHECK: "1" },
      onStderr(line) {
        if (/embed: (CALayer|IOSurface|decoded) 1600x1160/.test(line)) retina = true;
        if (line.includes("embed: CALayer")) layers++;
        if (line.includes("embed: IOSurface")) shared++;
        if (line.includes("embed: decoded")) decoded++;
        if (/embed: (CALayer|IOSurface|decoded) (1440x1040|720x520) /.test(line)) resized = true;
        if (/embed: frame .* painted/.test(line)) frames++;
        if (!line.startsWith("[mirin-metal trace]")) console.error(line);
      },
    });
    let glass = false;
    host.onEvent((event) => {
      if (event.type === "glass") glass = event.drawing && event.untinted === true;
    });
    type Backdrop = "veil" | "regular" | undefined;
    let setBackdrop: (material: Backdrop) => void = () => {};
    function Demo() {
      const [material, setMaterial] = useState<Backdrop>("veil");
      setBackdrop = setMaterial;
      return (
        <View material={material} materialTint={false} style={{ flex: 1, backgroundColor: "#ddeeff" }}>
          <Embed socket={engine.pageSocket} passKeys={["super+l"]} style={{ flex: 1 }} />
        </View>
      );
    }
    const root = render(<Demo />, host);
    async function until(label: string, check: () => boolean) {
      const end = Date.now() + 6000;
      while (!check()) {
        if (Date.now() > end) throw new Error(`${label}: ${JSON.stringify({ tabs, frames, glass })}`);
        await Bun.sleep(25);
      }
    }
    try {
      await until("first page", () => !!frames && active()?.title === "size 800");
      if (process.env.TOASTI_TEST_RETINA) expect(retina).toBe(true);
      const initial = frames;
      await until("continuous animation", () => native ? active()?.title === "animated" : frames >= initial + 18);
      const first = active()!.id;
      const before = frames;
      host.simulate({ kind: "down", x: 100, y: 52 });
      host.simulate({ kind: "up" });
      await until("focus", () => active()?.title === "focused");
      host.simulate({ kind: "key", keystroke: "m" });
      await until("typing", () => active()?.title === "typed m" && (native || frames > before));
      host.simulate({ kind: "key", keystroke: "cmd-a" });
      host.simulate({ kind: "key", keystroke: "x" });
      await until("replace selection", () => active()?.title === "typed x");
      host.simulate({ kind: "key", keystroke: "tab" });
      host.simulate({ kind: "key", keystroke: "pagedown" });
      await until("keyboard scroll", () => active()?.title === "scrolled");
      host.setSize(720, 520);
      await until("resize", () => active()?.title === "size 720" && resized);
      engine.send({ type: "go", tab: first, url: url("two") });
      await until("navigation", () => active()?.title === "second" && active()?.back === true);
      engine.send({ type: "back", tab: first });
      await until("back", () => active()?.url === url("one") && active()?.forward === true);
      engine.send({ type: "forward", tab: first });
      await until("forward", () => active()?.title === "second");
      engine.send({ type: "go", url: url("one") });
      await until("new tab", () => tabs.length === 2 && active()?.title === "size 720");
      expect(active()?.back).toBe(false);
      const second = active()!.id;
      expect(second).not.toBe(first);
      engine.send({ type: "activate", tab: first });
      await until("activate", () => active()?.id === first);
      engine.send({ type: "close", tab: second });
      await until("close", () => tabs.length === 1 && active()?.id === first);
      engine.send({ type: "go", tab: first, url: ENGINE_NEW_TAB });
      await until("native new tab", () => active()?.url === ENGINE_NEW_TAB);
      engine.send({ type: "go", tab: first, url: url("one") });
      await until("return from new tab", () => active()?.title === "size 720");
      if (process.env.TOASTI_TEST_GLASS) expect(glass).toBe(true);
      if (glass) {
        setBackdrop(undefined);
        await until("solid", () => !glass);
        setBackdrop("regular");
        await until("frost", () => glass);
        setBackdrop("veil");
        host.setSize(740, 520);
        await until("page on veil", () => glass && active()?.title === "size 740");
        host.setSize(720, 520);
        await until("restore after veil", () => glass && active()?.title === "size 720");
      }
      if (native) {
        engine.onRequest((request) => {
          if (request.type !== "dialog" || request.kind !== "prompt" || request.message !== "Confirm frame") return;
          engine.send({ type: "answer", id: request.id, accept: true, text: "confirmed" });
        });
        engine.send({ type: "go", tab: first, url: url("frame") });
        await until("cross-origin frame", () => active()?.title === "ready");
        host.simulate({ kind: "down", x: 100, y: 56 });
        host.simulate({ kind: "up" });
        await until("frame click and prompt", () => active()?.title === "confirmed");
        engine.send({ type: "close", tab: first });
        await until("last tab", () => active()?.url === ENGINE_NEW_TAB);
        expect(engine.features().has("webContents")).toBe(true);
        expect(layers).toBeGreaterThan(1);
        expect(decoded + shared).toBe(0);
      } else expect(frames).toBeGreaterThan(18);
      if (process.env.TOASTI_TEST_IOSURFACE) {
        expect(shared).toBeGreaterThan(18);
        expect(decoded).toBe(0);
      }
      if (process.env.TOASTI_MAC_TRANSPORT === "jpeg") {
        expect(shared).toBe(0);
        expect(decoded).toBeGreaterThan(18);
      }
    } finally {
      root.unmount();
      host.close();
      await engine.stop();
      frame?.stop(true);
      rmSync(dir, { recursive: true, force: true });
    }
  }, 45_000,
);

test.skipIf(process.platform !== "darwin" || !chrome || !binary)(
  "the floating sidebar intercepts clicks and Command-L navigates a real page",
  async () => {
    if (!chrome || !binary) throw new Error("Set both native test binaries");
    const dir = mkdtempSync("/tmp/toasti-command-");
    const first = join(dir, "first.html");
    const next = join(dir, "next.html");
    writeFileSync(first, `<!doctype html><title>Ready</title><style>input{width:95%;height:200px}</style>
      <input onfocus="document.title='In page'">`);
    writeFileSync(next, "<!doctype html><title>Address accepted</title><h1>Second local page</h1>");
    const engine = startMacEngine({
      chrome, profile: join(dir, "profile"), url: pathToFileURL(first).href, extraFlags: ["--use-mock-keychain"],
    });
    let title = "";
    let painted = false;
    let decoded = false;
    let back = false;
    engine.onTabs((tabs) => {
      const active = tabs.find((tab) => tab.active);
      title = active?.title ?? "";
      back = active?.back ?? false;
    });
    const host = spawnNativeHost(binary, {
      title: "Toasti shell check", width: 1280, height: 820, titleBar: "unified",
      env: { MIRIN_METAL_TRACE: "1", MIRIN_METAL_CHECK: "1" },
      onStderr(line) {
        if (/embed: frame .* painted/.test(line)) painted = true;
        if (line.includes("embed: decoded")) decoded = true;
        if (!line.startsWith("[mirin-metal trace]")) console.error(line);
      },
    });
    const root = render(<Shell platform="mac" engine={engine} />, host);
    async function waitFor(expected: string) {
      const end = Date.now() + 7000;
      while (title !== expected || !painted) {
        if (Date.now() > end) throw new Error(`Expected ${expected}, got ${title}, painted=${painted}`);
        await Bun.sleep(30);
      }
    }
    function click(x: number, y: number) {
      host.simulate({ kind: "down", x, y });
      host.simulate({ kind: "up" });
    }
    async function openCommand(query: string) {
      host.simulate({ kind: "key", keystroke: "cmd-l" });
      await waitForControl("Command bar");
      host.simulate({ kind: "type", text: query });
    }
    async function waitForControl(label: string) {
      const end = Date.now() + 3000;
      while (!root.lastTree()?.includes(`"label":"${label}"`)) {
        if (Date.now() > end) throw new Error(`Missing shell control: ${label}`);
        await Bun.sleep(30);
      }
    }
    try {
      await waitFor("Ready");
      expect(back).toBe(false);
      // The selected Space in the footer owns the menu. There is no second
      // menu button above the tab list.
      await waitForControl("Space Home, menu");
      expect(root.lastTree()).not.toContain('"label":"Home: Space menu"');
      click(55, 784);
      await waitForControl("Home: Space menu");
      await waitForControl("Edit Space…");
      host.simulate({ kind: "key", keystroke: "escape" });
      await Bun.sleep(100);
      expect(root.lastTree()).not.toContain('"label":"Home: Space menu"');
      // The fixture's input covers the Pin button's coordinates under the floating pane.
      click(130, 26);
      host.simulate({ kind: "move", x: 600, y: 240 });
      await Bun.sleep(400);
      host.simulate({ kind: "move", x: 2, y: 200 });
      await waitForControl("Pin sidebar");
      await Bun.sleep(400);
      click(138, 34);
      await waitForControl("Hide sidebar");
      // Dismissing the glass panel over the same input must also consume the press.
      await Bun.sleep(300);
      await openCommand("Sidebar colour");
      await waitForControl("Sidebar colour");
      // The action follows the web search result.
      host.simulate({ kind: "key", keystroke: "down" });
      host.simulate({ kind: "key", keystroke: "enter" });
      await waitForControl("Reset sidebar colour");
      click(380, 100);
      // Chromium publishes title changes on a 500 ms timer.
      await Bun.sleep(700);
      expect(root.lastTree()).not.toContain('"label":"Reset sidebar colour"');
      expect(title).toBe("Ready");
      click(380, 100);
      await waitFor("In page");
      await openCommand(pathToFileURL(next).href);
      await waitForControl(`Open ${pathToFileURL(next).href}`);
      host.simulate({ kind: "key", keystroke: "enter" });
      await waitFor("Address accepted");
      if (process.env.TOASTI_TEST_IOSURFACE) expect(decoded).toBe(false);
    } finally {
      root.unmount();
      host.close();
      await engine.stop();
      rmSync(dir, { recursive: true, force: true });
    }
  }, 35_000,
);
