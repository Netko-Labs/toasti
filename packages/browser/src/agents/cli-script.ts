/**
 * `toasti script <file>` (or `-`, stdin): several steps over one connection
 * (docs/agents.md, "Scripts"; docs/decisions.md). The script is JavaScript,
 * the body of an async function, run by Bun in the caller's own process with
 * one thing in scope, `toasti`: each of its methods is one of the agents'
 * tools, called in order over the command line's connection, so a script has
 * no right the commands lack (the same caller, consent, Stop and log). A
 * failed step throws, which stops the script unless it catches it.
 *
 *   const { tab } = await toasti.new("example.com");
 *   await toasti.withTab("example.com/search?q=rye", async (page) => {
 *     for await (const read of page.pages({ next: "Next", max: 5 })) console.log(read.url);
 *   });
 */
import { resolve } from "node:path";
import { type CliIo, type Request, typedAddress } from "./cli.ts";
import { OPEN_METHOD } from "./mcp.ts";
import { TOOLS, type ToolResult } from "./tools.ts";

/** A step that failed: its tool, its number in the script, and the tool's stable code. */
export class StepError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly step: number,
    readonly tool: string,
  ) {
    super(message);
  }
}

type Data = Record<string, unknown>;
type Options = Record<string, unknown>;

/** Each method: its tool, the arguments its positional parameters fill, and what of the tool's data it answers. */
export const METHODS: Record<string, { tool: string; params: string[]; answer?: (data: Data) => unknown }> = {
  tabs: { tool: "list_tabs", params: [], answer: (data) => data.tabs },
  spaces: { tool: "list_browser_spaces", params: [], answer: (data) => data.spaces },
  go: { tool: "open_url", params: ["url"] },
  new: { tool: "new_tab", params: ["url"] },
  show: { tool: "switch_tab", params: ["tab"] },
  close: { tool: "close_tab", params: [] },
  back: { tool: "go_back", params: [] },
  forward: { tool: "go_forward", params: [] },
  reload: { tool: "reload_tab", params: [] },
  read: { tool: "read_page", params: [] },
  shot: { tool: "screenshot_tab", params: [] },
  click: { tool: "click_element", params: ["ref"] },
  fill: { tool: "fill_element", params: ["ref", "text"] },
  select: { tool: "select_option", params: ["ref", "value"] },
  press: { tool: "press", params: ["keys"] },
  scroll: { tool: "scroll_page", params: [] },
  wait: { tool: "wait_for", params: ["text"] },
  console: { tool: "list_console_messages", params: [], answer: (data) => data.messages },
  network: { tool: "list_network_requests", params: [], answer: (data) => data.requests },
  eval: { tool: "evaluate_script", params: ["function"], answer: (data) => data.value },
};

const takesTab = new Set(TOOLS.filter((tool) => "tab" in tool.inputSchema.properties).map((tool) => tool.name));
const ADDRESSES = new Set(["url"]);

export interface ScriptApi {
  [method: string]: unknown;
}

/** The script's `toasti`: every tool as a method; `tab` is the tab its calls default to (withTab's). */
export function scriptApi(request: Request, io: Pick<CliIo, "save">, onStep: () => void = () => {}, tab?: string): ScriptApi {
  const state = { step: 0, queue: Promise.resolve() as Promise<unknown> };
  return makeApi(request, io, onStep, state, tab);
}

function makeApi(request: Request, io: Pick<CliIo, "save">, onStep: () => void, state: { step: number; queue: Promise<unknown> }, tab?: string): ScriptApi {
  /** A step, after the ones before it, whatever the script awaits: a failed step stops the ones queued after it. */
  const enqueue = <T>(run: (step: number) => Promise<T>): Promise<T> => {
    const next = state.queue.then(() => run(++state.step));
    state.queue = next.catch(() => undefined);
    return next;
  };

  /** One tool call: its data, or a StepError. */
  const call = (tool: string, args: Options): Promise<Data> =>
    enqueue(async (step) => {
      const { result, error } = await request("tools/call", { name: tool, arguments: args });
      onStep();
      if (error) throw new StepError("failed", error.message, step, tool);
      const answer = result as ToolResult;
      const first = answer.content[0];
      const said = first?.type === "text" ? first.text : "";
      if (answer.isError) {
        const code = (answer.structuredContent?.error as { code?: unknown } | undefined)?.code;
        throw new StepError(typeof code === "string" ? code : "failed", said || "no answer", step, tool);
      }
      if (first?.type === "image") return { ...answer.structuredContent, data: first.data };
      return { ...answer.structuredContent, said };
    });

  const argsFor = (name: string, values: unknown[]): Options => {
    const method = METHODS[name] as (typeof METHODS)[string];
    const options = values.length > method.params.length && typeof values[method.params.length] === "object" && values[method.params.length] !== null ? (values[method.params.length] as Options) : {};
    const args: Options = { ...(tab !== undefined && takesTab.has(method.tool) && method.params[0] !== "tab" ? { tab } : {}), ...options };
    method.params.forEach((param, i) => {
      let value = values[i];
      if (value === undefined) return;
      if (ADDRESSES.has(param) && typeof value === "string") value = typedAddress(value);
      if (param === "function" && typeof value === "function") value = value.toString();
      args[param] = value;
    });
    return args;
  };

  const api: ScriptApi = {};
  for (const [name, method] of Object.entries(METHODS)) {
    api[name] = async (...values: unknown[]) => {
      const args = argsFor(name, values);
      if (name === "read") return readWhole(args);
      if (name === "shot") return shot(args);
      const data = await call(method.tool, args);
      if (name === "wait" && data.met !== true) throw new StepError("timeout", "the time ran out.", state.step, method.tool);
      return method.answer ? method.answer(data) : data;
    };
  }

  /** The whole page, its parts joined, unless a part (cursor, max_chars) is asked for. */
  const readWhole = async (args: Options): Promise<Data> => {
    const part = args.cursor !== undefined || args.max_chars !== undefined;
    let data = await call("read_page", part ? args : { max_chars: 100_000, ...args });
    let text = String(data.text ?? "");
    while (!part && typeof data.cursor === "number") {
      data = await call("read_page", { max_chars: 100_000, ...args, cursor: data.cursor });
      text += String(data.text ?? "");
    }
    return { ...data, text, said: undefined };
  };

  /** A picture: saved when `file` is given (its path answered), else its bytes as base64. */
  const shot = async (args: Options): Promise<Data> => {
    const { file, ...rest } = args;
    const format = typeof file === "string" && /\.jpe?g$/i.test(file) ? { format: "jpeg" } : {};
    const data = await call("screenshot_tab", { ...format, ...rest });
    if (typeof file !== "string") return data;
    const path = resolve(file);
    io.save(path, Buffer.from(String(data.data), "base64"));
    return { tab: data.tab, format: data.format, path };
  };

  /** `toasti open`: the caller's own (a person's in front; an agent's in its Space). */
  api.open = (url: string, options: Options = {}): Promise<Data> =>
    enqueue(async (step) => {
      const { result, error } = await request(OPEN_METHOD, { url: typedAddress(url), background: options.background === true, front: options.front === true });
      onStep();
      if (error) throw new StepError("refused", error.message, step, "open");
      const answer = (result ?? {}) as { text?: string; data?: Data };
      return { ...answer.data, said: answer.text ?? "" };
    });

  /** Any tool by its name, as an agent calls it. */
  api.call = (tool: string, args: Options = {}) => call(tool, { ...(tab !== undefined && takesTab.has(tool) ? { tab } : {}), ...args });

  /** A tab of its own, in the background, for `fn`; always closed after, whatever `fn` did. */
  api.withTab = async <T>(url: string, fn: (page: ScriptApi) => Promise<T>): Promise<T> => {
    const opened = await call("new_tab", { url: typedAddress(url) });
    const id = String(opened.tab);
    try {
      return await fn(makeApi(request, io, onStep, state, id));
    } finally {
      await call("close_tab", { tab: id }).catch(() => undefined);
    }
  };

  /**
   * Each page of a list that goes on (search results, a feed): reads it,
   * gives it, then clicks its `next` (a link or button by its name, or a
   * RegExp) and goes on, until there is none, the page stops changing, or
   * `max` pages (10, at most 100).
   */
  api.pages = async function* (options: { next?: string | RegExp; max?: number; all?: boolean } = {}): AsyncGenerator<Data> {
    const next = options.next ?? "Next";
    const max = Math.max(1, Math.min(options.max ?? 10, 100));
    let last: string | null = null;
    for (let page = 0; page < max; page++) {
      const read = await readWhole(argsFor("read", [options.all ? { all: true } : {}]));
      const text = String(read.text ?? "");
      if (text === last) return;
      last = text;
      yield read;
      if (page + 1 >= max) return;
      const ref = nextRef(text, next);
      if (ref === null) return;
      await call("click_element", argsFor("click", [ref]));
    }
  };

  return api;
}

/** The number of the link or button named `next` in a read, or null. */
export function nextRef(text: string, next: string | RegExp): number | null {
  for (const match of text.matchAll(/\[(\d+)\] (?:link|button) "((?:[^"\\]|\\.)*)"/g)) {
    const name = match[2] as string;
    if (typeof next === "string" ? name.trim().toLowerCase() === next.trim().toLowerCase() : next.test(name)) return Number(match[1]);
  }
  return null;
}

/** The script as an async function's body with `toasti` in scope; a syntax error is said before anything runs. */
export function compile(source: string): ((toasti: ScriptApi) => Promise<unknown>) | string {
  const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor as new (...args: string[]) => (toasti: ScriptApi) => Promise<unknown>;
  try {
    return new AsyncFunction("toasti", source);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}
