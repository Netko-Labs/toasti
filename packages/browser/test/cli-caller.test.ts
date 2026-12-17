import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Caller, findCaller, type ProcessInfo, procProcess } from "../src/agents/caller.ts";
import { type CliIo, main } from "../src/agents/cli.ts";
import { Asker, Grants } from "../src/agents/consent.ts";
import { CLI_CLIENT } from "../src/agents/mcp.ts";
import { AgentHub, serveAgents } from "../src/agents/server.ts";

/** A process table: each line `pid ppid exe argv… [fg]`. */
function table(rows: [number, number, string, string[], boolean?][]) {
  const byPid = new Map<number, ProcessInfo>(rows.map(([pid, ppid, exe, argv, foreground]) => [pid, { pid, ppid, exe, argv, foreground: foreground === true }]));
  return (pid: number) => byPid.get(pid) ?? null;
}

describe("who runs the command line", () => {
  test("an agent above the shell is that agent, named, by a path that outlives its updates", () => {
    const read = table([
      [10, 1, "/usr/bin/kitty", ["kitty"]],
      [20, 10, "/home/a/.local/share/claude/versions/2.1.3", ["/home/a/.local/bin/claude", "--resume"]],
      [30, 20, "/usr/bin/zsh", ["/bin/zsh", "-c", "toasti click 3"]],
      [40, 30, "/usr/bin/bun", ["bun", "cli.ts", "click", "3"]],
    ]);
    expect(findCaller({ pid: 40, ppid: 30 }, read)).toEqual({ kind: "agent", id: "claude-code", name: "Claude Code", program: "/home/a/.local/bin/claude" });
  });

  test("a known agent wins over a terminal it gave the command (Codex's pty)", () => {
    const read = table([
      [20, 1, "/usr/local/bin/codex", ["codex"]],
      [30, 20, "/usr/bin/bash", ["bash", "-lc", "toasti read"], true],
      [40, 30, "/usr/bin/bun", ["bun"], true],
    ]);
    expect(findCaller({ pid: 40, ppid: 30 }, read)).toMatchObject({ kind: "agent", name: "Codex" });
  });

  test("node and bun agents are known by their script", () => {
    const read = table([
      [20, 1, "/usr/bin/node", ["node", "/usr/lib/node_modules/@google/gemini-cli/dist/index.js"]],
      [40, 20, "/usr/bin/bun", ["bun"]],
    ]);
    expect(findCaller({ pid: 40, ppid: 20 }, read)).toMatchObject({ kind: "agent", id: "gemini", name: "Gemini" });
  });

  test("a person at a terminal keeps today's identity: their shell", () => {
    const read = table([
      [10, 1, "/usr/bin/kitty", ["kitty"]],
      [30, 10, "/usr/bin/zsh", ["-zsh"], true],
      [40, 30, "/usr/bin/bun", ["bun"], true],
    ]);
    expect(findCaller({ pid: 40, ppid: 30 }, read)).toEqual({ kind: "person", program: "/usr/bin/zsh" });
  });

  test("a program with no terminal is an agent, named after the first program above the shells", () => {
    const read = table([
      [10, 1, "/usr/sbin/crond", ["/usr/sbin/crond", "-n"]],
      [20, 10, "/usr/bin/sh", ["sh", "-c", "timeout 9 toasti tabs"]],
      [25, 20, "/usr/bin/timeout", ["timeout", "9", "toasti", "tabs"]],
      [40, 25, "/usr/bin/bun", ["bun"]],
    ]);
    expect(findCaller({ pid: 40, ppid: 25 }, read)).toEqual({ kind: "agent", id: "crond", name: "Crond", program: "/usr/sbin/crond" });
  });

  test("a parent that isn't the parent, or a tree it can't read, is a program it couldn't name", () => {
    const read = table([
      [30, 1, "/usr/bin/zsh", ["zsh"], true],
      [40, 30, "/usr/bin/bun", ["bun"], true],
    ]);
    expect(findCaller({ pid: 40, ppid: 31 }, read)).toMatchObject({ kind: "agent", id: "unknown" });
    expect(findCaller({ pid: 40, ppid: 30 }, () => null)).toMatchObject({ kind: "agent", id: "unknown" });
    expect(findCaller({}, read)).toMatchObject({ kind: "agent", id: "unknown" });
  });

  test("/proc is read past a name with brackets and spaces; the foreground is the terminal's group", () => {
    const root = mkdtempSync(join(tmpdir(), "toasti-proc-"));
    const at = (pid: number, stat: string, argv: string[], exe: string) => {
      mkdirSync(join(root, String(pid)));
      writeFileSync(join(root, String(pid), "stat"), stat);
      writeFileSync(join(root, String(pid), "cmdline"), `${argv.join("\0")}\0`);
      symlinkSync(exe, join(root, String(pid), "exe"));
    };
    at(7, "7 (a) b (c) S 3 7 7 34817 7 4194304", ["zsh"], "/usr/bin/zsh");
    at(8, "8 (bun) S 7 8 7 0 -1 4194304", ["bun", "x"], "/usr/bin/bun");
    expect(procProcess(7, root)).toEqual({ pid: 7, ppid: 3, exe: "/usr/bin/zsh", argv: ["zsh"], foreground: true });
    expect(procProcess(8, root)).toMatchObject({ ppid: 7, foreground: false });
    expect(procProcess(9, root)).toBeNull();
  });
});

describe("an agent on the command line is itself", () => {
  const stops: (() => void)[] = [];
  afterEach(() => {
    for (const stop of stops.splice(0)) stop();
  });

  const tabs = [
    { id: "t1", targetId: "T1", title: "Person's", url: "https://person.example/", agent: null as string | null, since: 1 },
  ];
  const fakeBrowser = () => {
    const list = tabs.map((t) => ({ ...t }));
    let next = 2;
    return {
      list: () => list,
      refresh: async () => {},
      front: async () => list[0] ?? null,
      collect: async () => {},
      onAgentPopup: () => () => {},
      tab: (id: string) => {
        const t = list.find((x) => x.id === id);
        if (!t) throw new Error(`No tab ${id}`);
        return t;
      },
      open: async (url: string, agent: string | null, created?: (t: unknown) => void) => {
        const t = { id: `t${next}`, targetId: `T${next++}`, title: "New", url, agent, since: next };
        list.push(t);
        created?.(t);
        return t;
      },
      title: async (t: { title: string; url: string }) => ({ title: t.title, url: t.url }),
      activate: async () => {},
    };
  };

  const start = async (caller: Caller, grants = new Grants(null)) => {
    const path = join(mkdtempSync(join(tmpdir(), "toasti-caller-")), "run", "agents.sock");
    const hub = new AgentHub({ browser: fakeBrowser() as never, grants, logPath: null, asker: new Asker(2000) });
    const server = await serveAgents(hub, path, { caller: () => caller });
    stops.push(() => server?.stop());
    const said = { out: "", err: "" };
    const io: CliIo = { out: (t) => void (said.out += t), err: (t) => void (said.err += t), save() {} };
    return { path, hub, said, io };
  };
  const claude: Caller = { kind: "agent", id: "claude-code", name: "Claude Code", program: "/home/a/.local/bin/claude" };

  test("a shell's old grant doesn't cover an agent under it: the agent is asked for, by name", async () => {
    const grants = new Grants(null);
    grants.answer({ client: CLI_CLIENT, program: "/bin/zsh" }, "allow");
    const { path, hub, io } = await start(claude, grants);
    const asked: string[] = [];
    hub.asker.onChange((asks) => {
      const ask = asks[0];
      if (!ask) return;
      asked.push(`${ask.name} ${ask.identity.client} ${ask.identity.program}`);
      queueMicrotask(() => hub.answer(ask.id, "session"));
    });
    await main(["tabs"], io, path);
    expect(asked).toEqual(["Claude Code toasti-cli:claude-code /home/a/.local/bin/claude"]);
  });

  test("never the person's tab: a command with no tab of its own is refused; open makes one in its Space", async () => {
    const { path, hub, said, io } = await start(claude);
    hub.asker.onChange((asks) => asks[0] && queueMicrotask(() => hub.answer((asks[0] as { id: number }).id, "session")));
    const placed: string[] = [];
    hub.onAgentTab((tab, agent) => placed.push(`${tab.id} ${agent}`));
    expect(await main(["back"], io, path)).toBe(1);
    expect(said.err).toContain("no tab of your own");
    expect(await main(["open", "example.com"], io, path)).toBe(0);
    expect(said.out).toContain("Opened t2 in your Space");
    expect(placed).toEqual(["t2 Claude Code"]);
    // Its next command is about its own tab, kept between runs as MCP keeps it.
    said.out = "";
    expect(await main(["tabs"], io, path)).toBe(0);
    expect(said.out).toContain("t2");
    const opened: unknown[] = [];
    hub.open = (url) => opened.push(url);
    expect(opened).toEqual([]);
  });

  test("a person's open stays theirs: in front, nobody asked", async () => {
    const { path, hub, io } = await start({ kind: "person", program: "/bin/zsh" });
    const opened: unknown[] = [];
    hub.open = (url, background) => opened.push([url, background]);
    expect(await main(["open", "example.com"], io, path)).toBe(0);
    expect(opened).toEqual([["https://example.com", false]]);
    expect(hub.asker.pending()).toEqual([]);
  });
});
