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
import { compile, scriptApi, StepError } from "./cli-script.ts";
import { CLI_CLIENT, OPEN_METHOD } from "./mcp.ts";
import { agentsSocketPath } from "./paths.ts";
import { TOOLS, type ToolResult } from "./tools.ts";
import { SocketWriter } from "./writer.ts";

/** What a word or a flag's value becomes: arguments for the tool, or what's wrong with it. */
type To = (value: string) => Record<string, unknown> | string;

interface Word {
  name: string;
  to: To;
  optional?: boolean;
  /** Takes the rest of the words, joined by spaces. */
  rest?: boolean;
  /** `-` reads it from stdin (long text: `fill 3 -`). */
  stdin?: string;
}

interface Flag {
  name: string;
  /** What follows it, when it takes a value. */
  value?: string;
  to: To;
  help: string;
}

export interface Command {
  name: string;
  /** The tool it runs; null for `open`, which is Toasti's own method. */
  tool: string | null;
  summary: string;
  words: Word[];
  flags: Flag[];
  /** Lines that use every argument it maps (the parity test plans them all). */
  examples: string[];
}

const set =
  (args: Record<string, unknown>): To =>
  () =>
    args;
const string =
  (key: string): To =>
  (value) => ({ [key]: value });
const integer =
  (key: string, what = "a whole number"): To =>
  (value) =>
    /^-?\d+$/.test(value) ? { [key]: Number(value) } : `${key.replace("_", " ")} must be ${what}`;
const number =
  (key: string): To =>
  (value) =>
    value.trim() !== "" && Number.isFinite(Number(value)) ? { [key]: Number(value) } : `${key} must be a number`;
const ref = integer("ref", "an element's number, from toasti read");
const json =
  (key: string): To =>
  (value) => {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? { [key]: parsed } : `${key} must be a JSON array, like '[1, "two"]'`;
    } catch {
      return `${key} must be a JSON array, like '[1, "two"]'`;
    }
  };
const directions = ["up", "down", "top", "bottom"];

/** Every command, each one of the agents' tools (`open` aside), with every argument the tool takes. */
export const COMMANDS: Command[] = [
  {
    name: "open",
    tool: null,
    summary: "open a page: yours in front; an agent's in its own Space (--front shows it)",
    words: [{ name: "address", to: (value) => ({ url: typedAddress(value) }) }],
    flags: [
      { name: "--background", to: set({ background: true }), help: "leave what shows in front" },
      { name: "--front", to: set({ front: true }), help: "an agent's: show the page once it opened" },
    ],
    examples: ["open example.com", "open localhost:3000 --background"],
  },
  {
    name: "go",
    tool: "open_url",
    summary: "open an address in a tab: --tab's, else the page in front (an agent's: its own tab)",
    words: [{ name: "address", to: (value) => ({ url: typedAddress(value) }) }],
    flags: [],
    examples: ["go example.com --tab t2"],
  },
  { name: "new", tool: "new_tab", summary: "a tab of the command's own, in its Space, in the background", words: [{ name: "address", optional: true, to: (value) => ({ url: typedAddress(value) }) }], flags: [], examples: ["new example.com"] },
  { name: "tabs", tool: "list_tabs", summary: "every tab: id, title, address", words: [], flags: [], examples: ["tabs --json"] },
  { name: "spaces", tool: "list_browser_spaces", summary: "your Spaces", words: [], flags: [], examples: ["spaces"] },
  { name: "show", tool: "switch_tab", summary: "bring a tab to the front", words: [{ name: "tab", to: string("tab") }], flags: [], examples: ["show t1"] },
  { name: "close", tool: "close_tab", summary: "close a tab", words: [], flags: [], examples: ["close --tab t2"] },
  { name: "back", tool: "go_back", summary: "go back in the tab's history", words: [], flags: [], examples: ["back --tab t2"] },
  { name: "forward", tool: "go_forward", summary: "go forward in the tab's history", words: [], flags: [], examples: ["forward --tab t2"] },
  { name: "reload", tool: "reload_tab", summary: "reload the tab", words: [], flags: [], examples: ["reload --tab t2"] },
  {
    name: "read",
    tool: "read_page",
    summary: "the page as text, its elements numbered",
    words: [],
    flags: [
      { name: "--main", to: set({ mode: "main" }), help: "leave out menus and footers" },
      { name: "--find", value: "text", to: (value) => ({ mode: "find", text: value }), help: "only the lines around this text" },
      { name: "--mode", value: "all|main|find", to: string("mode"), help: "the reader's mode (find needs --text)" },
      { name: "--text", value: "text", to: string("text"), help: "for --mode find: the text" },
      { name: "--cursor", value: "n", to: integer("cursor"), help: "one part, from here (a read's last line says where the next starts)" },
      { name: "--max-chars", value: "n", to: integer("max_chars"), help: "one part, at most this long (1000 to 100000)" },
      { name: "--all", to: set({ all: true }), help: "scroll through a long or lazily loaded list first, reading it whole; the page stays where it was" },
    ],
    examples: ["read", "read --main", "read --find rye --tab t2", "read --mode all --cursor 10 --max-chars 2000", "read --mode find --text rye --all"],
  },
  {
    name: "shot",
    tool: "screenshot_tab",
    summary: "a picture of the page, saved to a file",
    words: [],
    flags: [
      { name: "-o", value: "file", to: (value) => ({ file: value, ...(/\.jpe?g$/i.test(value) ? { format: "jpeg" } : {}) }), help: "where (a .jpg is a JPEG)" },
      { name: "--full", to: set({ full_page: true }), help: "the whole page, not only what shows" },
      { name: "--format", value: "png|jpeg", to: string("format"), help: "the picture's format" },
    ],
    examples: ["shot -o a.jpg --full --tab t2", "shot --format png", "shot --format jpeg"],
  },
  { name: "click", tool: "click_element", summary: "click an element that read numbered", words: [{ name: "number", to: ref }], flags: [], examples: ["click 3 --tab t2"] },
  {
    name: "fill",
    tool: "fill_element",
    summary: "replace a field's text (- reads it from stdin)",
    words: [{ name: "number", to: ref }, { name: "text", to: string("text"), stdin: "text" }],
    flags: [],
    examples: ["fill 3 rye --tab t2"],
  },
  {
    name: "select",
    tool: "select_option",
    summary: "choose from a list, by value or label (- reads stdin)",
    words: [{ name: "number", to: ref }, { name: "option", to: string("value"), stdin: "value" }],
    flags: [],
    examples: ["select 3 rye --tab t2"],
  },
  { name: "press", tool: "press", summary: 'press keys: "Return", "⇧Tab", "❖A"', words: [{ name: "keys", rest: true, to: string("keys"), stdin: "keys" }], flags: [], examples: ["press ⇧Tab Return --tab t2"] },
  {
    name: "scroll",
    tool: "scroll_page",
    summary: "scroll up, down, top or bottom, or bring an element into view",
    words: [
      {
        name: "up|down|top|bottom|number",
        optional: true,
        rest: true,
        to: (value) => {
          const args: Record<string, unknown> = {};
          for (const word of value.split(" ")) {
            if (/^\d+$/.test(word) && args.ref === undefined) args.ref = Number(word);
            else if (directions.includes(word) && args.direction === undefined) args.direction = word;
            else return "toasti scroll takes up, down, top, bottom and an element's number";
          }
          return args;
        },
      },
    ],
    flags: [{ name: "--pages", value: "n", to: number("pages"), help: "how far, in screens (default 1)" }],
    examples: ["scroll", "scroll top", "scroll 4 up --tab t2", "scroll bottom --pages 2", "scroll down"],
  },
  {
    name: "wait",
    tool: "wait_for",
    summary: "wait for text to show (or, --gone, to go)",
    words: [{ name: "text", to: string("text"), stdin: "text" }],
    flags: [
      { name: "--gone", to: set({}), help: "wait for it to go" },
      { name: "--timeout", value: "seconds", to: (value) => (Number(value) > 0 ? { timeout: Number(value) } : "toasti wait's --timeout is a number of seconds"), help: "at most this long (default 10, at most 60)" },
    ],
    examples: ["wait rye --timeout 3 --tab t2", "wait rye --gone"],
  },
  {
    name: "console",
    tool: "list_console_messages",
    summary: "the page's console",
    words: [],
    flags: [
      { name: "--level", value: "level", to: string("level"), help: "error, warning, info, log or debug" },
      { name: "--text", value: "text", to: string("text"), help: "only messages with this text" },
      { name: "--limit", value: "n", to: integer("limit"), help: "the newest this many (default 100)" },
    ],
    examples: ["console --level error --text rye --limit 5 --tab t2", "console --level warning", "console --level info", "console --level log", "console --level debug"],
  },
  {
    name: "network",
    tool: "list_network_requests",
    summary: "the page's requests",
    words: [],
    flags: [
      { name: "--failed", to: set({ failed: true }), help: "only failed ones" },
      { name: "--type", value: "type", to: string("type"), help: "Document, Script, XHR, Fetch, Image…" },
      { name: "--text", value: "text", to: string("text"), help: "only addresses with this text" },
      { name: "--limit", value: "n", to: integer("limit"), help: "the newest this many (default 100)" },
    ],
    examples: ["network --failed --type Fetch --text api --limit 5 --tab t2"],
  },
  {
    name: "eval",
    tool: "evaluate_script",
    summary: 'run "() => document.title" in the page (- reads it from stdin)',
    words: [{ name: "function", to: string("function"), stdin: "function" }],
    flags: [
      { name: "--args", value: "json", to: json("args"), help: "the function's arguments, a JSON array" },
      { name: "--world", value: "isolated|page", to: string("world"), help: "isolated (the default) sees the DOM; page runs among the page's scripts" },
    ],
    examples: ["eval '(a) => a' --args '[1]' --world page --tab t2", "eval '() => 1' --world isolated"],
  },
];

const byName = new Map(COMMANDS.map((command) => [command.name, command]));

const TAB_FLAG: Flag = { name: "--tab", value: "tab", to: string("tab"), help: "a tab's id from toasti tabs, not the page in front (an agent's: not its own tab)" };
const JSON_FLAG: Flag = { name: "--json", to: set({}), help: "the answer as JSON; an error as one JSON line on stderr" };

/** The flags a command takes: its own, --tab when its tool takes a tab, and --json. */
function flagsOf(command: Command): Flag[] {
  const tool = command.tool === null ? undefined : TOOLS.find((t) => t.name === command.tool);
  const takesTab = tool !== undefined && "tab" in tool.inputSchema.properties && !command.words.some((word) => word.name === "tab");
  return [...command.flags, ...(takesTab ? [TAB_FLAG] : []), JSON_FLAG];
}

const usageLine = (command: Command): string =>
  [
    `toasti ${command.name}`,
    ...command.words.map((word) => (word.optional ? `[<${word.name}>]` : `<${word.name}>${word.rest ? "…" : ""}`)),
    ...flagsOf(command).filter((flag) => flag !== JSON_FLAG && flag !== TAB_FLAG).map((flag) => `[${flag.name}${flag.value ? ` <${flag.value}>` : ""}]`),
  ].join(" ");

/** `toasti <command> --help`. */
export function commandHelp(command: Command): string {
  const flags = flagsOf(command);
  const width = Math.max(...flags.map((flag) => `${flag.name}${flag.value ? ` <${flag.value}>` : ""}`.length));
  const stdin = command.words.find((word) => word.stdin);
  return [
    usageLine(command),
    "",
    `  ${command.summary[0]?.toUpperCase()}${command.summary.slice(1)}.${command.tool ? ` (The agents' tool ${command.tool}.)` : ""}`,
    ...(stdin ? [`  <${stdin.name}> as - reads it from stdin.`] : []),
    "",
    ...flags.map((flag) => `  ${`${flag.name}${flag.value ? ` <${flag.value}>` : ""}`.padEnd(width)}   ${flag.help}`),
  ].join("\n");
}

export const HELP = `toasti: the browser, from a terminal

${COMMANDS.map((command) => `  ${command.name.padEnd(8)} ${command.summary}`).join("\n")}
  script   steps in JavaScript, from a file or - (stdin), over one connection

toasti <command> --help says what each takes. --json answers as JSON; errors are then
one JSON line on stderr: {"error":{"code":"…","message":"…"}}.
From a terminal, commands are about the page in front; --tab <tab> names another.
An agent (Claude Code, Codex, a script) is itself: its own tabs in its own Space,
never yours unless --tab names it, and Toasti asks you before its first command.
Exit codes: 0 done, 1 Toasti couldn't or wasn't allowed, 2 a command it can't read,
3 Toasti isn't running.`;

export const SCRIPT_HELP = `toasti script [<file> | -] [--json]

  Steps in JavaScript, run by Bun here, over one connection to Toasti. The
  script is the body of an async function with toasti in scope; each method is
  one command, run in order, answering the tool's data. A step that fails
  throws, and the script stops there (exit 1) unless it catches it.

    await toasti.open("example.com")            // as toasti open
    const page = await toasti.read()            // { tab, title, url, text, … }
    await toasti.fill(3, "rye"); await toasti.click(4)
    const tabs = await toasti.tabs()            // also spaces, console, network
    await toasti.withTab("example.com", async (tab) => {
      // a tab of its own, in the background, always closed after
      for await (const p of tab.pages({ next: "Next", max: 5 })) console.log(p.url)
    })
    await toasti.eval(() => document.title)     // a function, or its text

  Methods: tabs, spaces, go, new, show, close, back, forward, reload, read, shot,
  click, fill, select, press, scroll, wait, console, network, eval, open,
  call(tool, args), withTab, pages.
  Each takes the command's words, then an object of the tool's other arguments
  ({ tab: "t3" }, { all: true }, { file: "a.png" } for shot).`;

export type Plan =
  | { kind: "open"; url: string; background: boolean; front: boolean; json: boolean }
  | {
      kind: "tool";
      tool: string;
      args: Record<string, unknown>;
      json: boolean;
      /** shot's file. */
      file?: string | null;
      /** The argument `-` stands for: read from stdin before the call. */
      stdin?: string;
      /** read: one part (`--cursor`, `--max-chars`), not the whole page. */
      part?: boolean;
    }
  | { kind: "script"; file: string; json: boolean }
  | { kind: "help"; text: string }
  | { kind: "usage"; message: string };

const usage = (message: string): Plan => ({ kind: "usage", message });

/** An address as typed: this computer's own (`localhost:3000`) is http, as a browser's bar takes it. */
export function typedAddress(text: string): string {
  return /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])(:\d+)?([/?#]|$)/i.test(text) ? `http://${text}` : text;
}

/** What a command line asks for. */
export function plan(argv: string[]): Plan {
  const [name = "", ...rest] = argv;
  if (name === "help") {
    const about = rest[0] === undefined ? undefined : byName.get(rest[0]);
    return { kind: "help", text: about ? commandHelp(about) : HELP };
  }
  if (name === "script") {
    if (rest.includes("--help") || rest.includes("-h")) return { kind: "help", text: SCRIPT_HELP };
    const json = rest.includes("--json");
    const files = rest.filter((word) => word !== "--json");
    if (files.length > 1 || files.some((word) => word !== "-" && word.startsWith("-"))) return usage(`toasti script takes a file, or - for stdin: ${SCRIPT_HELP.split("\n")[0]}`);
    return { kind: "script", file: files[0] ?? "-", json };
  }
  const command = byName.get(name);
  if (!command) return usage(`toasti has no command ${JSON.stringify(name)}.`);
  const flags = flagsOf(command);
  const args: Record<string, unknown> = {};
  const words: string[] = [];
  const given = new Set<string>();
  const add = (to: To, value: string, what: string): string | null => {
    const made = to(value);
    if (typeof made === "string") return `toasti ${command.name}: ${made}.`;
    for (const [key, v] of Object.entries(made)) {
      if (key in args && args[key] !== v) return `toasti ${command.name}: ${what} says ${key} again.`;
      args[key] = v;
    }
    return null;
  };
  for (let i = 0; i < rest.length; i++) {
    const word = rest[i] as string;
    if (word === "--") {
      words.push(...rest.slice(i + 1));
      break;
    }
    if (word === "--help" || word === "-h") return { kind: "help", text: commandHelp(command) };
    if (!/^--?[a-z]/i.test(word)) {
      words.push(word);
      continue;
    }
    const flag = flags.find((f) => f.name === word);
    if (!flag) return usage(`toasti ${command.name} doesn't take ${word}.`);
    if (given.has(word)) return usage(`toasti ${command.name} takes ${word} once.`);
    given.add(word);
    const value = flag.value ? rest[++i] : "";
    if (value === undefined) return usage(`toasti ${command.name} needs a value after ${word}.`);
    const problem = add(flag.to, value, word);
    if (problem) return usage(problem);
  }
  const least = command.words.filter((word) => !word.optional).length;
  const rests = command.words.some((word) => word.rest);
  if (words.length < least) return usage(`toasti ${command.name} needs ${least - words.length === 1 ? "one thing more" : `${least - words.length} things more`}: ${usageLine(command)}`);
  if (!rests && words.length > command.words.length)
    return usage(`toasti ${command.name} doesn't take ${JSON.stringify(words[command.words.length])}.${command.words.length ? " Put quotes round text with spaces." : ""}`);
  let stdin: string | undefined;
  for (const [i, word] of command.words.entries()) {
    const value = word.rest ? words.slice(i).join(" ") : words[i];
    if (value === undefined || (word.rest && value === "")) continue;
    if (value === "-" && word.stdin) {
      stdin = word.stdin;
      continue;
    }
    const problem = add(word.to, value, `<${word.name}>`);
    if (problem) return usage(problem);
  }
  const json = given.has("--json");
  if (command.tool === null) {
    if (given.has("--background") && given.has("--front")) return usage("toasti open takes --background or --front, not both.");
    return { kind: "open", url: String(args.url), background: args.background === true, front: args.front === true, json };
  }
  if (command.name === "read" && given.has("--find") && (given.has("--main") || given.has("--mode"))) return usage("toasti read takes --main, --find or --mode, one of them.");
  if (command.name === "wait" && given.has("--gone")) {
    args.text_gone = args.text;
    delete args.text;
    if (stdin === "text") stdin = "text_gone";
  }
  const file = typeof args.file === "string" ? args.file : null;
  delete args.file;
  // The command line reads a whole page in parts of 100000 unless one part is asked for.
  const part = command.name === "read" && (given.has("--cursor") || given.has("--max-chars"));
  if (command.name === "read" && !part) args.max_chars = 100_000;
  return { kind: "tool", tool: command.tool, args, json, ...(command.name === "shot" ? { file } : {}), ...(stdin ? { stdin } : {}), ...(part ? { part } : {}) };
}

/** One call to Toasti: a method and its params, answered. */
export type Request = (method: string, params: Record<string, unknown>) => Promise<{ result?: unknown; error?: { message: string } }>;

export interface CliIo {
  out(text: string): void;
  err(text: string): void;
  save(path: string, bytes: Uint8Array): void;
}

/** Exit codes by what went wrong: 2 a command it can't read, 3 no Toasti, 1 the rest. */
const EXIT: Record<string, number> = { usage: 2, not_running: 3 };

/** A tool's words for a terminal: what an action changed comes between the agents' marks, shown bare here. */
const bare = (text: string): string =>
  text
    .split("\n")
    .filter((line) => line !== "<page-text>" && line !== "</page-text>")
    .join("\n");

/** Says what went wrong (one JSON line with --json); the exit code. */
export function failure(io: CliIo, json: boolean, code: string, message: string): number {
  io.err(json ? `${JSON.stringify({ error: { code, message } })}\n` : `toasti: ${message}\n`);
  return EXIT[code] ?? 1;
}

const print = (io: CliIo, value: unknown): void => io.out(`${JSON.stringify(value, null, 2)}\n`);

/** Runs a plan over `request`; the exit code. */
export async function run(asked: Exclude<Plan, { kind: "usage" | "help" | "script" }>, request: Request, io: CliIo): Promise<number> {
  const fail = (code: string, message: string): number => failure(io, asked.json, code, message);
  if (asked.kind === "open") {
    const { result, error } = await request(OPEN_METHOD, { url: asked.url, background: asked.background, front: asked.front });
    if (error) return fail("refused", error.message);
    // An agent's open says which tab it opened, for its next commands.
    const said = (result as { text?: unknown; data?: unknown } | undefined) ?? {};
    if (asked.json) print(io, said.data ?? { opened: true });
    else if (typeof said.text === "string") io.out(`${bare(said.text)}\n`);
    return 0;
  }
  const call = async (args: Record<string, unknown>): Promise<ToolResult> => {
    const { result, error } = await request("tools/call", { name: asked.tool, arguments: args });
    return error ? { content: [{ type: "text", text: error.message }], isError: true, structuredContent: { error: { code: "failed", message: error.message } } } : (result as ToolResult);
  };
  let args = asked.args;
  let body = "";
  for (;;) {
    const result = await call(args);
    const first = result.content[0];
    const data = result.structuredContent;
    if (result.isError || !first) {
      const error = data?.error as { code?: unknown } | undefined;
      return fail(typeof error?.code === "string" ? error.code : "failed", first?.type === "text" ? first.text : "no answer");
    }
    if (first.type === "image") {
      const path = resolve(asked.file ?? `toasti-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.${data?.format === "jpeg" ? "jpg" : "png"}`);
      try {
        io.save(path, Buffer.from(first.data, "base64"));
      } catch (error) {
        return fail("save_failed", `couldn't save ${path}: ${error instanceof Error ? error.message : error}`);
      }
      if (asked.json) print(io, { ...data, path });
      else io.out(`${path}\n`);
      return 0;
    }
    if (asked.tool === "wait_for") {
      if (asked.json && data?.met) print(io, data);
      return data?.met === true ? 0 : fail("timeout", "the time ran out.");
    }
    if (asked.tool !== "read_page" || !data) {
      if (asked.json) print(io, data ?? { text: first.text });
      else io.out(`${bare(first.text)}\n`);
      return 0;
    }
    // A page: its text without the agents' marks, its head line on stderr; the whole page unless a part was asked for.
    if (body === "" && !asked.json) io.err(`${data.tab} ${JSON.stringify(data.title)} ${data.url}\n`);
    body += String(data.text ?? "");
    const next = typeof data.cursor === "number" ? data.cursor : null;
    if (next !== null && !asked.part) {
      args = { ...asked.args, cursor: next };
      continue;
    }
    if (asked.json) print(io, { ...data, text: body, cursor: asked.part ? next : null });
    else io.out(`${body}\n`);
    if (!asked.json && next !== null) io.err(`toasti: there is more: read --cursor ${next}.\n`);
    if (!asked.json && data.truncated) io.err("toasti: the page is longer than Toasti reads at once; --find looks through what it read.\n");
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

/** Runs the command line; the exit code. `stdin` gives what `-` stands for. */
export async function main(argv: string[], io: CliIo, path = agentsSocketPath(), stdin: () => Promise<string> = () => Bun.stdin.text()): Promise<number> {
  const asked = plan(argv);
  const json = argv.includes("--json");
  if (asked.kind === "usage") return failure(io, json, "usage", `${asked.message} See toasti help.`);
  if (asked.kind === "help") {
    io.out(`${asked.text}\n`);
    return 0;
  }
  let script: ReturnType<typeof compile> | null = null;
  if (asked.kind === "script") {
    let source: string;
    try {
      source = asked.file === "-" ? await stdin() : await Bun.file(asked.file).text();
    } catch (error) {
      return failure(io, json, "usage", `couldn't read ${asked.file}: ${error instanceof Error ? error.message : error}`);
    }
    script = compile(source);
    if (typeof script === "string") return failure(io, json, "usage", `the script doesn't parse: ${script}`);
  }
  if (asked.kind === "tool" && asked.stdin) {
    // A trailing newline is the pipe's, not the text's.
    asked.args = { ...asked.args, [asked.stdin]: (await stdin()).replace(/\r?\n$/, "") };
  }
  const toasti = await connect(path);
  if (!toasti) {
    // A person's open with no Toasti starts one (bin/toasti): nothing to say.
    if (asked.kind !== "open" || json) failure(io, json, "not_running", "Toasti isn't running. Start it with toasti.");
    return 3;
  }
  // The first command waits for the person's answer in the window: say where to look.
  const hint = setTimeout(() => io.err(json ? "" : "toasti: still working. If Toasti asks whether to allow this, answer in its window.\n"), 5000);
  try {
    if (asked.kind !== "open") await toasti.request("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: CLI_CLIENT, title: "Toasti's command line", version: VERSION } });
    if (asked.kind === "script" && script !== null && typeof script !== "string") {
      try {
        await script(scriptApi(toasti.request, io, () => clearTimeout(hint)));
        return 0;
      } catch (error) {
        if (error instanceof StepError) return failure(io, json, error.code, `step ${error.step} (${error.tool}): ${error.message}`);
        return failure(io, json, "script_error", `the script threw: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
      }
    }
    if (asked.kind === "script") return 1;
    return await run(asked, toasti.request, io);
  } finally {
    clearTimeout(hint);
    toasti.close();
  }
}

if (import.meta.main) {
  process.exitCode = await main(process.argv.slice(2), {
    out: (text) => process.stdout.write(text),
    err: (text) => process.stderr.write(text),
    save: (path, bytes) => writeFileSync(path, bytes),
  });
}
