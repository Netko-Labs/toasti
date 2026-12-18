import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type CliIo, COMMANDS, commandHelp, HELP, main, plan, typedAddress } from "../src/agents/cli.ts";
import { Refusal } from "../src/agents/browser.ts";
import { Asker, Grants } from "../src/agents/consent.ts";
import { CLI_CLIENT, OPEN_METHOD, toolList } from "../src/agents/mcp.ts";
import { Proxy } from "../src/agents/proxy.ts";
import { AgentHub, serveAgents } from "../src/agents/server.ts";
import { argumentProblem, TOOLS } from "../src/agents/tools.ts";

const line = (text: string) => plan(text.split(" "));
/** A line as a shell splits it: quoted parts stay whole. */
const words = (text: string): string[] => [...text.matchAll(/'([^']*)'|(\S+)/g)].map((m) => (m[1] ?? m[2]) as string);

describe("toasti's command line", () => {
  test("every tool, every argument and every choice is reachable, as the tool takes it", () => {
    const reached = new Map<string, Set<string>>();
    for (const command of COMMANDS) {
      expect(HELP).toContain(command.name);
      expect(commandHelp(command)).toContain(`toasti ${command.name}`);
      for (const example of command.examples) {
        const asked = plan(words(example));
        if (command.tool === null) {
          expect(asked.kind).toBe("open");
          continue;
        }
        if (asked.kind !== "tool") throw new Error(`${example}: ${JSON.stringify(asked)}`);
        expect(asked.tool).toBe(command.tool);
        expect(argumentProblem(asked.tool, asked.args)).toBeNull();
        const tool = TOOLS.find((t) => t.name === asked.tool);
        const got = reached.get(asked.tool) ?? new Set<string>();
        for (const [key, value] of Object.entries(asked.args)) {
          got.add(key);
          const schema = tool?.inputSchema.properties[key] as { enum?: string[] } | undefined;
          if (schema?.enum) got.add(`${key}=${value}`);
        }
        reached.set(asked.tool, got);
      }
    }
    for (const tool of TOOLS) {
      const want = Object.entries(tool.inputSchema.properties).flatMap(([key, schema]) => [key, ...((schema as { enum?: string[] }).enum ?? []).map((v) => `${key}=${v}`)]);
      // read's mode "all" is also its default; text_gone is wait --gone's.
      const got = reached.get(tool.name) ?? new Set();
      if (tool.name === "wait_for") got.add("text_gone");
      expect({ tool: tool.name, missing: want.filter((key) => !got.has(key)) }).toEqual({ tool: tool.name, missing: [] });
    }
  });

  test("words, flags and numbers are read as written", () => {
    expect(plan(["fill", "3", "two words", "--tab", "t2"])).toEqual({ kind: "tool", tool: "fill_element", args: { ref: 3, text: "two words", tab: "t2" }, json: false });
    expect(plan(["fill", "3", "--", "--dashes"])).toMatchObject({ args: { text: "--dashes" } });
    expect(plan(["fill", "3", "-"])).toMatchObject({ args: { ref: 3 }, stdin: "text" });
    expect(plan(["wait", "-", "--gone"])).toMatchObject({ stdin: "text_gone" });
    expect(plan(["wait", "rye", "--gone"])).toMatchObject({ args: { text_gone: "rye" } });
    expect(plan(["shot", "-o", "a.jpeg"])).toMatchObject({ args: { format: "jpeg" }, file: "a.jpeg" });
    expect(plan(["read", "--cursor", "12"])).toMatchObject({ args: { cursor: 12 }, part: true });
    expect(plan(["read"])).toMatchObject({ args: { max_chars: 100_000 } });
    expect(plan(["eval", "(a) => a", "--args", '[1,"b"]'])).toMatchObject({ args: { args: [1, "b"] } });
    expect(plan(["scroll", "4", "up"])).toMatchObject({ args: { ref: 4, direction: "up" } });
    expect(plan(["tabs", "--json"])).toMatchObject({ json: true });
    expect(line("open localhost:3000")).toEqual({ kind: "open", url: "http://localhost:3000", background: false, front: false, json: false });
    expect(typedAddress("localhost.example.com")).toBe("localhost.example.com");
    expect(plan(["click", "--help"])).toMatchObject({ kind: "help" });
    expect(plan(["help", "read"])).toMatchObject({ kind: "help", text: expect.stringContaining("--cursor") });
  });

  test("what it can't read is said, not guessed", () => {
    for (const text of [
      "", "toString", "open", "click", "click two", "fill 3", "fill 3 two words", "close t2", "scroll left", "wait a --timeout no", "read --find",
      "read --main --find a", "open a --front --background", "eval f --args nope", "read --cursor x", "tabs --tab t1", "show t1 --tab t2", "click 3 --tab t1 --tab t2",
    ])
      expect(line(text).kind).toBe("usage");
  });
});

describe("the command line and a running Toasti", () => {
  const stops: (() => void)[] = [];
  afterEach(() => {
    for (const stop of stops.splice(0)) stop();
  });
  // A person at a terminal (agents/caller.ts): the test itself may run under an agent.
  const start = async (asker = new Asker(50)) => {
    const path = join(mkdtempSync(join(tmpdir(), "toasti-cli-")), "run", "agents.sock");
    const hub = new AgentHub({ browser: null, grants: new Grants(null), logPath: null, asker });
    const server = await serveAgents(hub, path, { caller: () => ({ kind: "person", program: "/bin/zsh" }) });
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
    const front = {
      list: () => [{ id: "t1", targetId: "T", title: "A", url: "https://a.example/", agent: null }],
      tab: (id: string) => {
        throw new Refusal(`No tab ${JSON.stringify(id)}; list_tabs names them.`, "no_tab");
      },
      refresh: async () => {},
      front: async () => null,
      collect: async () => {},
      onAgentPopup: () => () => {},
    };
    hub.browser = front as never;
    expect(await main(["tabs", "--json"], io, path)).toBe(0);
    expect(JSON.parse(said.out)).toEqual({ tabs: [{ id: "t1", title: "A", url: "https://a.example/", yours: false, front: false }] });
    // An error is one JSON line with a stable code.
    said.err = "";
    expect(await main(["show", "t9", "--json"], io, path)).toBe(1);
    expect(JSON.parse(said.err)).toEqual({ error: { code: "no_tab", message: 'No tab "t9"; list_tabs names them.' } });
    said.err = "";
    expect(await main(["click", "x", "--json"], io, path)).toBe(2);
    expect(JSON.parse(said.err).error.code).toBe("usage");
  });

  test("- reads a long value from stdin, without the pipe's last newline", async () => {
    const { path, hub, io } = await start();
    const calls: unknown[] = [];
    hub.call = async (_identity, _client, name, args) => {
      calls.push([name, args]);
      return { content: [{ type: "text", text: "done" }], structuredContent: { tab: "t1" } };
    };
    expect(await main(["fill", "3", "-"], io, path, async () => "a long\ntext\n")).toBe(0);
    expect(calls).toEqual([["fill_element", { ref: 3, text: "a long\ntext" }]]);
  });

  test("with no Toasti, the exit code is 3", async () => {
    const { io, said } = await start();
    expect(await main(["tabs"], io, "/nonexistent/agents.sock")).toBe(3);
    expect(said.err).toContain("isn't running");
  });

  test("agents aren't offered toasti/open, and are refused it", async () => {
    expect(JSON.stringify(toolList())).not.toContain(OPEN_METHOD);
    const { path, hub } = await start();
    const opened: string[] = [];
    hub.open = (url) => opened.push(url);
    const lines: string[] = [];
    const proxy = new Proxy({
      out: (l) => lines.push(l),
      path,
      hello: { pid: process.pid, ppid: process.ppid },
      connect: async (at, onData, onClose) => {
        const socket = await Bun.connect({ unix: at, socket: { data: (_s, bytes) => onData(new TextDecoder().decode(bytes)), close: onClose } });
        stops.push(() => socket.end());
        return { write: (text) => socket.write(text), end: () => socket.end() };
      },
    });
    await proxy.connect();
    // Even under the command line's name.
    await proxy.fromAgent(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { clientInfo: { name: CLI_CLIENT } } }));
    await proxy.fromAgent(JSON.stringify({ jsonrpc: "2.0", id: 2, method: OPEN_METHOD, params: { url: "https://a.example/" } }));
    for (let i = 0; i < 100 && lines.length < 2; i++) await Bun.sleep(5);
    expect(JSON.parse(lines[1] as string).error.code).toBe(-32601);
    expect(opened).toEqual([]);
    expect(hub.snapshot().agents.map((agent) => agent.key.split("\n")[0])).toEqual(["unknown agent"]);
  });
});
