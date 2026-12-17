/**
 * Toasti's side of `toasti mcp` (docs/agents.md, "How it's built"): the
 * agents socket, an MCP session per connection, and the policy around each
 * call: who the agent is, the person's consent (consent.ts), scopes, Stop,
 * and the activity log. Tools run on the host's CDP sessions (browser.ts);
 * agents never get the pipe.
 *
 * `toasti mcp` (proxy.ts) starts each connection with one line of its own,
 * `{"toasti":"hello","pid":…,"ppid":…}`, before MCP's: the program that
 * started it (its parent, read from /proc on Linux) is half of the agent's
 * identity. Any program of the same user can open the socket, so this is
 * the person's consent, not a sandbox (docs/agents.md).
 */
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, readlinkSync, rmSync } from "node:fs";
import { dirname } from "node:path";
import { LineReader } from "../bridge/protocol.ts";
import { type ActivityRecord, readActivityTail, recordKey } from "./activity.ts";
import { SocketWriter } from "./writer.ts";
import { type BrowserTab, type CdpBrowser, Refusal } from "./browser.ts";
import { type Ask, Asker, type Answer, type Grant, Grants, type Identity, identityKey, SCOPE_NAMES, type Scope } from "./consent.ts";
import { type Caller, findCaller } from "./caller.ts";
import { CLI_CLIENT, type ClientInfo, cliAgentClient, isCliAgent, McpSession, type OpenAnswer } from "./mcp.ts";
import { type AgentContext, callTool, failed, type SpaceInfo, TOOL_SCOPES, type ToolResult, webAddress } from "./tools.ts";

export interface AgentView {
  key: string;
  name: string;
  /** Busy with a call now. */
  working: boolean;
  /** What it did last, in words. */
  step: string | null;
  stopped: boolean;
  /** Stopped by Take over: its Space became one of the person's. */
  tookOver: boolean;
  connected: boolean;
  /** When its last call ended (ms since the epoch). */
  lastActive: number;
}

export interface AgentsSnapshot {
  asks: Ask[];
  agents: AgentView[];
}

interface Agent extends AgentContext {
  identity: Identity;
  calls: number;
  stopped: boolean;
  tookOver: boolean;
  stepText: string | null;
  connections: number;
  lastActive: number;
}

export interface AgentHubOptions {
  /** Chrome's tabs over CDP; null until Chrome is up (and between a crash and its restart). */
  browser: CdpBrowser | null;
  grants: Grants;
  asker?: Asker;
  /** The activity log (JSON lines); null keeps none. */
  logPath: string | null;
  spaces?: () => SpaceInfo[];
}

/** The program that started `toasti mcp`, from its hello: its parent's executable, when the parent really is its parent. */
export function peerProgram(hello: { pid?: unknown; ppid?: unknown }, os: string = process.platform): string | null {
  const { pid, ppid } = hello;
  if (typeof pid !== "number" || typeof ppid !== "number" || os !== "linux") return null;
  try {
    const status = readFileSync(`/proc/${pid}/status`, "utf8");
    if (Number(/^PPid:\s+(\d+)/m.exec(status)?.[1]) !== ppid) return null;
    return readlinkSync(`/proc/${ppid}/exe`);
  } catch {
    return null;
  }
}

/** The agents, their consent and their calls; the shell draws its asks and agents and answers through it. */
export class AgentHub {
  readonly asker: Asker;
  #agents = new Map<string, Agent>();
  #listeners = new Set<() => void>();
  #placements = new Set<(tab: BrowserTab, agent: string) => void>();
  #browser: CdpBrowser | null = null;
  #offPopups: (() => void) | undefined;
  /** The shell's Spaces, once it gives them. */
  spaces: (() => SpaceInfo[]) | undefined;
  /** Where a person's tab an agent closes is remembered (`ToolHost.closing`), once the shell gives it. */
  closing: ((target: string) => (() => void) | undefined) | undefined;
  /** The DevTools target of the page the shell shows (`ToolHost.shown`), once it gives it. */
  shown: (() => string | null | undefined) | undefined;
  /** Opens a page for the person, in the Space shown (`toasti open`), once the shell gives it. */
  open: ((url: string, background: boolean) => void) | undefined;
  /** This run's log lines, for a hub that keeps no file (tests). */
  #kept: ActivityRecord[] = [];

  constructor(private readonly options: AgentHubOptions) {
    this.asker = options.asker ?? new Asker();
    this.browser = options.browser;
    this.spaces = options.spaces;
    this.asker.onChange(() => this.#changed());
  }

  /** Chrome over CDP, while it is up; a tab one of the agent's pages opens goes to the agent's Space too. */
  get browser(): CdpBrowser | null {
    return this.#browser;
  }

  set browser(browser: CdpBrowser | null) {
    this.#offPopups?.();
    this.#browser = browser;
    this.#offPopups = browser?.onAgentPopup((tab) => {
      const agent = this.#agents.get(tab.agent ?? "");
      if (!agent || agent.tookOver) return;
      for (const listener of this.#placements) listener(tab, agent.name);
    });
  }

  snapshot(): AgentsSnapshot {
    return {
      asks: this.asker.pending(),
      agents: [...this.#agents.values()].map((a) => ({
        key: a.key,
        name: a.name,
        working: a.calls > 0,
        // A step names what a call is doing: none once the calls are done.
        step: a.calls > 0 ? a.stepText : null,
        stopped: a.stopped,
        tookOver: a.tookOver,
        connected: a.connections > 0,
        lastActive: a.lastActive,
      })),
    };
  }

  onChange(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** A tab an agent opened, for the shell to put in the agent's Space. */
  onAgentTab(listener: (tab: BrowserTab, agent: string) => void): () => void {
    this.#placements.add(listener);
    return () => this.#placements.delete(listener);
  }

  answer(id: number, answer: Answer, scopes?: Scope[]): void {
    this.asker.answer(id, answer, scopes);
  }

  /** The agents allowed in, as Settings › Agents lists them. */
  grants(): Grant[] {
    return this.options.grants.list();
  }

  /** Settings › Agents' Revoke: forgets the grant; the agent's next call asks again. */
  revoke(identity: Identity): void {
    this.options.grants.revoke(identity);
    this.#changed();
  }

  /** Stop: the agent's calls answer "stopped by the person" until it is resumed. */
  stop(key: string): void {
    const agent = this.#agents.get(key);
    if (!agent) return;
    agent.stopped = true;
    this.#log(agent, { event: "stopped" });
    this.#changed();
  }

  /** Take over: the agent stops, and the shell makes its Space one of the person's. */
  takeOver(key: string): void {
    const agent = this.#agents.get(key);
    if (!agent) return;
    agent.stopped = true;
    agent.tookOver = true;
    this.#log(agent, { event: "tookOver" });
    this.#changed();
  }

  /** The agent's lines of the activity log, newest first: the agent bar's sheet. */
  activity(key: string, limit = 200): ActivityRecord[] {
    const records = this.options.logPath ? readActivityTail(this.options.logPath) : this.#kept;
    return records.filter((record) => recordKey(record) === key).slice(-limit).reverse();
  }

  resume(key: string): void {
    const agent = this.#agents.get(key);
    if (!agent) return;
    agent.stopped = false;
    agent.tookOver = false;
    this.#log(agent, { event: "resumed" });
    this.#changed();
  }

  #changed(): void {
    for (const listener of this.#listeners) listener();
  }

  #agent(identity: Identity, client: ClientInfo): Agent {
    const key = identityKey(identity);
    let agent = this.#agents.get(key);
    if (!agent) {
      const name = client.title || prettyName(client.name);
      const created: Agent = {
        key,
        name,
        identity,
        lastTab: null,
        // An agent running the command line works in its own tabs only (docs/agents.md, "The command line").
        ownTabs: isCliAgent(identity.client),
        // A person's command is about the page in front.
        person: identity.client === CLI_CLIENT,
        calls: 0,
        stopped: false,
        tookOver: false,
        stepText: null,
        connections: 0,
        lastActive: 0,
        step: (text) => {
          created.stepText = text;
          this.#changed();
        },
        opened: (tab) => {
          for (const listener of this.#placements) listener(tab, created.name);
        },
      };
      agent = created;
      this.#agents.set(key, agent);
    }
    return agent;
  }

  #log(agent: Agent, entry: Record<string, unknown>): void {
    const record = { time: new Date().toISOString(), agent: agent.name, client: agent.identity.client, program: agent.identity.program, ...entry };
    if (!this.options.logPath) {
      this.#kept.push(record as ActivityRecord);
      if (this.#kept.length > 500) this.#kept.shift();
      return;
    }
    try {
      mkdirSync(dirname(this.options.logPath), { recursive: true });
      appendFileSync(this.options.logPath, `${JSON.stringify(record)}\n`, { mode: 0o600 });
    } catch {}
  }

  /** The scopes the agent holds, asking the person the first time. */
  async #consent(agent: Agent, scope: Scope): Promise<string | null> {
    const grants = this.options.grants;
    let grant = grants.lookup(agent.identity);
    if (grant === "denied") return `The person didn't allow ${agent.name} to use Toasti.`;
    if (grant === null) {
      const asked = await this.asker.ask(agent.identity, agent.name, null);
      if (asked.answer === "timeout") return "Not allowed yet: the person hasn't answered Toasti's question. Try again when they're there.";
      this.#log(agent, { event: "consent", answer: asked.answer, scopes: asked.scopes });
      grant = grants.answer(agent.identity, asked.answer, asked.scopes);
      if (grant === "denied") return `The person didn't allow ${agent.name} to use Toasti.`;
    }
    if (!grant.scopes.includes(scope)) {
      const asked = await this.asker.ask(agent.identity, agent.name, scope);
      if (asked.answer === "timeout") return `Needs ${SCOPE_NAMES[scope]}: the person hasn't answered yet.`;
      this.#log(agent, { event: "scope", scope, answer: asked.answer });
      if (asked.answer === "deny") return `Needs ${SCOPE_NAMES[scope]}, which the person didn't allow.`;
      grants.addScope(agent.identity, scope);
    }
    if (grant.scopes.includes("devtools")) await this.browser?.collect();
    return null;
  }

  /** `toasti open`: the person's own, as any browser's command line, so nobody is asked. What's wrong, or null. */
  openForPerson(text: string, background: boolean): string | null {
    const url = webAddress(text);
    if (url === null) return `Only http(s) addresses open: ${JSON.stringify(text)} isn't one.`;
    if (!this.open) return "Toasti's window isn't up yet; try again in a moment.";
    this.open(url, background);
    return null;
  }

  /**
   * `toasti open` from an agent (caller.ts): a tab of its own, in its Space and in the background, under its consent,
   * as new_tab; `front` then shows it to the person (switch_tab).
   */
  async openForAgent(identity: Identity, client: ClientInfo, text: string, front: boolean): Promise<OpenAnswer> {
    const opened = await this.call(identity, client, "new_tab", { url: text });
    const said = opened.content[0]?.type === "text" ? opened.content[0].text : "";
    if (opened.isError) return { error: said || "Toasti couldn't open it." };
    const tab = this.#agents.get(identityKey(identity))?.lastTab;
    const data = opened.structuredContent;
    if (!front || !tab) return { text: said, ...(data ? { data } : {}) };
    const shown = await this.call(identity, client, "switch_tab", { tab });
    const more = shown.content[0]?.type === "text" ? shown.content[0].text : "";
    return shown.isError ? { error: `${said} ${more}` } : { text: `${said} ${more}`, ...(data ? { data: { ...data, front: true } } : {}) };
  }

  /** One tool call, under the agent's consent, Stop and the log. */
  async call(identity: Identity, client: ClientInfo, name: string, args: Record<string, unknown>): Promise<ToolResult> {
    const agent = this.#agent(identity, client);
    const scope = TOOL_SCOPES.get(name);
    if (!scope) return failed("no_tool", `No tool ${JSON.stringify(name)}.`);
    if (agent.stopped) return failed("stopped", "Stopped by the person. Wait until they resume you in Toasti.");
    const browser = this.browser ?? (await this.#browserSoon(15_000));
    if (!browser) return failed("engine_down", "Toasti's engine (Chrome) isn't up right now; try again in a moment.");
    const refused = await this.#consent(agent, scope);
    if (refused) return failed("not_allowed", refused);
    // Each call names its own step; one that names none shows "Working", not the last call's
    // (unless another call is still running: its step stays).
    if (agent.calls === 0) agent.stepText = null;
    // A command typed in a terminal is about the page in front, not the last command's.
    if (identity.client === CLI_CLIENT) agent.lastTab = null;
    agent.calls++;
    this.#changed();
    const started = performance.now();
    let result: ToolResult;
    try {
      result = await callTool({ browser, spaces: this.spaces, shown: this.shown, closing: this.closing }, agent, name, args);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      result = error instanceof Refusal ? failed(error.code, message) : failed("failed", `Toasti couldn't: ${message}`);
    } finally {
      agent.calls--;
      agent.lastActive = Date.now();
    }
    if (agent.stopped) result = failed("stopped", "Stopped by the person while this ran.");
    const tab = agent.lastTab ? browser.list().find((t) => t.id === agent.lastTab) : undefined;
    this.#log(agent, {
      tool: name,
      tab: tab?.id ?? null,
      site: tab ? siteOf(tab.url) : null,
      ok: !result.isError,
      ...(result.isError ? { error: result.content[0]?.type === "text" ? result.content[0].text : "error" } : {}),
      ms: Math.round(performance.now() - started),
    });
    this.#changed();
    return result;
  }

  /** Chrome, once it is up (it starts with the window, and again after a crash); null if it isn't in time. */
  async #browserSoon(ms: number): Promise<CdpBrowser | null> {
    const until = Date.now() + ms;
    while (!this.browser && Date.now() < until) await new Promise((resolve) => setTimeout(resolve, 100));
    return this.browser;
  }

  connected(identity: Identity, client: ClientInfo, delta: 1 | -1): void {
    const agent = this.#agent(identity, client);
    agent.connections += delta;
    if (delta === 1) this.#log(agent, { event: "connected" });
    this.#changed();
  }
}

function siteOf(url: string): string | null {
  try {
    return new URL(url).host || null;
  } catch {
    return null;
  }
}

/** "claude-code" as "Claude Code". */
export function prettyName(client: string): string {
  return client
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((word) => word[0]?.toUpperCase() + word.slice(1))
    .join(" ");
}

interface Connection {
  reader: LineReader;
  decoder: TextDecoder;
  session: McpSession | null;
  program: string | null;
  /** The command line's (cli.ts), by its hello: `toasti mcp` writes its own, so an agent behind it can't say so. */
  cli: boolean;
  /** Who runs the command line (caller.ts), read from the process tree on its hello. */
  caller: Caller | null;
  greeted: boolean;
  client: ClientInfo | null;
  writer: SocketWriter;
}

export interface ServeOptions {
  /** Who runs a command line, from its hello (tests give their own). */
  caller?: (hello: Record<string, unknown>) => Caller;
}

/** Serves the hub on the agents socket; returns the way to stop (which removes the socket). */
export async function serveAgents(hub: AgentHub, path: string, options: ServeOptions = {}): Promise<{ stop(): void } | null> {
  const callerOf = options.caller ?? ((hello) => findCaller(hello));
  if (existsSync(path)) {
    // Another Toasti answers there: leave it be. Otherwise it's stale.
    const live = await Bun.connect({ unix: path, socket: { data() {}, open(s) { s.end(); } } }).then(
      () => true,
      () => false,
    );
    if (live) {
      console.error(`toasti: another Toasti serves agents at ${path}; this one doesn't`);
      return null;
    }
    rmSync(path, { force: true });
  }
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  chmodSync(dirname(path), 0o700);
  const server = Bun.listen<Connection>({
    unix: path,
    socket: {
      open(socket) {
        socket.data = { reader: new LineReader(), decoder: new TextDecoder(), session: null, program: null, cli: false, caller: null, greeted: false, client: null, writer: new SocketWriter(socket) };
      },
      data(socket, bytes) {
        const c = socket.data;
        for (const line of c.reader.push(c.decoder.decode(bytes, { stream: true }))) {
          if (!c.session) {
            let hello: Record<string, unknown> | null = null;
            try {
              const value = JSON.parse(line);
              if (value?.toasti === "hello") hello = value;
            } catch {}
            c.cli = hello?.cli === true;
            if (hello && c.cli) {
              c.caller = callerOf(hello);
              c.program = c.caller.program;
            } else if (hello) c.program = peerProgram(hello);
            c.session = startSession(hub, c);
            if (hello) continue;
          }
          void c.session.receive(line);
        }
      },
      drain(socket) {
        socket.data.writer.drain();
      },
      close(socket) {
        const c = socket.data;
        if (c?.greeted && c.client) hub.connected(identityOf(c), c.client, -1);
      },
    },
  });
  chmodSync(path, 0o600);
  console.error(`toasti: agents connect at ${path} (toasti mcp)`);
  return {
    stop() {
      server.stop(true);
      rmSync(path, { force: true });
    },
  };
}

/** Who a connection is: its client's name and program; a command line's, who runs it (caller.ts). */
function identityOf(c: Connection): Identity {
  if (c.cli && c.caller?.kind === "agent") return { client: cliAgentClient(c.caller.id), program: c.caller.program };
  return { client: c.client?.name ?? "unknown agent", program: c.program };
}

function startSession(hub: AgentHub, c: Connection): McpSession {
  return new McpSession(
    {
      initialize(client) {
        if (c.cli) {
          // Who runs the command line is read from its process tree, never from what it says.
          const caller = c.caller;
          c.client = caller?.kind === "agent" ? { name: cliAgentClient(caller.id), title: caller.name } : { name: CLI_CLIENT, title: "Toasti's command line" };
        } else {
          // The command line's names, and so their grants, are its own.
          c.client = client.name === CLI_CLIENT || client.name.startsWith(`${CLI_CLIENT}:`) ? { ...client, name: "unknown agent" } : client;
        }
        c.greeted = true;
        hub.connected(identityOf(c), c.client, 1);
      },
      callTool(name, args) {
        return hub.call(identityOf(c), c.client ?? { name: "unknown agent" }, name, args);
      },
      ...(c.cli
        ? {
            open: async (url: string, background: boolean, front: boolean): Promise<OpenAnswer> => {
              if (c.caller?.kind === "agent") return hub.openForAgent(identityOf(c), c.client ?? { name: cliAgentClient(c.caller.id), title: c.caller.name }, url, front);
              const problem = hub.openForPerson(url, background);
              return problem === null ? {} : { error: problem };
            },
          }
        : {}),
    },
    (line) => c.writer.write(line),
  );
}
