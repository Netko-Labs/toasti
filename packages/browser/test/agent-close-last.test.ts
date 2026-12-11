import { describe, expect, test } from "bun:test";
import { ENGINE_NEW_TAB } from "../src/state/internal.ts";
import { callTool } from "../src/agents/tools.ts";

/** A browser with `ids` tabs that records what is done to them. */
function browser(ids: string[], agentTabs: string[] = []) {
  const tabs = ids.map((id, i) => ({ id, targetId: `T${i}`, url: `https://${id}.test/`, title: id, since: i, agent: agentTabs.includes(id) ? "k" : null }));
  const done: string[] = [];
  return {
    done,
    browser: {
      list: () => tabs,
      tab: (id: string) => tabs.find((t) => t.id === id)!,
      close: async (t: { id: string }) => void done.push(`close ${t.id}`),
      navigate: async (t: { id: string }, url: string) => {
        done.push(`navigate ${t.id} ${url}`);
        return { loaded: true, error: null };
      },
    },
  };
}

const agent = { key: "k", name: "test", step() {}, lastTab: null } as never;

describe("an agent closing a tab", () => {
  test("closes it while another tab is left", async () => {
    const { browser: b, done } = browser(["t1", "t2"]);
    await callTool({ browser: b } as never, agent, "close_tab", { tab: "t2" });
    expect(done).toEqual(["close t2"]);
  });

  test("never closes Chrome's last tab, which would quit Toasti: it shows the new tab page", async () => {
    const { browser: b, done } = browser(["t1"]);
    const result = await callTool({ browser: b } as never, agent, "close_tab", { tab: "t1" });
    expect(done).toEqual([`navigate t1 ${ENGINE_NEW_TAB}`]);
    expect((result.content[0] as { text: string }).text).toContain("last tab");
  });

  test("a person's tab it closes is remembered for Recently closed; its own tabs aren't", async () => {
    const { browser: b } = browser(["t1", "t2", "t3"], ["t3"]);
    const closing: string[] = [];
    await callTool({ browser: b, closing: (target: string) => closing.push(target) } as never, agent, "close_tab", { tab: "t2" });
    await callTool({ browser: b, closing: (target: string) => closing.push(target) } as never, agent, "close_tab", { tab: "t3" });
    expect(closing).toEqual(["T1"]);
  });
});
