import { describe, expect, test } from "bun:test";
import { CdpBrowser } from "../src/agents/browser.ts";
import { CdpClient } from "../src/agents/cdp.ts";

/**
 * A Chrome with `count` tabs where only `shown` answers Runtime.evaluate, as
 * after a restart: the tabs session restore hasn't loaded yet never answer.
 */
function chrome(count: number, shown: number | null) {
  const client: CdpClient = new CdpClient((bytes) => {
    const message = JSON.parse(new TextDecoder().decode(bytes.slice(0, -1)));
    const reply = (result: unknown) => queueMicrotask(() => client.receive(JSON.stringify({ id: message.id, result })));
    if (message.method === "Target.attachToTarget") reply({ sessionId: `S${message.params.targetId}` });
    else if (message.method === "Runtime.evaluate") {
      if (shown !== null && message.sessionId === `ST${shown}`) reply({ result: { type: "string", value: "visible" } });
    } else reply({});
  });
  const browser = new CdpBrowser(client);
  for (let i = 0; i < count; i++) {
    client.receive(JSON.stringify({ method: "Target.targetInfoChanged", params: { targetInfo: { targetId: `T${i}`, type: "page", title: "", url: `https://${i}.test/` } } }));
  }
  return browser;
}

describe("the tab in front", () => {
  test("is found at once among many tabs that don't answer", async () => {
    const browser = chrome(40, 39);
    const started = performance.now();
    const front = await browser.front();
    expect(front?.targetId).toBe("T39");
    expect(performance.now() - started).toBeLessThan(500);
  });

  test("with no tab answering, the wait is one limit, not one per tab", async () => {
    const browser = chrome(5, null);
    const started = performance.now();
    expect(await browser.front()).toBeNull();
    expect(performance.now() - started).toBeLessThan(3000);
  });

  test("no tabs, no front", async () => {
    expect(await chrome(0, null).front()).toBeNull();
  });
});
