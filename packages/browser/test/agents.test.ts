import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CdpClient, CdpFramer, encodeCdp } from "../src/agents/cdp.ts";
import { Asker, Grants, parseGrants } from "../src/agents/consent.ts";
import { keyEvents, parseChord, parseKeys } from "../src/agents/keys.ts";
import { initializeResult, McpSession, PROTOCOL_VERSIONS, toolList } from "../src/agents/mcp.ts";
import { agentsSocketPath } from "../src/agents/paths.ts";
import { Proxy } from "../src/agents/proxy.ts";
import { RefMap } from "../src/agents/refs.ts";
import { marker } from "../src/agents/page/refs.ts";
import { readFrame } from "../src/agents/page/read.ts";
import type { PageNode } from "../src/agents/page/node.ts";
import { activityRow, parseActivity } from "../src/agents/activity.ts";
import { identityKey } from "../src/agents/consent.ts";
import { AgentHub, prettyName } from "../src/agents/server.ts";
import { CdpBrowser } from "../src/agents/browser.ts";
import { findLines, part, TOOL_SCOPES, TOOLS, webAddress } from "../src/agents/tools.ts";
import { SocketWriter } from "../src/agents/writer.ts";
import { AgentTabPairer, agentSpaceId, dropEmptyAgentSpaces, placeAgentTab } from "../src/state/agent-spaces.ts";
import { reduce } from "../src/state/reduce.ts";
import { stubState } from "../src/state/stub.ts";

const bytes = (text: string) => new TextEncoder().encode(text);

describe("the CDP pipe's framing", () => {
  test("messages end at each NUL, across and within chunks", () => {
    const framer = new CdpFramer();
    expect(framer.push(bytes('{"id":1}\0{"id"'))).toEqual(['{"id":1}']);
    expect(framer.push(bytes(":2,"))).toEqual([]);
    expect(framer.push(bytes('"result":{}}\0{"method":"a"}\0'))).toEqual(['{"id":2,"result":{}}', '{"method":"a"}']);
  });

  test("a multi-byte character split between chunks survives", () => {
    const framer = new CdpFramer();
    const whole = bytes('{"t":"é—✓"}\0');
    expect(framer.push(whole.slice(0, 7))).toEqual([]);
    expect(framer.push(whole.slice(7))).toEqual(['{"t":"é—✓"}']);
  });

  test("a message is its JSON and a NUL", () => {
    const out = encodeCdp({ id: 3, method: "Target.getTargets", sessionId: "S" });
    expect(out.at(-1)).toBe(0);
    expect(JSON.parse(new TextDecoder().decode(out.slice(0, -1)))).toEqual({ id: 3, method: "Target.getTargets", sessionId: "S" });
  });

  test("answers match their commands; errors reject; events reach listeners with their session", async () => {
    const sent: Record<string, unknown>[] = [];
    const client = new CdpClient((b) => sent.push(JSON.parse(new TextDecoder().decode(b.slice(0, -1)))));
    const events: unknown[] = [];
    client.on((event) => events.push(event));
    const one = client.send("Page.navigate", { url: "https://example.com" }, "S1");
    const two = client.send("Bad.method");
    expect(sent).toEqual([
      { id: 1, method: "Page.navigate", params: { url: "https://example.com" }, sessionId: "S1" },
      { id: 2, method: "Bad.method", params: {} },
    ]);
    client.receive('{"id":2,"error":{"code":-32601,"message":"not found"}}');
    client.receive('{"id":1,"result":{"frameId":"F"}}');
    client.receive('{"method":"Page.loadEventFired","params":{"timestamp":1},"sessionId":"S1"}');
    expect(await one).toEqual({ frameId: "F" });
    await expect(two).rejects.toThrow("Bad.method: not found");
    expect(events).toEqual([{ method: "Page.loadEventFired", params: { timestamp: 1 }, sessionId: "S1" }]);
  });

  test("closing fails what waits, and later commands", async () => {
    const client = new CdpClient(() => {});
    const waiting = client.send("Target.getTargets");
    client.close();
    await expect(waiting).rejects.toThrow("Chrome closed the DevTools pipe");
    await expect(client.send("Target.getTargets")).rejects.toThrow();
  });
});

describe("the MCP tools", () => {
  test("every tool has a unique name, a description, an object schema and a scope", () => {
    const names = TOOLS.map((tool) => tool.name);
    expect(new Set(names).size).toBe(names.length);
    for (const tool of TOOLS) {
      expect(tool.name).toMatch(/^[a-z_]+$/);
      expect(tool.description.length).toBeGreaterThan(20);
      expect(tool.inputSchema.type).toBe("object");
      for (const required of tool.inputSchema.required ?? []) expect(tool.inputSchema.properties).toHaveProperty(required);
      expect(["read", "act", "devtools", "inspect"]).toContain(tool.scope);
    }
  });

  test("the alpha's tools, with the names docs/agents.md gives them", () => {
    expect([...TOOL_SCOPES.keys()].sort()).toEqual(
      [
        "list_tabs",
        "list_browser_spaces",
        "new_tab",
        "open_url",
        "switch_tab",
        "close_tab",
        "go_back",
        "go_forward",
        "reload_tab",
        "read_page",
        "screenshot_tab",
        "click_element",
        "fill_element",
        "select_option",
        "press",
        "scroll_page",
        "wait_for",
        "list_console_messages",
        "list_network_requests",
        "evaluate_script",
      ].sort(),
    );
    // Scripts in pages are Inspect deeply (decision 9); logs are DevTools.
    expect(TOOL_SCOPES.get("evaluate_script")).toBe("inspect");
    expect(TOOL_SCOPES.get("list_network_requests")).toBe("devtools");
    expect(TOOL_SCOPES.get("click_element")).toBe("act");
    expect(TOOL_SCOPES.get("read_page")).toBe("read");
  });

  test("tools/list gives what MCP clients read: name, description, inputSchema", () => {
    for (const tool of toolList()) expect(Object.keys(tool).sort()).toEqual(["description", "inputSchema", "name"]);
  });

  test("initialize answers the client's revision when Toasti speaks it, else the newest", () => {
    expect(initializeResult("2025-06-18").protocolVersion).toBe("2025-06-18");
    expect(initializeResult("1999-01-01").protocolVersion).toBe(PROTOCOL_VERSIONS[0] as string);
    expect(initializeResult(undefined).capabilities).toEqual({ tools: {} });
  });

  test("a session answers requests, ignores notifications and refuses unknown methods", async () => {
    const out: Record<string, unknown>[] = [];
    let client = "";
    const session = new McpSession(
      {
        initialize: (info) => {
          client = info.name;
        },
        callTool: async (name, args) => ({ content: [{ type: "text", text: `${name} ${JSON.stringify(args)}` }] }),
      },
      (line) => out.push(JSON.parse(line)),
    );
    await session.receive('{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","clientInfo":{"name":"claude-code"}}}');
    await session.receive('{"jsonrpc":"2.0","method":"notifications/initialized"}');
    await session.receive('{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"list_tabs","arguments":{"a":1}}}');
    await session.receive('{"jsonrpc":"2.0","id":3,"method":"nope"}');
    await session.receive("not json");
    expect(client).toBe("claude-code");
    expect(out.map((m) => m.id)).toEqual([1, 2, 3, null]);
    expect((out[1]?.result as { content: { text: string }[] }).content[0]?.text).toBe('list_tabs {"a":1}');
    expect((out[2]?.error as { code: number }).code).toBe(-32601);
    expect((out[3]?.error as { code: number }).code).toBe(-32700);
    // A batch with a bad entry still answers the good one.
    out.length = 0;
    await session.receive('[null, 7, {"jsonrpc":"2.0","id":4,"method":"ping"}]');
    expect(out.map((m) => m.id)).toEqual([null, null, 4]);
    expect((out[0]?.error as { code: number }).code).toBe(-32600);
  });

  test("only http(s) addresses open; a bare host is taken as https", () => {
    expect(webAddress("https://example.com/a")).toBe("https://example.com/a");
    expect(webAddress("example.com")).toBe("https://example.com");
    expect(webAddress("localhost:5173")).toBe(null);
    expect(webAddress("http://localhost:5173/")).toBe("http://localhost:5173/");
    expect(webAddress("javascript:alert(1)")).toBe(null);
    expect(webAddress("file:///etc/passwd")).toBe(null);
  });

  test("find keeps the lines around a match; long text comes in parts cut at lines", () => {
    const text = ["a", "b", "c", "needle", "d", "e", "f", "g", "h", "needle 2"].join("\n");
    expect(findLines(text, "NEEDLE", 1)).toBe(["c", "needle", "d", "…", "h", "needle 2"].join("\n"));
    const first = part("one\ntwo\nthree\n", 0, 9);
    expect(first).toEqual({ text: "one\ntwo\n", next: 8 });
    expect(part("one\ntwo\nthree\n", 8, 9)).toEqual({ text: "three\n", next: null });
  });

  test("client names read as names", () => {
    expect(prettyName("claude-code")).toBe("Claude Code");
    expect(prettyName("codex_cli")).toBe("Codex Cli");
  });
});

/** A made-up page for the reader, as dashiOS's tests do. */
function el(tag: string, attrs: Record<string, string> = {}, children: PageNode[] = [], extra: Partial<PageNode> = {}): PageNode {
  return {
    tag,
    text: () => "",
    attr: (name) => attrs[name] ?? null,
    children: () => children,
    shown: () => true,
    block: () => ["div", "p", "h1", "form", "body"].includes(tag),
    value: () => attrs.value ?? "",
    hasValue: () => (attrs.value ?? "").length > 0,
    checked: () => false,
    options: () => [],
    labelText: () => attrs["aria-label"] ?? null,
    href: () => attrs.href ?? null,
    disabled: () => false,
    wasPassword: () => attrs.type === "password",
    dashiFilled: () => false,
    labelsField: () => false,
    ...extra,
  };
}
const txt = (text: string): PageNode => ({ ...el("#text"), text: () => text });

describe("read_page's numbering", () => {
  const page = el("body", {}, [
    el("h1", {}, [txt("Sign in")]),
    el("input", { type: "email", "aria-label": "Email", value: "a@example.com" }),
    el("input", { type: "password", "aria-label": "Password", value: "hunter2" }),
    el("button", {}, [txt("Continue")]),
  ]);

  test("the page side marks its own numbers; the tab gives them its own, the same each read", () => {
    const local = new Map<PageNode, number>();
    const refOf = (node: PageNode) => {
      if (!local.has(node)) local.set(node, local.size + 10);
      return local.get(node) as number;
    };
    const { text } = readFrame(page, refOf);
    expect(text).toContain(`[${marker(10)}] textbox "Email"`);
    const refs = new RefMap();
    const shown = refs.number("docA", text);
    expect(shown).toBe(['# Sign in', '[1] textbox "Email" value="a@example.com"', '[2] password field "Password" (filled: yes)', '[3] button "Continue"'].join("\n"));
    expect(shown).not.toContain("hunter2");
    // Read again: the same numbers.
    expect(refs.number("docA", readFrame(page, refOf).text)).toBe(shown);
    expect(refs.target(3)).toEqual({ doc: "docA", local: 12 });
  });

  test("a new document's elements get new numbers; old ones still name their own document", () => {
    const refs = new RefMap();
    refs.number("docA", `[${marker(1)}] button "A"`);
    const next = refs.number("docB", `[${marker(1)}] button "B"`);
    expect(next).toBe('[2] button "B"');
    expect(refs.target(1)).toEqual({ doc: "docA", local: 1 });
    expect(refs.target(2)).toEqual({ doc: "docB", local: 1 });
    expect(refs.target(9)).toBe(null);
  });
});

describe("consent", () => {
  const claude = { client: "claude-code", program: "/usr/bin/claude" };

  test("Allow is kept in the file; Only this session isn't; Don't allow lasts the session", () => {
    const dir = mkdtempSync(join(tmpdir(), "toasti-grants-"));
    const path = join(dir, "agents.json");
    const grants = new Grants(path);
    expect(grants.lookup(claude)).toBe(null);
    grants.answer(claude, "allow");
    grants.answer({ client: "codex", program: "/usr/bin/codex" }, "session");
    grants.answer({ client: "evil", program: null }, "deny");
    expect(statSync(path).mode & 0o777).toBe(0o600);
    const again = new Grants(path);
    expect(again.lookup(claude)).toMatchObject({ scopes: ["read", "act", "devtools"], kept: "always" });
    expect(again.lookup({ client: "codex", program: "/usr/bin/codex" })).toBe(null);
    expect(again.lookup({ client: "evil", program: null })).toBe(null);
    expect(grants.lookup({ client: "evil", program: null })).toBe("denied");
  });

  test("another program with the same client name asks again", () => {
    const grants = new Grants(null);
    grants.answer(claude, "allow");
    expect(grants.lookup({ client: "claude-code", program: "/tmp/not-claude" })).toBe(null);
  });

  test("a scope allowed later is kept with the grant; revoke forgets it", () => {
    const dir = mkdtempSync(join(tmpdir(), "toasti-grants-"));
    const path = join(dir, "agents.json");
    const grants = new Grants(path);
    grants.answer(claude, "allow", ["read", "act"]);
    grants.addScope(claude, "inspect");
    expect(parseGrants(readFileSync(path, "utf8"))[0]?.scopes).toEqual(["read", "act", "inspect"]);
    grants.revoke(claude);
    expect(new Grants(path).lookup(claude)).toBe(null);
  });

  test("a file that is wrong keeps nothing it can't read", () => {
    expect(parseGrants("{")).toEqual([]);
    expect(parseGrants('{"agents":[{"client":"a","program":null,"scopes":["read","root"]},{"client":3}]}')).toEqual([
      { identity: { client: "a", program: null }, scopes: ["read"], kept: "always", since: new Date(0).toISOString() },
    ]);
  });

  test("the same question waiting is asked once; nobody answering times out, keeping nothing", async () => {
    const asker = new Asker(30);
    const seen: number[] = [];
    asker.onChange((asks) => seen.push(asks.length));
    const one = asker.ask(claude, "Claude Code", null);
    const two = asker.ask(claude, "Claude Code", null);
    expect(asker.pending()).toHaveLength(1);
    const id = asker.pending()[0]?.id as number;
    asker.answer(id, "session", ["read"]);
    expect(await one).toEqual({ answer: "session", scopes: ["read"] });
    expect(await two).toEqual({ answer: "session", scopes: ["read"] });
    expect(await asker.ask(claude, "Claude Code", "inspect")).toEqual({ answer: "timeout" });
    expect(asker.pending()).toHaveLength(0);
    expect(seen).toEqual([1, 0, 1, 0]);
  });
});

describe("press", () => {
  test("Dashi's notation and words name the same chords", () => {
    expect(parseChord("❖A")).toEqual({ mods: ["super"], key: "a" });
    expect(parseChord("Ctrl+Shift+T")).toEqual({ mods: ["ctrl", "shift"], key: "t" });
    expect(parseChord("⇧Tab")).toEqual({ mods: ["shift"], key: "Tab" });
    expect(parseChord("Enter")).toEqual({ mods: [], key: "Return" });
    expect(parseChord("+")).toEqual({ mods: [], key: "+" });
    expect(parseKeys("Tab Tab Return")).toHaveLength(3);
    expect(parseKeys("Hyper+Q")).toBe(null);
  });

  test("❖ is Ctrl off macOS and Meta on it; Enter carries its \\r so forms submit", () => {
    const [down] = keyEvents({ mods: ["super"], key: "a" }, false);
    expect(down).toMatchObject({ type: "rawKeyDown", key: "a", modifiers: 2 });
    expect(keyEvents({ mods: ["super"], key: "a" }, true)[0]).toMatchObject({ modifiers: 4 });
    expect(keyEvents({ mods: [], key: "Return" })[0]).toMatchObject({ type: "keyDown", key: "Enter", text: "\r" });
    expect(keyEvents({ mods: ["shift"], key: "x" })[0]).toMatchObject({ key: "X", text: "X", modifiers: 8 });
    expect(keyEvents({ mods: [], key: "Tab" })[1]).toMatchObject({ type: "keyUp", key: "Tab" });
  });

  test("punctuation is sent as its own key, never as the key its char code names", () => {
    // "." by its char code (46) is Delete: a field erased a letter instead of typing the dot.
    expect(keyEvents({ mods: [], key: "." })[0]).toMatchObject({ type: "keyDown", text: ".", code: "Period", windowsVirtualKeyCode: 190 });
    expect(keyEvents({ mods: [], key: "-" })[0]).toMatchObject({ code: "Minus", windowsVirtualKeyCode: 189 });
    // ❖= is Chrome's zoom in: Ctrl with VK_OEM_PLUS.
    expect(keyEvents({ mods: ["super"], key: "=" }, false)[0]).toMatchObject({ type: "rawKeyDown", code: "Equal", windowsVirtualKeyCode: 187, modifiers: 2 });
    expect(keyEvents({ mods: [], key: "@" })[0]).toMatchObject({ text: "@", code: "Digit2", windowsVirtualKeyCode: 50 });
    expect(keyEvents({ mods: [], key: "é" })[0]).toMatchObject({ text: "é", windowsVirtualKeyCode: 0 });
    expect(keyEvents({ mods: [], key: "7" })[0]).toMatchObject({ code: "Digit7", windowsVirtualKeyCode: 55 });
  });
});

describe("toasti mcp", () => {
  test("the socket is per user, never on the network", () => {
    expect(agentsSocketPath({ XDG_RUNTIME_DIR: "/run/user/1000" }, "linux")).toBe("/run/user/1000/toasti/agents.sock");
    expect(agentsSocketPath({ TOASTI_AGENTS_SOCKET: "/tmp/x.sock", XDG_RUNTIME_DIR: "/run/user/1000" }, "linux")).toBe("/tmp/x.sock");
    expect(agentsSocketPath({ TMPDIR: "/var/folders/x" }, "darwin")).toBe("/var/folders/x/toasti/agents.sock");
  });

  function fakeIo(up: { value: boolean }) {
    const out: Record<string, unknown>[] = [];
    const toToasti: string[] = [];
    let peer: { data: (t: string) => void; close: () => void } | null = null;
    const proxy = new Proxy({
      out: (line) => out.push(JSON.parse(line)),
      path: "/run/user/1000/toasti/agents.sock",
      hello: { pid: 10, ppid: 9 },
      connect: async (_path, onData, onClose) => {
        if (!up.value) return null;
        peer = { data: onData, close: onClose };
        return { write: (text) => toToasti.push(text), end: () => {} };
      },
    });
    return { proxy, out, toToasti, toasti: () => peer };
  }

  test("without Toasti it answers itself, and says Toasti isn't running", async () => {
    const up = { value: false };
    const { proxy, out } = fakeIo(up);
    expect(await proxy.connect()).toBe(false);
    await proxy.fromAgent('{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"clientInfo":{"name":"claude-code"}}}');
    await proxy.fromAgent('{"jsonrpc":"2.0","id":2,"method":"tools/list"}');
    await proxy.fromAgent('{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"list_tabs"}}');
    expect((out[0]?.result as { serverInfo: { name: string } }).serverInfo.name).toBe("toasti");
    expect((out[1]?.result as { tools: unknown[] }).tools).toHaveLength(TOOLS.length);
    const call = out[2]?.result as { isError: boolean; content: { text: string }[] };
    expect(call.isError).toBe(true);
    expect(call.content[0]?.text).toContain("Toasti isn't running");
  });

  test("Toasti starting later is joined on the next call: hello, the agent's initialize replayed, then the call", async () => {
    const up = { value: false };
    const { proxy, out, toToasti, toasti } = fakeIo(up);
    await proxy.fromAgent('{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"clientInfo":{"name":"claude-code"}}}');
    up.value = true;
    await proxy.fromAgent('{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"list_tabs"}}');
    expect(JSON.parse(toToasti[0] as string)).toEqual({ toasti: "hello", pid: 10, ppid: 9 });
    expect(JSON.parse(toToasti[1] as string)).toMatchObject({ id: "toasti-mcp-replay", method: "initialize" });
    expect(JSON.parse(toToasti[2] as string)).toMatchObject({ method: "notifications/initialized" });
    expect(JSON.parse(toToasti[3] as string)).toMatchObject({ id: 2, method: "tools/call" });
    // Toasti's answer to the replay stays with the proxy; the call's goes to the agent.
    toasti()?.data('{"jsonrpc":"2.0","id":"toasti-mcp-replay","result":{}}\n{"jsonrpc":"2.0","id":2,"result":{"content":[]}}\n');
    expect(out.map((m) => m.id)).toEqual([1, 2]);
  });

  test("Toasti quitting mid-call answers the calls that wait", async () => {
    const { proxy, out, toasti } = fakeIo({ value: true });
    await proxy.connect();
    await proxy.fromAgent('{"jsonrpc":"2.0","id":7,"method":"tools/call","params":{"name":"read_page"}}');
    toasti()?.close();
    expect(out[0]).toMatchObject({ id: 7, result: { isError: true } });
    expect(proxy.connected).toBe(false);
  });

  test("a socket that takes part of a big answer gets the rest on drain", () => {
    const written: number[] = [];
    let room = 4;
    const writer = new SocketWriter({
      write: (data) => {
        const n = Math.min(room, data.length);
        written.push(n);
        room -= n;
        return n;
      },
    });
    writer.write("0123456789");
    expect(written).toEqual([4]);
    room = 100;
    writer.drain();
    expect(written).toEqual([4, 6]);
  });
});

describe("an agent's Space", () => {
  const tab = (id: string) => ({ id, title: id, url: `https://${id}.example/` });
  const base = () => {
    const state = stubState(true);
    const home = { ...(state.spaces[0] as (typeof state.spaces)[number]), tabs: [tab("e1"), tab("e2")], active: "e1" };
    return { ...state, spaces: [home, ...state.spaces.slice(1)], space: home.id };
  };

  test("an agent's tab goes to its Space, made on first use; the person stays where they are", () => {
    const state = placeAgentTab(base(), "e2", "Claude Code");
    const agent = state.spaces.find((s) => s.id === agentSpaceId("Claude Code"));
    expect(agent).toMatchObject({ id: "agent:Claude Code", name: "Claude Code", active: "e2", agent: true });
    expect(agent?.tabs.map((t) => t.id)).toEqual(["e2"]);
    expect(state.spaces[0]?.tabs.map((t) => t.id)).toEqual(["e1"]);
    expect(state.space).toBe(base().space);
    // A second tab joins the same Space.
    const two = placeAgentTab({ ...state, spaces: state.spaces.map((s, i) => (i === 0 ? { ...s, tabs: [...s.tabs, tab("e3")] } : s)) }, "e3", "Claude Code");
    expect(two.spaces.filter((s) => s.agent).length).toBe(1);
    expect(two.spaces.find((s) => s.agent)?.tabs.map((t) => t.id)).toEqual(["e2", "e3"]);
  });

  test("Take over makes the agent's Space one of the person's, with its tabs, and goes to it", () => {
    const placed = placeAgentTab(base(), "e2", "Claude Code");
    const after = reduce(placed, { type: "takeOverAgentSpace", agent: "Claude Code" });
    expect(after.spaces.some((s) => s.agent)).toBe(false);
    const made = after.spaces.find((s) => s.id === after.space);
    expect(made).toMatchObject({ name: "Claude Code", active: "e2" });
    expect(made?.agent).toBeUndefined();
    expect(made?.tabs.map((t) => t.id)).toEqual(["e2"]);
    expect(made?.id).not.toBe(agentSpaceId("Claude Code"));
    // Its own colour, not the agent colour; a later tab of the agent makes a new agent Space.
    expect(placed.spaces.map((s) => s.color)).not.toContain(made?.color);
    expect(after.nextId).toBe(placed.nextId + 1);
    // Its tabs going no longer drops it: it is the person's now.
    const emptied = dropEmptyAgentSpaces({ ...after, space: base().space, spaces: after.spaces.map((s) => (s.id === made?.id ? { ...s, tabs: [], active: null } : s)) });
    expect(emptied.spaces.some((s) => s.id === made?.id)).toBe(true);
    // No agent Space: nothing changes.
    expect(reduce(base(), { type: "takeOverAgentSpace", agent: "Codex" }).spaces).toEqual(base().spaces);
  });

  test("an agent's Space goes with its last tab; the person's empty Spaces stay", () => {
    const state = placeAgentTab(base(), "e2", "Claude Code");
    const emptied = { ...state, spaces: state.spaces.map((s) => (s.agent ? { ...s, tabs: [], active: null } : s)) };
    const after = dropEmptyAgentSpaces(emptied);
    expect(after.spaces.some((s) => s.agent)).toBe(false);
    expect(after.spaces.length).toBe(base().spaces.length);
  });

  test("a tab a page in the agent's tab opened (shown by Chrome) goes to its Space, and the person's last tab is shown again", () => {
    const seen = { ...base(), spaces: base().spaces.map((s, i) => (i === 0 ? { ...s, tabs: [{ ...tab("e1"), lastActive: 5 }, { ...tab("e2"), lastActive: 1 }, { ...tab("e3"), lastActive: 9 }], active: "e3" } : s)) };
    const action = { type: "agentTab", tab: "e3", agent: "Claude Code" } as const;
    const after = reduce(seen, action);
    expect(after.space).toBe(seen.space);
    expect(after.spaces[0]?.active).toBe("e1");
    expect(after.spaces.find((s) => s.agent)?.tabs.map((t) => t.id)).toEqual(["e3"]);
    // Chrome is asked to show the person's tab; until it does, its showing the agent's doesn't move them.
    expect(after.engineWant).toBe("e1");
    const chrome = (shown: number) =>
      [1, 2, 3].map((id) => ({
        id,
        window: 1,
        title: `e${id}`,
        url: `https://e${id}.example/`,
        loading: false,
        back: false,
        forward: false,
        active: id === shown,
        favicon: "",
        progress: 1,
        crashed: "" as const,
        target: `T${id}`,
        audible: false,
        muted: false,
      }));
    const still = reduce(after, { type: "engineTabs", tabs: chrome(3) });
    expect(still.space).toBe(seen.space);
    expect(still.spaces[0]?.active).toBe("e1");
    expect(still.engineWant).toBe("e1");
    // The person's tab closed meanwhile: nothing to wait for, Chrome's shown tab is followed.
    const gone = reduce(still, { type: "engineTabs", tabs: chrome(3).filter((t) => t.id !== 1) });
    expect(gone.engineWant).toBeNull();
    const shown = reduce(still, { type: "engineTabs", tabs: chrome(1) });
    expect(shown.space).toBe(seen.space);
    expect(shown.engineWant).toBeNull();
    // After that, Chrome showing the agent's tab (switch_tab) goes there, as before.
    expect(reduce(shown, { type: "engineTabs", tabs: chrome(3) }).space).toBe(agentSpaceId("Claude Code"));
    // A tab the agent opened in the background moves without changing what the person sees.
    expect(placeAgentTab(base(), "e2", "Claude Code").engineWant ?? null).toBeNull();
  });

  test("Chrome's tabs a page in an agent's tab opens are the agent's", () => {
    const client: CdpClient = new CdpClient(() => {});
    const browser = new CdpBrowser(client);
    const popups: string[] = [];
    browser.onAgentPopup((t) => popups.push(`${t.id} ${t.agent}`));
    const created = (targetId: string, openerId?: string) =>
      client.receive(JSON.stringify({ method: "Target.targetCreated", params: { targetInfo: { targetId, type: "page", title: "", url: "https://a.test/", ...(openerId ? { openerId } : {}) } } }));
    created("A");
    const opened = browser.list()[0];
    if (opened) opened.agent = "claude-code";
    created("B", "A");
    created("C", "B");
    created("D");
    created("E", "D");
    expect(popups).toEqual(["t2 claude-code", "t3 claude-code"]);
    expect(browser.list().map((t) => t.agent)).toEqual(["claude-code", "claude-code", "claude-code", null, null]);
  });

  test("the hub hands such a tab to the shell under the agent's name", () => {
    const client: CdpClient = new CdpClient(() => {});
    const hub = new AgentHub({ browser: new CdpBrowser(client), grants: new Grants(null), logPath: null });
    const identity = { client: "claude-code", program: "/usr/bin/claude" };
    hub.connected(identity, { name: "claude-code", title: "Claude Code", version: "1" }, 1);
    const placed: string[] = [];
    hub.onAgentTab((t, agent) => placed.push(`${t.id} ${agent}`));
    const created = (targetId: string, openerId?: string) =>
      client.receive(JSON.stringify({ method: "Target.targetCreated", params: { targetInfo: { targetId, type: "page", title: "", url: "https://a.test/", ...(openerId ? { openerId } : {}) } } }));
    created("A");
    const first = hub.browser?.list()[0];
    if (first) first.agent = identityKey(identity);
    created("B", "A");
    expect(placed).toEqual(["t2 Claude Code"]);
    // Chrome restarted: the old one's tabs are no longer heard.
    hub.browser = null;
    created("C", "A");
    expect(placed).toEqual(["t2 Claude Code"]);
  });

  test("an agent's open pairs with Chrome's tab by its DevTools target, either heard first", () => {
    const p = new AgentTabPairer();
    expect(p.tabs([{ id: "e1", target: "T1" }])).toEqual([]);
    // The tab first, then the agent's open.
    expect(p.tabs([{ id: "e1", target: "T1" }, { id: "e2", target: "T2" }])).toEqual([]);
    expect(p.opened("T2", "Claude Code")).toEqual([{ tab: "e2", agent: "Claude Code" }]);
    // The open first, then the tab; a tab the person opened meanwhile isn't the agent's.
    expect(p.opened("T4", "Codex")).toEqual([]);
    expect(p.tabs([{ id: "e1", target: "T1" }, { id: "e2", target: "T2" }, { id: "e3", target: "T3" }])).toEqual([]);
    expect(p.tabs([{ id: "e1", target: "T1" }, { id: "e3", target: "T3" }, { id: "e4", target: "T4" }])).toEqual([{ tab: "e4", agent: "Codex" }]);
    // Paired once only; a tab without a target (an older Chrome) is nobody's.
    expect(p.tabs([{ id: "e4", target: "T4" }, { id: "e5", target: "" }])).toEqual([]);
  });
});

describe("the activity log", () => {
  const identity = { client: "claude-code", program: "/usr/bin/claude" };
  const client = { name: "claude-code", title: "Claude Code", version: "1" };

  test("lines read back as the sheet's rows: time, tool, site or detail, result", () => {
    const text = [
      '{"time":"2026-12-11T08:01:02.000Z","agent":"Claude Code","client":"c","program":null,"tool":"open_tab","site":"example.com","ok":true,"ms":5}',
      '{"time":"2026-12-11T08:01:03.000Z","agent":"Claude Code","client":"c","program":null,"tool":"click","site":"example.com","ok":false,"error":"No element 4."}',
      '{"time":"2026-12-11T08:01:04.000Z","agent":"Claude Code","client":"c","program":null,"event":"scope","scope":"inspect","answer":"allow"}',
      '{"time":"2026-12-11T08:01:05.000Z","agent":"Claude Code","client":"c","program":null,"event":"tookOver"}',
      '{"time":"2026-12-11T08:01:0',
    ].join("\n");
    const rows = parseActivity(text).map(activityRow);
    expect(rows.length).toBe(4);
    expect(rows[0]).toMatchObject({ what: "open_tab", detail: "example.com", result: "OK", tone: "ok" });
    expect(rows[1]).toMatchObject({ what: "click", detail: "No element 4.", result: "Refused", tone: "refused" });
    expect(rows[2]).toMatchObject({ what: "Asked for a scope", detail: "inspect", result: "Allowed", tone: "asked" });
    expect(rows[3]).toMatchObject({ what: "You took over", result: "", tone: "none" });
    expect(rows[0]?.time).toMatch(/^\d\d:\d\d:\d\d$/);
  });

  test("the hub gives an agent its own lines, newest first, from the file or kept in memory", () => {
    const path = join(mkdtempSync(join(tmpdir(), "toasti-activity-")), "agent-activity.jsonl");
    for (const logPath of [path, null]) {
      const hub = new AgentHub({ browser: null, grants: new Grants(null), logPath });
      const key = identityKey(identity);
      hub.connected(identity, client, 1);
      hub.connected({ client: "codex", program: null }, { name: "codex", version: "1" }, 1);
      hub.takeOver(key);
      const view = hub.snapshot().agents.find((a) => a.key === key);
      expect(view).toMatchObject({ stopped: true, tookOver: true });
      expect(hub.activity(key).map((r) => r.event)).toEqual(["tookOver", "connected"]);
      hub.resume(key);
      expect(hub.snapshot().agents.find((a) => a.key === key)).toMatchObject({ stopped: false, tookOver: false });
      expect(hub.activity(key)[0]?.event).toBe("resumed");
    }
    expect(readFileSync(path, "utf8").trim().split("\n").length).toBe(4);
  });
});
