/**
 * The Chrome DevTools Protocol over `--remote-debugging-pipe` (docs/agents.md,
 * decision 5): Chrome reads commands on its fd 3 and writes answers and
 * events on its fd 4, each message one JSON object ended by a NUL byte. One
 * pipe carries the whole browser; a tab is a flattened session
 * (`Target.attachToTarget {flatten: true}`), named by `sessionId` on each
 * message. Agents never get the pipe: the host answers them through it.
 */
import { closeSync, writeSync } from "node:fs";

/** Splits Chrome's stream into messages at each NUL, keeping an unfinished end for the next chunk. */
export class CdpFramer {
  #pending: Uint8Array[] = [];
  #decoder = new TextDecoder();

  push(chunk: Uint8Array): string[] {
    const out: string[] = [];
    let start = 0;
    for (let i = 0; i < chunk.length; i++) {
      if (chunk[i] !== 0) continue;
      const part = chunk.subarray(start, i);
      if (this.#pending.length > 0) {
        this.#pending.push(part);
        out.push(this.#decoder.decode(concat(this.#pending)));
        this.#pending = [];
      } else {
        out.push(this.#decoder.decode(part));
      }
      start = i + 1;
    }
    // Copied: the reader may reuse its buffer.
    if (start < chunk.length) this.#pending.push(chunk.slice(start));
    return out.filter((message) => message.length > 0);
  }
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/** One message to Chrome: its JSON and the NUL that ends it. */
export function encodeCdp(message: CdpRequest): Uint8Array {
  return new TextEncoder().encode(`${JSON.stringify(message)}\0`);
}

export interface CdpRequest {
  id: number;
  method: string;
  params?: Record<string, unknown>;
  sessionId?: string;
}

export interface CdpEvent {
  method: string;
  params: Record<string, unknown>;
  sessionId?: string;
}

export class CdpError extends Error {
  constructor(
    readonly method: string,
    readonly code: number,
    message: string,
  ) {
    super(`${method}: ${message}`);
  }
}

// biome-ignore lint/suspicious/noExplicitAny: CDP's results are typed where they're read.
type Result = any;

/** Commands with answers matched by id, and events to listeners; the transport is the caller's. */
export class CdpClient {
  #next = 1;
  #waiting = new Map<number, { method: string; resolve: (value: Result) => void; reject: (error: Error) => void }>();
  #listeners = new Set<(event: CdpEvent) => void>();
  #closed: Error | null = null;
  #onClosed: () => void = () => {};
  /** Resolves when the pipe closes (or `close` is called). */
  readonly closed = new Promise<void>((resolve) => {
    this.#onClosed = resolve;
  });

  constructor(private readonly write: (bytes: Uint8Array) => void) {}

  send(method: string, params: Record<string, unknown> = {}, sessionId?: string, timeoutMs = 30_000): Promise<Result> {
    if (this.#closed) return Promise.reject(this.#closed);
    const id = this.#next++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#waiting.delete(id);
        reject(new CdpError(method, -1, `no answer in ${Math.round(timeoutMs / 1000)} s`));
      }, timeoutMs);
      this.#waiting.set(id, {
        method,
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
      try {
        this.write(encodeCdp(sessionId ? { id, method, params, sessionId } : { id, method, params }));
      } catch (error) {
        this.#waiting.get(id)?.reject(error instanceof Error ? error : new Error(String(error)));
        this.#waiting.delete(id);
      }
    });
  }

  on(listener: (event: CdpEvent) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** One message from Chrome. */
  receive(text: string): void {
    let message: Record<string, unknown>;
    try {
      message = JSON.parse(text);
    } catch {
      return;
    }
    if (typeof message.id === "number") {
      const waiting = this.#waiting.get(message.id);
      if (!waiting) return;
      this.#waiting.delete(message.id);
      const error = message.error as { code?: number; message?: string } | undefined;
      if (error) waiting.reject(new CdpError(waiting.method, error.code ?? 0, error.message ?? "failed"));
      else waiting.resolve(message.result ?? {});
      return;
    }
    if (typeof message.method === "string") {
      const event: CdpEvent = {
        method: message.method,
        params: (message.params as Record<string, unknown>) ?? {},
        ...(typeof message.sessionId === "string" ? { sessionId: message.sessionId } : {}),
      };
      for (const listener of this.#listeners) listener(event);
    }
  }

  /** The pipe closed (Chrome quit): every waiting command fails, and later ones too. */
  close(reason = "Chrome closed the DevTools pipe"): void {
    if (this.#closed) return;
    this.#closed = new Error(reason);
    this.#onClosed();
    for (const waiting of this.#waiting.values()) waiting.reject(this.#closed);
    this.#waiting.clear();
  }
}

/** The fds Chrome's pipe is on, from the host's side: where to write its fd 3, where to read its fd 4. */
export interface CdpPipe {
  write: number;
  read: number;
}

/** A client on Chrome's pipe; reading stops when Chrome closes it. */
export function connectPipe(pipe: CdpPipe): CdpClient {
  const client = new CdpClient((bytes) => {
    let at = 0;
    while (at < bytes.length) at += writeSync(pipe.write, bytes, at);
  });
  const framer = new CdpFramer();
  (async () => {
    const reader = Bun.file(pipe.read).stream().getReader();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      for (const message of framer.push(value)) client.receive(message);
    }
  })()
    .catch(() => {})
    .finally(() => {
      client.close();
      try {
        closeSync(pipe.write);
      } catch {}
    });
  return client;
}
