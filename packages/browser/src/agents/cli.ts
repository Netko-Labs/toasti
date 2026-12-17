/**
 * `toasti <command>`: the running Toasti from a terminal or a script
 * (docs/agents.md, "The command line"). It speaks to the same socket as
 * `toasti mcp` (paths.ts), one call a run, and prints plain text.
 *
 * Toasti tells who runs it from the process tree (caller.ts). A person at a
 * terminal: `open` opens in front, in the Space shown, and nothing is asked;
 * other commands are about the page in front. An agent (Claude Code, Codex,
 * a script with no terminal) is itself, with its own grant, Space and tabs:
 * `open` opens a tab in its Space, and other commands use its last tab, never
 * the person's unless `--tab` names it. Every command but a person's `open`
 * runs one of the agents' tools (tools.ts), so it keeps their consent,
 * scopes and log: the first one asks in Toasti's window.
 *
 * Exit codes: 0 done, 1 Toasti couldn't or wasn't allowed, 2 a command it
 * doesn't know, 3 Toasti isn't running.
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { LineReader } from "../bridge/protocol.ts";
import { VERSION } from "../version.ts";
import { CLI_CLIENT, OPEN_METHOD } from "./mcp.ts";
import { agentsSocketPath } from "./paths.ts";
import type { ToolResult } from "./tools.ts";
import { SocketWriter } from "./writer.ts";

export const HELP = `toasti: the browser, from a terminal

  toasti open <address> [--background | --front]
                                         open a page in the running Toasti
  toasti tabs [--json]                   every tab: id, title, address
  toasti spaces                          your Spaces
  toasti show <tab>                      bring a tab to the front
  toasti close [--tab <tab>]             close a tab
  toasti back | forward | reload         move in the tab's history

  toasti read [--main] [--find <text>]   the page as text, its elements numbered
  toasti shot [-o <file>] [--full]       a picture of the page (a .png or .jpg)
  toasti click <number>                  click an element that read numbered
  toasti fill <number> <text>            replace a field's text
  toasti select <number> <option>        choose from a list
  toasti press <keys>                    "Return", "⇧Tab", "❖A"
  toasti scroll [up|down|top|bottom|<number>]
  toasti wait <text> [--gone] [--timeout <seconds>]

  toasti console [--level <level>]       the page's console
  toasti network [--failed]              the page's requests
  toasti eval <function>                 run "() => document.title" in the page

From a terminal, commands are about the page in front; --tab <tab> names another.
An agent (Claude Code, Codex, a script) is itself: its own tabs in its own Space,
never yours unless --tab names it, and Toasti asks you before its first command.`;

export type Plan =
  | { kind: "open"; url: string; background: boolean; front: boolean }
  | { kind: "tool"; tool: string; args: Record<string, unknown>; json?: boolean; file?: string | null }
  | { kind: "usage"; message: string };

const usage = (message: string): Plan => ({ kind: "usage", message });

/** An address as typed: this computer's own (`localhost:3000`) is http, as a browser's bar takes it. */
export function typedAddress(text: string): string {
  return /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])(:\d+)?([/?#]|$)/i.test(text) ? `http://${text}` : text;
}

/** Splits flags from words: `flags` names each one and whether a value follows it. */
function split(argv: string[], flags: Record<string, boolean>): { words: string[]; given: Map<string, string> } | string {
  const words: string[] = [];
  const given = new Map<string, string>();
  for (let i = 0; i < argv.length; i++) {
    const word = argv[i] as string;
    if (word === "--") {
      words.push(...argv.slice(i + 1));
      break;
    }
    if (!/^--?[a-z]/i.test(word)) {
      words.push(word);
      continue;
    }
    const takes = flags[word];
    if (takes === undefined) return `doesn't take ${word}`;
    if (!takes) given.set(word, "");
    else if (argv[i + 1] === undefined) return `needs a value after ${word}`;
    else given.set(word, argv[++i] as string);
  }
  return { words, given };
}

/** The flags each command takes, beside `--tab`. */
const FLAGS: Record<string, Record<string, boolean>> = {
  open: { "--background": false, "--front": false },
  tabs: { "--json": false },
  spaces: {},
  show: {},
  close: {},
  back: {},
  forward: {},
  reload: {},
  read: { "--main": false, "--find": true },
  shot: { "-o": true, "--full": false },
  click: {},
  fill: {},
  select: {},
  press: {},
  scroll: {},
  wait: { "--gone": false, "--timeout": true },
  console: { "--level": true },
  network: { "--failed": false },
  eval: {},
};
const TABLESS = new Set(["open", "tabs", "spaces", "show"]);
/** How many words each command takes: at least, at most. */
const WORDS: Record<string, [number, number]> = {
  open: [1, 1], show: [1, 1], click: [1, 1], fill: [2, 2], select: [2, 2], press: [1, Infinity], scroll: [0, 1], wait: [1, 1], eval: [1, 1],
};

/** What a command line asks for. */
export function plan(argv: string[]): Plan {
  const [command = "", ...rest] = argv;
  const flags = Object.hasOwn(FLAGS, command) ? FLAGS[command] : undefined;
  if (!flags) return usage(`toasti has no command ${JSON.stringify(command)}.`);
  const parts = split(rest, TABLESS.has(command) ? flags : { ...flags, "--tab": true });
  if (typeof parts === "string") return usage(`toasti ${command} ${parts}.`);
  const { words, given } = parts;
  const [least, most] = WORDS[command] ?? [0, 0];
  if (words.length < least) return usage(`toasti ${command} needs ${least === 1 ? "one thing more" : `${least} things`}.`);
  if (words.length > most) return usage(`toasti ${command} doesn't take ${JSON.stringify(words[most])}.${most ? " Put quotes round text with spaces." : ""}`);
  const first = words[0] ?? "";
  const tab = given.get("--tab");
  const tool = (name: string, args: Record<string, unknown> = {}, more: { json?: boolean; file?: string | null } = {}): Plan => ({
    kind: "tool",
    tool: name,
    args: { ...args, ...(tab === undefined ? {} : { tab }) },
    ...more,
  });
  const numbered = (name: string, args: Record<string, unknown> = {}): Plan =>
    /^\d+$/.test(first) ? tool(name, { ref: Number(first), ...args }) : usage(`toasti ${command} needs an element's number, from toasti read.`);

  switch (command) {
    case "open":
      if (given.has("--background") && given.has("--front")) return usage("toasti open takes --background or --front, not both.");
      return { kind: "open", url: typedAddress(first), background: given.has("--background"), front: given.has("--front") };
    case "tabs":
      return tool("list_tabs", {}, { json: given.has("--json") });
    case "spaces":
      return tool("list_browser_spaces");
    case "show":
      return tool("switch_tab", { tab: first });
    case "close":
      return tool("close_tab");
    case "back":
      return tool("go_back");
    case "forward":
      return tool("go_forward");
    case "reload":
      return tool("reload_tab");
    case "read": {
      const find = given.get("--find");
      if (find !== undefined && given.has("--main")) return usage("toasti read takes --main or --find, not both.");
      return tool("read_page", { max_chars: 100_000, ...(find !== undefined ? { mode: "find", text: find } : given.has("--main") ? { mode: "main" } : {}) });
    }
    case "shot": {
      const file = given.get("-o") ?? null;
      const format = file !== null && /\.jpe?g$/i.test(file) ? "jpeg" : "png";
      return tool("screenshot_tab", { format, ...(given.has("--full") ? { full_page: true } : {}) }, { file });
    }
    case "click":
      return numbered("click_element");
    case "fill":
      return numbered("fill_element", { text: words[1] });
    case "select":
      return numbered("select_option", { value: words[1] });
    case "press":
      return tool("press", { keys: words.join(" ") });
    case "scroll":
      if (/^\d+$/.test(first)) return tool("scroll_page", { ref: Number(first) });
      if (first && !["up", "down", "top", "bottom"].includes(first)) return usage("toasti scroll takes up, down, top, bottom or an element's number.");
      return tool("scroll_page", { direction: first || "down" });
    case "wait": {
      const seconds = given.get("--timeout");
      if (seconds !== undefined && !(Number(seconds) > 0)) return usage("toasti wait's --timeout is a number of seconds.");
      return tool("wait_for", { [given.has("--gone") ? "text_gone" : "text"]: first, ...(seconds === undefined ? {} : { timeout: Number(seconds) }) });
    }
    case "console": {
      const level = given.get("--level");
      return tool("list_console_messages", level === undefined ? {} : { level });
    }
    case "network":
      return tool("list_network_requests", given.has("--failed") ? { failed: true } : {});
    default:
      return tool("evaluate_script", { function: first });
  }
}

/** list_tabs' lines (`t3 "Title" https://… (front)`) as objects. */
export function tabsJson(text: string): { id: string; title: string; url: string; front: boolean }[] {
  return text.split("\n").flatMap((line) => {
    const match = /^(\S+) ("(?:[^"\\]|\\.)*") (\S*)(?: \(([^)]*)\))?$/.exec(line);
    if (!match) return [];
    return [{ id: match[1] as string, title: JSON.parse(match[2] as string), url: match[3] as string, front: (match[4] ?? "").split(", ").includes("front") }];
  });
}

/** read_page's answer without the marks it gives agents: the text, its head line, and where to go on. */
export function pageParts(text: string): { head: string; body: string; cursor: number | null; note: string | null } {
  const start = text.indexOf("\n<page-text>\n");
  const end = text.lastIndexOf("\n</page-text>");
  if (start === -1 || end < start) return { head: "", body: text, cursor: null, note: null };
  const tail = text.slice(end + "\n</page-text>".length).trim();
  const cursor = /^More: read_page with cursor (\d+)\./.exec(tail);
  const note = tail.slice(cursor?.[0].length ?? 0).trim();
  return {
    head: text.slice(0, start),
    body: text.slice(start + "\n<page-text>\n".length, Math.max(end, start + "\n<page-text>\n".length)),
    cursor: cursor ? Number(cursor[1]) : null,
    note: note ? "The page is longer than Toasti reads at once; --find looks through what it read." : null,
  };
}

/** One call to Toasti: a method and its params, answered. */
export type Request = (method: string, params: Record<string, unknown>) => Promise<{ result?: unknown; error?: { message: string } }>;

export interface CliIo {
  out(text: string): void;
  err(text: string): void;
  save(path: string, bytes: Uint8Array): void;
}

/** Runs a plan over `request`; the exit code. */
export async function run(asked: Exclude<Plan, { kind: "usage" }>, request: Request, io: CliIo): Promise<number> {
  const fail = (message: string): number => {
    io.err(`toasti: ${message}\n`);
    return 1;
  };
  if (asked.kind === "open") {
    const { result, error } = await request(OPEN_METHOD, { url: asked.url, background: asked.background, front: asked.front });
    if (error) return fail(error.message);
    // An agent's open says which tab it opened, for its next commands.
    const said = (result as { text?: unknown } | undefined)?.text;
    if (typeof said === "string") io.out(`${said}\n`);
    return 0;
  }
  const call = async (args: Record<string, unknown>): Promise<ToolResult> => {
    const { result, error } = await request("tools/call", { name: asked.tool, arguments: args });
    return error ? { content: [{ type: "text", text: error.message }], isError: true } : (result as ToolResult);
  };
  let args = asked.args;
  let body = "";
  for (;;) {
    const result = await call(args);
    const first = result.content[0];
    if (result.isError || !first) return fail(first?.type === "text" ? first.text : "no answer");
    if (first.type === "image") {
      const path = resolve(asked.file ?? `toasti-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.png`);
      try {
        io.save(path, Buffer.from(first.data, "base64"));
      } catch (error) {
        return fail(`couldn't save ${path}: ${error instanceof Error ? error.message : error}`);
      }
      io.out(`${path}\n`);
      return 0;
    }
    if (asked.tool === "wait_for") {
      const met = JSON.parse(first.text).met === true;
      return met ? 0 : fail("the time ran out.");
    }
    if (asked.tool !== "read_page") {
      io.out(asked.json ? `${JSON.stringify(tabsJson(first.text), null, 2)}\n` : `${first.text}\n`);
      return 0;
    }
    const page = pageParts(first.text);
    if (body === "" && page.head) io.err(`${page.head}\n`);
    body += page.body;
    if (page.cursor !== null) {
      args = { ...asked.args, cursor: page.cursor };
      continue;
    }
    io.out(`${body}\n`);
    if (page.note) io.err(`toasti: ${page.note}\n`);
    return 0;
  }
}

/** Joins the running Toasti; null when none answers. */
export async function connect(path: string): Promise<{ request: Request; close(): void } | null> {
  const reader = new LineReader();
  const decoder = new TextDecoder();
  const waiting = new Map<number, (message: { result?: unknown; error?: { message: string } }) => void>();
  let writer: SocketWriter | null = null;
  let next = 1;
  let closed = false;
  const lost = (): void => {
    closed = true;
    for (const answer of waiting.values()) answer({ error: { message: "Toasti quit before answering." } });
    waiting.clear();
  };
  const socket = await Bun.connect({
    unix: path,
    socket: {
      data(_socket, bytes) {
        for (const line of reader.push(decoder.decode(bytes, { stream: true }))) {
          const message = JSON.parse(line);
          waiting.get(message.id)?.(message);
          waiting.delete(message.id);
        }
      },
      drain: () => writer?.drain(),
      close: lost,
      error: lost,
    },
  }).catch(() => null);
  if (!socket) return null;
  const out = new SocketWriter(socket);
  writer = out;
  out.write(`${JSON.stringify({ toasti: "hello", cli: true, pid: process.pid, ppid: process.ppid })}\n`);
  return {
    request: (method, params) =>
      new Promise((answer) => {
        if (closed) return answer({ error: { message: "Toasti quit before answering." } });
        const id = next++;
        waiting.set(id, answer);
        out.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
      }),
    close: () => socket.end(),
  };
}

/** Runs the command line; the exit code. */
export async function main(argv: string[], io: CliIo, path = agentsSocketPath()): Promise<number> {
  const asked = plan(argv);
  if (asked.kind === "usage") {
    io.err(`toasti: ${asked.message} See toasti help.\n`);
    return 2;
  }
  const toasti = await connect(path);
  if (!toasti) {
    if (asked.kind !== "open") io.err("toasti: Toasti isn't running. Start it with toasti.\n");
    return 3;
  }
  // The first command waits for the person's answer in the window: say where to look.
  const hint = setTimeout(() => io.err("toasti: still waiting. If Toasti asks whether to allow this, answer in its window.\n"), 3000);
  try {
    if (asked.kind === "tool") await toasti.request("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: CLI_CLIENT, title: "Toasti's command line", version: VERSION } });
    return await run(asked, toasti.request, io);
  } finally {
    clearTimeout(hint);
    toasti.close();
  }
}

if (import.meta.main) {
  const argv = process.argv.slice(2);
  if (argv[0] === "help") console.log(HELP);
  else {
    process.exitCode = await main(argv, {
      out: (text) => process.stdout.write(text),
      err: (text) => process.stderr.write(text),
      save: (path, bytes) => writeFileSync(path, bytes),
    });
  }
}
