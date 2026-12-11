import { describe, expect, test } from "bun:test";
import { CdpBrowser } from "../src/agents/browser.ts";
import { CdpClient } from "../src/agents/cdp.ts";

/** A Chrome that answers attaching and Page.enable, and Runtime.evaluate only while `answering`. */
function chrome(answering: { value: boolean }) {
  const client: CdpClient = new CdpClient((bytes) => {
    const message = JSON.parse(new TextDecoder().decode(bytes.slice(0, -1)));
    const reply = (result: unknown) => queueMicrotask(() => client.receive(JSON.stringify({ id: message.id, result })));
    if (message.method === "Target.attachToTarget") reply({ sessionId: "S" });
    else if (message.method === "Runtime.evaluate") {
      if (answering.value) reply({ result: { type: "number", value: 0 } });
    } else reply({});
  });
  const browser = new CdpBrowser(client);
  const page = (url: string) =>
    client.receive(JSON.stringify({ method: "Target.targetInfoChanged", params: { targetInfo: { targetId: "T", type: "page", title: "", url } } }));
  page("https://a.test/");
  return { client, browser };
}

describe("an agent's call on a page that can't answer", () => {
  test("a page that answers is ok", async () => {
    const { browser } = chrome({ value: true });
    expect(await browser.responsive(browser.tab("t1"))).toBe("ok");
  });

  test("a page Chrome said crashed is refused after a short wait, and is ok once it answers", async () => {
    const answering = { value: false };
    const { client, browser } = chrome(answering);
    client.receive(JSON.stringify({ method: "Target.targetCrashed", params: { targetId: "T", status: "crashed", errorCode: 139 } }));
    const started = performance.now();
    expect(await browser.responsive(browser.tab("t1"))).toBe("crashed");
    expect(performance.now() - started).toBeLessThan(1000);
    // Chrome may report the crash late, as the tab loads again: a page that answers is ok.
    answering.value = true;
    expect(await browser.responsive(browser.tab("t1"))).toBe("ok");
    answering.value = false;
    expect(await browser.responsive(browser.tab("t1"), 50)).toBe("hung");
  });

  test("a page that never answers is hung after the short wait, not each call's 30 s", async () => {
    const { browser } = chrome({ value: false });
    const started = performance.now();
    expect(await browser.responsive(browser.tab("t1"), 50)).toBe("hung");
    expect(performance.now() - started).toBeLessThan(1000);
  });
});
