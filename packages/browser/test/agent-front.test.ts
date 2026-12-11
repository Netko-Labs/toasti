import { describe, expect, test } from "bun:test";
import { CdpBrowser } from "../src/agents/browser.ts";
import { CdpClient } from "../src/agents/cdp.ts";
import { callTool } from "../src/agents/tools.ts";

/**
 * A Chrome with `count` tabs where only those in `visible` answer
 * Runtime.evaluate (each after its delay in ms), as after a restart: the tabs
 * session restore hasn't loaded yet never answer.
 */
function chrome(count: number, visible: Record<number, number> = {}) {
  const client: CdpClient = new CdpClient((bytes) => {
    const message = JSON.parse(new TextDecoder().decode(bytes.slice(0, -1)));
    const reply = (result: unknown, ms = 0) => setTimeout(() => client.receive(JSON.stringify({ id: message.id, result })), ms);
    if (message.method === "Target.attachToTarget") reply({ sessionId: `S${message.params.targetId}` });
    else if (message.method === "Runtime.evaluate") {
      const n = Number(String(message.sessionId).slice(2));
      if (n in visible) reply({ result: { type: "string", value: "visible" } }, visible[n]);
    } else if (message.method === "Target.getTargets") reply({ targetInfos: [] });
    else reply({});
  });
  const browser = new CdpBrowser(client);
  for (let i = 0; i < count; i++) {
    client.receive(JSON.stringify({ method: "Target.targetInfoChanged", params: { targetInfo: { targetId: `T${i}`, type: "page", title: "", url: `https://${i}.test/` } } }));
  }
  return browser;
}

const agent = { key: "k", name: "test", step() {} } as never;

describe("the tab in front", () => {
  test("with the shell, is the page it shows, at once, though no tab answers", async () => {
    const browser = chrome(40);
    const started = performance.now();
    const result = await callTool({ browser, shown: () => "T39" }, agent, "list_tabs", {});
    const lines = (result.content[0] as { text: string }).text.split("\n");
    expect(lines.filter((line) => line.endsWith("(front)"))).toEqual([lines[39]!]);
    expect(lines[39]).toContain("https://39.test/");
    expect(performance.now() - started).toBeLessThan(500);
  });

  test("with the shell on one of its own pages, no tab is in front", async () => {
    const result = await callTool({ browser: chrome(3, { 0: 0 }), shown: () => null }, agent, "list_tabs", {});
    expect((result.content[0] as { text: string }).text).not.toContain("(front)");
  });

  test("when the shell doesn't know the shown tab's target yet, Chrome is asked", async () => {
    const result = await callTool({ browser: chrome(3, { 1: 0 }), shown: () => undefined }, agent, "list_tabs", {});
    expect((result.content[0] as { text: string }).text.split("\n")[1]).toEndWith("(front)");
  });

  test("without the shell, tabs that don't answer cost one limit, not one each", async () => {
    const browser = chrome(5, { 4: 0 });
    const started = performance.now();
    expect((await browser.front())?.targetId).toBe("T4");
    expect(performance.now() - started).toBeLessThan(3000);
  });

  test("without the shell, the first visible tab in order wins, whichever answers first", async () => {
    // Two windows each show a tab; the later one answers first.
    expect((await chrome(3, { 0: 60, 2: 0 }).front())?.targetId).toBe("T0");
  });
});
