/**
 * `toasti mcp`: the stdio MCP server an agent starts (Claude Code:
 * `claude mcp add toasti -- <repo>/bin/toasti mcp`). It joins the running
 * Toasti on its agents socket (paths.ts) and passes MCP's lines both ways;
 * Toasti answers. Its own first line tells Toasti who started it (server.ts).
 *
 * When Toasti isn't running it says so: it answers `initialize` and
 * `tools/list` itself, and each tool call with "Toasti isn't running",
 * trying the socket again first, so an agent started before Toasti works as
 * soon as Toasti is up (the client's `initialize` is replayed to it). If
 * Toasti quits mid-call, the calls waiting answer that it quit.
 */
import type { Socket } from "bun";
import { LineReader } from "../bridge/protocol.ts";
import { McpSession } from "./mcp.ts";
import { agentsSocketPath } from "./paths.ts";
import { SocketWriter } from "./writer.ts";

const REPLAY_ID = "toasti-mcp-replay";

type Id = string | number;

export interface ProxyIo {
  /** A line to the agent (stdout). */
  out(line: string): void;
  path: string;
  /** Opens the socket; null when nobody answers there. */
  connect(path: string, onData: (text: string) => void, onClose: () => void): Promise<{ write(text: string): void; end(): void } | null>;
  hello: { pid: number; ppid: number };
}

/** The proxy's logic, transport aside, so it is tested without a Toasti. */
export class Proxy {
  #peer: { write(text: string): void; end(): void } | null = null;
  #connecting: Promise<boolean> | null = null;
  #initialize: string | null = null;
  #waiting = new Set<Id>();
  #fromToasti = new LineReader();
  #local: McpSession;

  constructor(private readonly io: ProxyIo) {
    this.#local = new McpSession(
      {
        callTool: async () => ({
          content: [
            {
              type: "text",
              text: `Toasti isn't running, so its tools can't work yet. Ask the person to start Toasti (the toasti command), then try again. (No answer at ${io.path}.)`,
            },
          ],
          isError: true,
        }),
      },
      (line) => io.out(line),
    );
  }

  get connected(): boolean {
    return this.#peer !== null;
  }

  /** Tries the socket (once at a time); true when joined. */
  connect(): Promise<boolean> {
    if (this.#peer) return Promise.resolve(true);
    this.#connecting ??= (async () => {
      const peer = await this.io.connect(
        this.io.path,
        (text) => this.#fromPeer(text),
        () => this.#lost(),
      );
      this.#connecting = null;
      if (!peer) return false;
      this.#peer = peer;
      peer.write(`${JSON.stringify({ toasti: "hello", ...this.io.hello })}\n`);
      if (this.#initialize) {
        // Toasti came after the agent's initialize: give it the same, and keep its answer.
        const init = JSON.parse(this.#initialize);
        peer.write(`${JSON.stringify({ ...init, id: REPLAY_ID })}\n`);
        peer.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);
      }
      return true;
    })();
    return this.#connecting;
  }

  /** One line from the agent. */
  async fromAgent(line: string): Promise<void> {
    let message: { id?: Id; method?: string } | null = null;
    try {
      message = JSON.parse(line);
    } catch {}
    if (message?.method === "tools/call" && !this.#peer) await this.connect();
    if (this.#peer) {
      if (message?.method && message.id !== undefined && message.id !== null) this.#waiting.add(message.id);
      if (message?.method === "initialize") this.#initialize = line;
      this.#peer.write(`${line}\n`);
      return;
    }
    if (message?.method === "initialize") this.#initialize = line;
    await this.#local.receive(line);
  }

  #fromPeer(text: string): void {
    for (const line of this.#fromToasti.push(text)) {
      let id: Id | undefined;
      try {
        id = JSON.parse(line)?.id;
      } catch {}
      if (id === REPLAY_ID) continue;
      if (id !== undefined) this.#waiting.delete(id);
      this.io.out(`${line}\n`);
    }
  }

  #lost(): void {
    this.#peer = null;
    for (const id of this.#waiting) {
      this.io.out(`${JSON.stringify({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text: "Toasti quit before answering." }], isError: true } })}\n`);
    }
    this.#waiting.clear();
  }
}

/** Runs `toasti mcp` on this process's stdin and stdout. */
export async function runProxy(): Promise<void> {
  const proxy = new Proxy({
    out: (line) => process.stdout.write(line),
    path: agentsSocketPath(),
    hello: { pid: process.pid, ppid: process.ppid },
    connect: (path, onData, onClose) => {
      const decoder = new TextDecoder();
      let writer: SocketWriter | null = null;
      return Bun.connect({
        unix: path,
        socket: {
          data(_socket, bytes) {
            onData(decoder.decode(bytes, { stream: true }));
          },
          drain() {
            writer?.drain();
          },
          close: onClose,
          error: onClose,
        },
      }).then(
        (socket: Socket<undefined>) => {
          const w = new SocketWriter(socket);
          writer = w;
          return { write: (text: string) => w.write(text), end: () => socket.end() };
        },
        () => null,
      );
    },
  });
  await proxy.connect();
  const reader = new LineReader();
  const decoder = new TextDecoder();
  for await (const chunk of Bun.stdin.stream()) {
    for (const line of reader.push(decoder.decode(chunk, { stream: true }))) await proxy.fromAgent(line);
  }
  process.exit(0);
}

if (import.meta.main) await runProxy();
