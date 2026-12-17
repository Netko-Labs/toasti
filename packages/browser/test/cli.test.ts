import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type CliIo, HELP, main, pageParts, plan, tabsJson, typedAddress } from "../src/agents/cli.ts";
import { Asker, Grants } from "../src/agents/consent.ts";
import { CLI_CLIENT, McpSession, OPEN_METHOD, toolList } from "../src/agents/mcp.ts";
import { AgentHub, serveAgents } from "../src/agents/server.ts";
import { argumentProblem, TOOLS } from "../src/agents/tools.ts";

const line = (text: string) => plan(text.split(" "));

describe("toasti's command line", () => {
  test("each command is one of the agents' tools, with arguments it takes", () => {
    const lines = [
      "tabs", "spaces", "show t1", "close", "close --tab t2", "back", "forward", "reload", "read", "read --main", "read --find rye",
      "shot", "shot -o a.jpg --full", "click 3", "fill 3 rye", "select 3 rye", "press Return", "press ⇧Tab Return", "scroll", "scroll top",
      "scroll 4", "wait rye", "wait rye --gone --timeout 3", "console --level error", "network --failed", "eval ()=>1",
    ];
    for (const text of lines) {
      const asked = line(text);
      if (asked.kind !== "tool") throw new Error(`${text}: ${JSON.stringify(asked)}`);
      expect(TOOLS.map((tool) => tool.name)).toContain(asked.tool);
      expect(argumentProblem(asked.tool, asked.args)).toBeNull();
      expect(HELP).toContain(text.split(" ")[0] as string);
    }
  });

  test("words, flags and numbers are read as written", () => {
    expect(plan(["fill", "3", "two words", "--tab", "t2"])).toEqual({ kind: "tool", tool: "fill_element", args: { ref: 3, text: "two words", tab: "t2" } });
    expect(plan(["fill", "3", "--", "--dashes"])).toMatchObject({ args: { text: "--dashes" } });
    expect(plan(["shot", "-o", "a.jpeg"])).toMatchObject({ args: { format: "jpeg" }, file: "a.jpeg" });
    expect(line("open localhost:3000")).toEqual({ kind: "open", url: "http://localhost:3000", background: false });
    expect(typedAddress("localhost.example.com")).toBe("localhost.example.com");
  });

  test("what it can't read is said, not guessed", () => {
    for (const text of ["", "toString", "open", "click", "click two", "fill 3", "fill 3 two words", "read --all", "close t2", "scroll left", "wait a --timeout no", "read --find"])
      expect(line(text).kind).toBe("usage");
  });

  test("tabs as JSON, a title's quotes and brackets kept", () => {
    expect(tabsJson('t1 "A \\"loaf\\" (new)" https://a.example/ (front)\nt2 "B" https://b.example/')).toEqual([
      { id: "t1", title: 'A "loaf" (new)', url: "https://a.example/", front: true },
      { id: "t2", title: "B", url: "https://b.example/", front: false },
    ]);
  });

  test("a page's parts, without the agents' marks", () => {
    expect(pageParts('t1 "A" https://a/\n<page-text>\none\n\n</page-text>\nMore: read_page with cursor 12.')).toEqual({ head: 't1 "A" https://a/', body: "one\n", cursor: 12, note: null });
    expect(pageParts("plain").body).toBe("plain");
  });
});

describe("the command line and a running Toasti", () => {
  const stops: (() => void)[] = [];
  afterEach(() => {
    for (const stop of stops.splice(0)) stop();
  });
  const start = async (asker = new Asker(50)) => {
    const path = join(mkdtempSync(join(tmpdir(), "toasti-cli-")), "run", "agents.sock");
    const hub = new AgentHub({ browser: null, grants: new Grants(null), logPath: null, asker });
    const server = await serveAgents(hub, path);
    stops.push(() => server?.stop());
    const said = { out: "", err: "" };
    const io: CliIo = { out: (t) => void (said.out += t), err: (t) => void (said.err += t), save() {} };
    return { path, hub, said, io };
  };

  test("open reaches the shell with nobody asked; other schemes are refused", async () => {
    const { path, hub, said, io } = await start();
    expect(await main(["open", "example.com"], io, path)).toBe(1);
    expect(said.err).toContain("window isn't up");
    const opened: unknown[] = [];
    hub.open = (url, background) => opened.push([url, background]);
    expect(await main(["open", "example.com"], io, path)).toBe(0);
    expect(await main(["open", "localhost:3000", "--background"], io, path)).toBe(0);
    expect(opened).toEqual([["https://example.com", false], ["http://localhost:3000", true]]);
    expect(await main(["open", "javascript:alert(1)"], io, path)).toBe(1);
    expect(opened).toHaveLength(2);
    expect(hub.asker.pending()).toEqual([]);
  });

  test("the other commands wait for the person's consent", async () => {
    const { path, hub, said, io } = await start();
    hub.browser = { onAgentPopup: () => () => {}, list: () => [], refresh: async () => {} } as never;
    let asked = "";
    hub.asker.onChange((asks) => {
      if (asks[0]) asked = asks[0].name;
    });
    expect(await main(["tabs"], io, path)).toBe(1);
    expect(asked).toBe("Toasti's command line");
    expect(said.err).toContain("Not allowed yet");
    hub.asker.onChange((asks) => asks[0] && queueMicrotask(() => hub.answer((asks[0] as { id: number }).id, "session")));
    const front = { list: () => [{ id: "t1", targetId: "T", title: "A", url: "https://a.example/", agent: null }], refresh: async () => {}, front: async () => null, collect: async () => {}, onAgentPopup: () => () => {} };
    hub.browser = front as never;
    expect(await main(["tabs", "--json"], io, path)).toBe(0);
    expect(JSON.parse(said.out)).toEqual([{ id: "t1", title: "A", url: "https://a.example/", front: false }]);
  });

  test("with no Toasti, the exit code is 3", async () => {
    const { io, said } = await start();
    expect(await main(["tabs"], io, "/nonexistent/agents.sock")).toBe(3);
    expect(said.err).toContain("isn't running");
  });

  test("agents aren't offered toasti/open, and are refused it", async () => {
    expect(JSON.stringify(toolList())).not.toContain(OPEN_METHOD);
    const ask = async (name: string | null) => {
      const opened: string[] = [];
      const lines: string[] = [];
      const session = new McpSession({ callTool: async () => ({ content: [] }), open: (url) => (opened.push(url), null) }, (l) => lines.push(l));
      if (name) await session.receive(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { clientInfo: { name } } }));
      await session.receive(JSON.stringify({ jsonrpc: "2.0", id: 2, method: OPEN_METHOD, params: { url: "https://a.example/" } }));
      return { opened, error: JSON.parse(lines.at(-1) as string).error?.code };
    };
    expect(await ask("claude-code")).toEqual({ opened: [], error: -32601 });
    expect(await ask(null)).toEqual({ opened: [], error: -32601 });
    expect(await ask(CLI_CLIENT)).toEqual({ opened: ["https://a.example/"], error: undefined });
  });
});
