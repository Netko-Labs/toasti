import { describe, expect, test } from "bun:test";
import { CdpBrowser } from "../src/agents/browser.ts";
import { CdpClient } from "../src/agents/cdp.ts";

/** A Chrome that answers everything, and records the page's methods in order. */
function chrome() {
  const methods: string[] = [];
  const client: CdpClient = new CdpClient((bytes) => {
    const message = JSON.parse(new TextDecoder().decode(bytes.slice(0, -1)));
    if (message.sessionId) methods.push(message.method);
    const result = message.method === "Target.attachToTarget" ? { sessionId: "S" } : message.method === "Page.captureScreenshot" ? { data: "" } : {};
    queueMicrotask(() => client.receive(JSON.stringify({ id: message.id, ...(message.sessionId ? { sessionId: message.sessionId } : {}), result })));
  });
  const browser = new CdpBrowser(client);
  client.receive(JSON.stringify({ method: "Target.targetInfoChanged", params: { targetInfo: { targetId: "T", type: "page", title: "", url: "https://a.test/" } } }));
  return { methods, browser };
}

describe("an agent's input in a tab that was never shown", () => {
  test("the tab draws a frame before a click, typed text and a key down", async () => {
    const { methods, browser } = chrome();
    const tab = browser.tab("t1");
    await browser.click(tab, 10, 20);
    const input = methods.indexOf("Input.dispatchMouseEvent");
    expect(input).toBeGreaterThan(-1);
    expect(methods.slice(0, input)).toContain("Page.captureScreenshot");

    methods.length = 0;
    await browser.insertText(tab, "hi");
    expect(methods.indexOf("Page.captureScreenshot")).toBeLessThan(methods.indexOf("Input.insertText"));

    methods.length = 0;
    await browser.key(tab, { type: "keyDown", key: "Enter" });
    await browser.key(tab, { type: "keyUp", key: "Enter" });
    expect(methods.filter((m) => m === "Page.captureScreenshot").length).toBe(1);
    expect(methods.filter((m) => m === "Input.dispatchKeyEvent").length).toBe(2);
  });
});
