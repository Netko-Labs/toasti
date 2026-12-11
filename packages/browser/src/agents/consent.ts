/**
 * Who may use Toasti, and with what (docs/agents.md, "Safety and consent").
 * An agent is its client's name (MCP `initialize`'s `clientInfo.name`) and
 * the program that started `toasti mcp`; a renamed client or another program
 * asks again. The first connection asks the person once, in Metal: Allow
 * (kept in a file until revoked), Only this session (until Toasti quits) or
 * Don't allow (for this session: a client that reconnects isn't asked over
 * and over). A sheet nobody answers keeps nothing: the call waits 2
 * minutes, then answers "not allowed yet".
 *
 * Scopes: Read pages and Act on pages come with Allow; DevTools too (alpha
 * is for dev use, decision 11); Inspect deeply (scripts in pages, decision
 * 9) is off until the person allows it on its own sheet, the first time a
 * tool needs it.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export type Scope = "read" | "act" | "devtools" | "inspect";
export const SCOPE_NAMES: Record<Scope, string> = {
  read: "Read pages",
  act: "Act on pages",
  devtools: "DevTools",
  inspect: "Inspect deeply",
};
export const DEFAULT_SCOPES: Scope[] = ["read", "act", "devtools"];

export interface Identity {
  /** The MCP client's name ("claude-code"). */
  client: string;
  /** The program on the other end of `toasti mcp`, when known. */
  program: string | null;
}

export type Answer = "allow" | "session" | "deny";

export interface Grant {
  identity: Identity;
  scopes: Scope[];
  /** `always`: kept in the file; `session`: until Toasti quits. */
  kept: "always" | "session";
  since: string;
}

export const identityKey = (identity: Identity): string => `${identity.client}\n${identity.program ?? ""}`;

const isScope = (value: unknown): value is Scope =>
  value === "read" || value === "act" || value === "devtools" || value === "inspect";

/** The grants in a file's text; what isn't valid of them is dropped. */
export function parseGrants(text: string): Grant[] {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return [];
  }
  const agents = (value as { agents?: unknown })?.agents;
  if (!Array.isArray(agents)) return [];
  const out: Grant[] = [];
  for (const item of agents) {
    const { client, program, scopes, since } = (item ?? {}) as Record<string, unknown>;
    if (typeof client !== "string" || (program !== null && typeof program !== "string")) continue;
    if (!Array.isArray(scopes)) continue;
    out.push({
      identity: { client, program },
      scopes: scopes.filter(isScope),
      kept: "always",
      since: typeof since === "string" ? since : new Date(0).toISOString(),
    });
  }
  return out;
}

/** The grants, and who was refused this session. */
export class Grants {
  #grants = new Map<string, Grant>();
  #refused = new Set<string>();

  constructor(private readonly path: string | null) {
    if (!path) return;
    try {
      for (const grant of parseGrants(readFileSync(path, "utf8"))) this.#grants.set(identityKey(grant.identity), grant);
    } catch {}
  }

  /** The grant an agent holds, `denied` when refused this session, or null when it must ask. */
  lookup(identity: Identity): Grant | "denied" | null {
    const key = identityKey(identity);
    if (this.#refused.has(key)) return "denied";
    return this.#grants.get(key) ?? null;
  }

  answer(identity: Identity, answer: Answer, scopes: Scope[] = DEFAULT_SCOPES): Grant | "denied" {
    const key = identityKey(identity);
    if (answer === "deny") {
      this.#refused.add(key);
      return "denied";
    }
    const grant: Grant = { identity, scopes: [...scopes], kept: answer === "allow" ? "always" : "session", since: new Date().toISOString() };
    this.#grants.set(key, grant);
    this.#save();
    return grant;
  }

  /** One more scope for an agent that holds a grant, kept as its grant is. */
  addScope(identity: Identity, scope: Scope): void {
    const grant = this.#grants.get(identityKey(identity));
    if (!grant || grant.scopes.includes(scope)) return;
    grant.scopes.push(scope);
    this.#save();
  }

  /** Forgets an agent's grant (Revoke): its next connection asks again. */
  revoke(identity: Identity): void {
    this.#grants.delete(identityKey(identity));
    this.#save();
  }

  list(): Grant[] {
    return [...this.#grants.values()];
  }

  #save(): void {
    if (!this.path) return;
    const agents = [...this.#grants.values()]
      .filter((grant) => grant.kept === "always")
      .map((grant) => ({ ...grant.identity, scopes: grant.scopes, since: grant.since }));
    mkdirSync(dirname(this.path), { recursive: true });
    const temporary = `${this.path}.tmp`;
    writeFileSync(temporary, `${JSON.stringify({ version: 1, agents }, null, 2)}\n`, { mode: 0o600 });
    renameSync(temporary, this.path);
  }
}

/** A question for the person: an agent's first connection, or a scope it needs. */
export interface Ask {
  id: number;
  identity: Identity;
  /** The agent's name as shown: its client's title or name. */
  name: string;
  scope: Scope | null;
}

/** What the person answered (with the scopes the sheet's switches left on), or that nobody did. */
export type AskAnswer = { answer: Answer; scopes?: Scope[] } | { answer: "timeout" };

/** The questions waiting for the person; the shell draws the first, and answers it. */
export class Asker {
  #next = 1;
  #waiting: { ask: Ask; resolve: (answer: AskAnswer) => void; timer: ReturnType<typeof setTimeout> }[] = [];
  #listeners = new Set<(asks: Ask[]) => void>();

  constructor(private readonly timeoutMs = 120_000) {}

  /** Asks; the same question already waiting is joined, not asked twice. */
  ask(identity: Identity, name: string, scope: Scope | null): Promise<AskAnswer> {
    const same = this.#waiting.find((w) => identityKey(w.ask.identity) === identityKey(identity) && w.ask.scope === scope);
    if (same) {
      return new Promise((resolve) => {
        const previous = same.resolve;
        same.resolve = (answer) => {
          previous(answer);
          resolve(answer);
        };
      });
    }
    return new Promise((resolve) => {
      const ask: Ask = { id: this.#next++, identity, name, scope };
      const timer = setTimeout(() => this.#settle(ask.id, { answer: "timeout" }), this.timeoutMs);
      this.#waiting.push({ ask, resolve, timer });
      this.#changed();
    });
  }

  answer(id: number, answer: Answer, scopes?: Scope[]): void {
    this.#settle(id, scopes ? { answer, scopes } : { answer });
  }

  pending(): Ask[] {
    return this.#waiting.map((w) => w.ask);
  }

  onChange(listener: (asks: Ask[]) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #settle(id: number, answer: AskAnswer): void {
    const index = this.#waiting.findIndex((w) => w.ask.id === id);
    if (index === -1) return;
    const [waiting] = this.#waiting.splice(index, 1);
    if (!waiting) return;
    clearTimeout(waiting.timer);
    waiting.resolve(answer);
    this.#changed();
  }

  #changed(): void {
    const asks = this.pending();
    for (const listener of this.#listeners) listener(asks);
  }
}
