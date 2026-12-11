import { describe, expect, test } from "bun:test";
import type { CdpBrowser } from "../src/agents/browser.ts";
import { Grants, identityKey } from "../src/agents/consent.ts";
import { AgentHub } from "../src/agents/server.ts";

const identity = { client: "qa", program: "/usr/bin/qa" };
const client = { name: "qa", title: "QA", version: "1" };

describe("the agent bar's step", () => {
  test("shows the running call's step, Working for a call with none, and nothing once done", async () => {
    const seen: (string | null)[] = [];
    const tab = { id: "t1", url: "https://a.test/", title: "A" };
    let hub: AgentHub;
    const step = () => hub.snapshot().agents.find((a) => a.key === identityKey(identity))?.step ?? null;
    const browser = {
      tab: () => tab,
      // Two tabs: closing Chrome's last one shows the new tab page instead.
      list: () => [tab, { id: "t2", url: "https://b.test/", title: "B" }],
      front: async () => tab,
      refresh: async () => void seen.push(step()),
      close: async () => void seen.push(step()),
      collect: async () => {},
      onAgentPopup: () => () => {},
    } as unknown as CdpBrowser;
    const grants = new Grants(null);
    grants.answer(identity, "allow", ["read", "act"]);
    hub = new AgentHub({ browser, grants, logPath: null });

    expect((await hub.call(identity, client, "close_tab", { tab: "t1" })).isError).toBeFalsy();
    expect(step()).toBeNull();
    expect((await hub.call(identity, client, "list_tabs", {})).isError).toBeFalsy();
    expect(seen).toEqual(["Closing a.test", null]);
    expect(step()).toBeNull();
  });
});
