/**
 * Chrome's tabs as agents use them, through the host's CDP pipe: the page
 * targets (Chrome's tabs), a flattened session per tab, attached when first
 * used, Toasti's isolated world in each page for reading and element
 * numbers (page/inject.ts), trusted input (`Input.*`), and the console and
 * network logs a tab keeps once an agent with DevTools is connected.
 *
 * Tabs are named `t1`, `t2`… for the host's life (CDP's target ids are long);
 * which agent opened each is kept here too.
 */
import { CdpError, type CdpClient, type CdpEvent } from "./cdp.ts";
import { type PageReply, RefMap } from "./refs.ts";
import { pageCall } from "./script.ts";
import type { PageRequest } from "./page/inject.ts";

export interface BrowserTab {
  id: string;
  targetId: string;
  title: string;
  url: string;
  /** The agent that opened it (its key), if one did. */
  agent: string | null;
  /** When it appeared, for "the agent's newest tab". */
  since: number;
}

export interface ConsoleEntry {
  time: number;
  level: string;
  text: string;
  source: string | null;
}

export interface NetworkEntry {
  id: string;
  time: number;
  method: string;
  url: string;
  type: string;
  status: number | null;
  mimeType: string | null;
  size: number | null;
  failed: string | null;
  ms: number | null;
}

const LOG_MAX = 1000;
const LOAD_TIMEOUT_MS = 20_000;

interface Session {
  id: string;
  /** Element numbers for agents, across documents. */
  refs: RefMap;
  console: ConsoleEntry[];
  network: Map<string, NetworkEntry>;
  collecting: boolean;
}

/** `pending`, or a CdpError for `method` once `timeoutMs` passes (no limit when it is undefined). */
async function within<T>(pending: Promise<T>, timeoutMs: number | undefined, method: string): Promise<T> {
  if (timeoutMs === undefined) return pending;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new CdpError(method, -1, `no answer in ${Math.round(timeoutMs / 1000)} s`)), timeoutMs);
  });
  try {
    return await Promise.race([pending, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** How long an agent's first DevTools call waits for every tab's logs to start. */
const COLLECT_WAIT_MS = 2000;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * What a tool call refuses, the agent's to fix; `code` is stable for scripts
 * (`toasti --json` prints it): no_tab, no_element, crashed, hung,
 * bad_address, bad_arguments, script_threw, no_picture, refused.
 */
export class Refusal extends Error {
  constructor(
    message: string,
    readonly code: string = "refused",
  ) {
    super(message);
  }
}

export class CdpBrowser {
  readonly #client: CdpClient;
  #tabs = new Map<string, BrowserTab>();
  #byAlias = new Map<string, string>();
  #next = 1;
  #sessions = new Map<string, Promise<Session>>();
  #bySession = new Map<string, Session>();
  #collecting = false;
  /** Targets whose renderer crashed (`Target.targetCrashed`), until their page answers again. */
  #crashed = new Set<string>();
  #listeners = new Set<() => void>();
  #popups = new Set<(tab: BrowserTab) => void>();
  /** Tabs a page in an agent's tab opened, as Chrome makes them (they carry the agent). */
  onAgentPopup(listener: (tab: BrowserTab) => void): () => void {
    this.#popups.add(listener);
    return () => this.#popups.delete(listener);
  }

  /** Fires when a tab comes, goes or changes. */
  onChange(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  constructor(client: CdpClient) {
    this.#client = client;
    client.on((event) => this.#event(event));
  }

  async start(): Promise<void> {
    await this.#client.send("Target.setDiscoverTargets", { discover: true });
  }

  #event(event: CdpEvent): void {
    const p = event.params;
    switch (event.method) {
      case "Target.targetCreated":
      case "Target.targetInfoChanged": {
        // biome-ignore lint/suspicious/noExplicitAny: CDP's TargetInfo
        const info = p.targetInfo as any;
        if (info.type !== "page" || info.subtype || String(info.url).startsWith("devtools://")) return;
        const known = this.#tabs.get(info.targetId);
        if (known) {
          known.title = info.title;
          known.url = info.url;
        } else {
          const id = `t${this.#next++}`;
          // A tab a page in an agent's tab opened (a link to a new tab, window.open) is the agent's too.
          const opener = info.openerId ? this.#tabs.get(String(info.openerId)) : undefined;
          const tab: BrowserTab = { id, targetId: info.targetId, title: info.title, url: info.url, agent: opener?.agent ?? null, since: Date.now() };
          this.#byAlias.set(id, info.targetId);
          this.#tabs.set(info.targetId, tab);
          if (this.#collecting) void this.#session(info.targetId).catch(() => {});
          if (tab.agent !== null) for (const listener of this.#popups) listener(tab);
        }
        this.#changed();
        return;
      }
      case "Target.targetCrashed":
        this.#crashed.add(String(p.targetId));
        return;
      case "Target.targetDestroyed": {
        this.#crashed.delete(String(p.targetId));
        const tab = this.#tabs.get(String(p.targetId));
        if (!tab) return;
        this.#tabs.delete(tab.targetId);
        this.#byAlias.delete(tab.id);
        this.#sessions.delete(tab.targetId);
        this.#changed();
        return;
      }
      case "Target.detachedFromTarget": {
        const session = this.#bySession.get(String(p.sessionId));
        if (!session) return;
        this.#bySession.delete(session.id);
        for (const [target, pending] of this.#sessions) {
          void pending.then((s) => s === session && this.#sessions.delete(target)).catch(() => {});
        }
        return;
      }
    }
    if (event.sessionId) {
      const session = this.#bySession.get(event.sessionId);
      if (session) this.#sessionEvent(session, event);
    }
  }

  #changed(): void {
    for (const listener of this.#listeners) listener();
  }

  #sessionEvent(session: Session, event: CdpEvent): void {
    // biome-ignore lint/suspicious/noExplicitAny: CDP's event shapes, read loosely
    const p = event.params as any;
    const push = (entry: ConsoleEntry) => {
      session.console.push(entry);
      if (session.console.length > LOG_MAX) session.console.shift();
    };
    switch (event.method) {
      case "Runtime.consoleAPICalled": {
        // biome-ignore lint/suspicious/noExplicitAny: RemoteObject
        const text = (p.args ?? []).map((arg: any) => (arg.value !== undefined ? (typeof arg.value === "string" ? arg.value : JSON.stringify(arg.value)) : (arg.description ?? arg.type))).join(" ");
        const frame = p.stackTrace?.callFrames?.[0];
        push({ time: p.timestamp ?? Date.now(), level: p.type === "warning" ? "warning" : p.type, text, source: frame ? `${frame.url}:${frame.lineNumber + 1}` : null });
        return;
      }
      case "Runtime.exceptionThrown": {
        const d = p.exceptionDetails ?? {};
        const text = d.exception?.description ?? d.text ?? "Uncaught";
        push({ time: p.timestamp ?? Date.now(), level: "error", text, source: d.url ? `${d.url}:${(d.lineNumber ?? 0) + 1}` : null });
        return;
      }
      case "Log.entryAdded": {
        const e = p.entry ?? {};
        push({ time: e.timestamp ?? Date.now(), level: e.level ?? "info", text: `[${e.source}] ${e.text}`, source: e.url ? `${e.url}${e.lineNumber !== undefined ? `:${e.lineNumber + 1}` : ""}` : null });
        return;
      }
      case "Network.requestWillBeSent": {
        const entry: NetworkEntry = {
          id: p.requestId,
          time: Date.now(),
          method: p.request?.method ?? "GET",
          url: p.request?.url ?? "",
          type: p.type ?? "Other",
          status: null,
          mimeType: null,
          size: null,
          failed: null,
          ms: null,
        };
        session.network.set(p.requestId, entry);
        if (session.network.size > LOG_MAX) session.network.delete(session.network.keys().next().value as string);
        return;
      }
      case "Network.responseReceived": {
        const entry = session.network.get(p.requestId);
        if (entry) {
          entry.status = p.response?.status ?? null;
          entry.mimeType = p.response?.mimeType ?? null;
          entry.type = p.type ?? entry.type;
        }
        return;
      }
      case "Network.loadingFinished": {
        const entry = session.network.get(p.requestId);
        if (entry) {
          entry.size = p.encodedDataLength ?? null;
          entry.ms = Date.now() - entry.time;
        }
        return;
      }
      case "Network.loadingFailed": {
        const entry = session.network.get(p.requestId);
        if (entry) {
          entry.failed = p.canceled ? "canceled" : (p.errorText ?? "failed");
          entry.ms = Date.now() - entry.time;
        }
        return;
      }
    }
  }

  /** Titles and addresses as Chrome has them now (a title change isn't always an event). */
  async refresh(): Promise<void> {
    const { targetInfos } = await this.#client.send("Target.getTargets");
    for (const info of targetInfos as { targetId: string; title: string; url: string }[]) {
      const tab = this.#tabs.get(info.targetId);
      if (tab) {
        tab.title = info.title;
        tab.url = info.url;
      }
    }
  }

  list(): BrowserTab[] {
    return [...this.#tabs.values()].sort((a, b) => a.since - b.since);
  }

  /** A tab by its `t` id (or CDP's target id). */
  tab(id: string): BrowserTab {
    const target = this.#byAlias.get(id) ?? id;
    const tab = this.#tabs.get(target);
    if (!tab) throw new Refusal(`No tab ${JSON.stringify(id)}; list_tabs names them.`, "no_tab");
    return tab;
  }

  /**
   * The tab showing a page to the person (their window's front tab), when
   * the shell doesn't say (`ToolHost.shown`): every tab is asked at once, and
   * the first visible one in `list()` order is the answer. A tab that doesn't
   * answer (one session restore hasn't loaded yet, which Chrome loads only
   * once shown) costs the one 2 s limit, not 2 s each (asked in turn, 40
   * restored tabs took 34 s).
   */
  async front(): Promise<BrowserTab | null> {
    // A crashed page isn't the one shown working.
    const tabs = this.list().filter((tab) => !this.#crashed.has(tab.targetId));
    const visible = await Promise.all(
      tabs.map((tab) =>
        this.send(tab, "Runtime.evaluate", { expression: "document.visibilityState", returnByValue: true }, 2000).then(
          (r) => r.result?.value === "visible",
          () => false,
        ),
      ),
    );
    return tabs.find((_, i) => visible[i]) ?? null;
  }

  /** The session of a tab, attached once. */
  #session(targetId: string): Promise<Session> {
    let pending = this.#sessions.get(targetId);
    if (!pending) {
      pending = (async () => {
        const { sessionId } = await this.#client.send("Target.attachToTarget", { targetId, flatten: true });
        const session: Session = { id: sessionId, refs: new RefMap(), console: [], network: new Map(), collecting: false };
        this.#bySession.set(sessionId, session);
        await this.#client.send("Page.enable", {}, sessionId);
        if (this.#collecting) await this.#collect(session);
        return session;
      })();
      this.#sessions.set(targetId, pending);
      pending.catch(() => this.#sessions.delete(targetId));
    }
    return pending;
  }

  async #collect(session: Session): Promise<void> {
    if (session.collecting) return;
    session.collecting = true;
    await Promise.all([
      this.#client.send("Runtime.enable", {}, session.id),
      this.#client.send("Log.enable", {}, session.id),
      this.#client.send("Network.enable", { maxTotalBufferSize: 0, maxResourceBufferSize: 0 }, session.id),
    ]);
  }

  /** From now on every tab keeps its console and network log (an agent with DevTools came). */
  async collect(waitMs = COLLECT_WAIT_MS): Promise<void> {
    if (this.#collecting) return;
    this.#collecting = true;
    const all = Promise.all(this.list().map((tab) => this.#session(tab.targetId).then((s) => this.#collect(s)).catch(() => {})));
    // A crashed or hung tab never answers: the call that started this doesn't wait for it.
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([all, new Promise<void>((resolve) => (timer = setTimeout(resolve, waitMs)))]);
    clearTimeout(timer);
  }

  async send(tab: BrowserTab, method: string, params: Record<string, unknown> = {}, timeoutMs?: number) {
    // Attaching to a dead page waits on Page.enable: the call's one wait covers attaching and answering.
    const started = performance.now();
    const session = await within(this.#session(tab.targetId), timeoutMs, method);
    const left = timeoutMs === undefined ? undefined : Math.max(1, timeoutMs - (performance.now() - started));
    return this.#client.send(method, params, session.id, left);
  }

  /**
   * Whether the tab's page can answer a trivial script: `ok`; `crashed`
   * when it doesn't and Chrome said its renderer died (Chrome may say so
   * late, as the tab loads again, so a page that answers is ok whatever was
   * said); `hung` when it gets no answer within `timeoutMs` (a crash Chrome
   * hasn't reported, or a busy page). Each call's own wait is 30 s.
   */
  async responsive(tab: BrowserTab, timeoutMs = 3000): Promise<"ok" | "crashed" | "hung"> {
    // A page Chrome said crashed gets a short wait: it answers at once once it has loaded again.
    const crashed = this.#crashed.has(tab.targetId);
    try {
      await this.send(tab, "Runtime.evaluate", { expression: "0", returnByValue: true }, crashed ? Math.min(500, timeoutMs) : timeoutMs);
      this.#crashed.delete(tab.targetId);
      return "ok";
    } catch (error) {
      if (this.#crashed.has(tab.targetId)) return "crashed";
      return error instanceof CdpError && error.code === -1 ? "hung" : "ok";
    }
  }

  /** One request to the page side, in Toasti's isolated world of the tab's main frame. */
  async page(tab: BrowserTab, request: PageRequest, timeoutMs = 15_000): Promise<PageReply> {
    const { frameTree } = await this.send(tab, "Page.getFrameTree");
    const { executionContextId } = await this.send(tab, "Page.createIsolatedWorld", {
      frameId: frameTree.frame.id,
      worldName: "toasti",
      grantUniveralAccess: false,
    });
    const answer = await this.send(
      tab,
      "Runtime.evaluate",
      { expression: await pageCall(request), contextId: executionContextId, awaitPromise: true, returnByValue: true },
      timeoutMs,
    );
    if (answer.exceptionDetails) throw new Error(answer.exceptionDetails.exception?.description ?? answer.exceptionDetails.text);
    const reply = answer.result?.value as PageReply | undefined;
    if (!reply) throw new Error("the page didn't answer");
    if (!reply.ok) throw reply.refused ? new Refusal(String(reply.error)) : new Error(String(reply.error));
    return reply;
  }

  async refs(tab: BrowserTab): Promise<RefMap> {
    return (await this.#session(tab.targetId)).refs;
  }

  async consoleLog(tab: BrowserTab): Promise<ConsoleEntry[]> {
    const session = await this.#session(tab.targetId);
    await this.#collect(session);
    return session.console;
  }

  async networkLog(tab: BrowserTab): Promise<NetworkEntry[]> {
    const session = await this.#session(tab.targetId);
    await this.#collect(session);
    return [...session.network.values()];
  }

  /** Watches for the tab's next load event (or the time out): `loaded` is true when it came; `cancel` stops watching. */
  async #nextLoad(tab: BrowserTab, timeoutMs: number): Promise<{ loaded: Promise<boolean>; started: () => boolean; cancel: () => void }> {
    const session = await this.#session(tab.targetId);
    let started = false;
    let done: (loaded: boolean) => void = () => {};
    const loaded = new Promise<boolean>((resolve) => {
      done = (value) => {
        clearTimeout(timer);
        stop();
        resolve(value);
      };
    });
    const stop = this.#client.on((event) => {
      if (event.sessionId !== session.id) return;
      if (event.method === "Page.frameStartedLoading") started = true;
      if (event.method === "Page.loadEventFired") done(true);
    });
    const timer = setTimeout(() => done(false), timeoutMs);
    return { loaded, started: () => started, cancel: () => done(false) };
  }

  /** Runs `act`, then waits out a load it started (if one starts within a moment). */
  async settled(tab: BrowserTab, act: () => Promise<unknown>): Promise<{ navigated: boolean; loaded: boolean }> {
    const load = await this.#nextLoad(tab, LOAD_TIMEOUT_MS);
    try {
      await act();
      await sleep(350);
    } catch (error) {
      load.cancel();
      throw error;
    }
    if (!load.started()) {
      load.cancel();
      return { navigated: false, loaded: true };
    }
    return { navigated: true, loaded: await load.loaded };
  }

  async navigate(tab: BrowserTab, url: string): Promise<{ loaded: boolean; error: string | null }> {
    const load = await this.#nextLoad(tab, LOAD_TIMEOUT_MS);
    const result = await this.send(tab, "Page.navigate", { url }).catch((error: unknown) => {
      load.cancel();
      throw error;
    });
    // An error page, or a same-document navigation (a #fragment): no load to wait for.
    if (result.errorText || !result.loaderId) {
      load.cancel();
      return { loaded: !result.errorText, error: result.errorText ?? null };
    }
    return { loaded: await load.loaded, error: null };
  }

  async history(tab: BrowserTab, delta: -1 | 1): Promise<boolean> {
    const { currentIndex, entries } = await this.send(tab, "Page.getNavigationHistory");
    const entry = entries[currentIndex + delta];
    if (!entry) return false;
    await this.settled(tab, () => this.send(tab, "Page.navigateToHistoryEntry", { entryId: entry.id }));
    return true;
  }

  async reload(tab: BrowserTab): Promise<boolean> {
    const load = await this.#nextLoad(tab, LOAD_TIMEOUT_MS);
    await this.send(tab, "Page.reload", {}).catch((error: unknown) => {
      load.cancel();
      throw error;
    });
    return await load.loaded;
  }

  /** A new tab, in the background; the agent's when `agent` is given. `created` hears of it before it loads. */
  async open(url: string, agent: string | null, created?: (tab: BrowserTab) => void, background = true): Promise<BrowserTab> {
    const { targetId } = await this.#client.send("Target.createTarget", { url: "about:blank", background });
    // The created event may come just after the answer.
    for (let i = 0; i < 50 && !this.#tabs.has(targetId); i++) await sleep(20);
    const tab = this.#tabs.get(targetId);
    if (!tab) throw new Error("Chrome opened the tab, but it never showed up");
    tab.agent = agent;
    created?.(tab);
    this.#changed();
    if (url !== "about:blank") await this.navigate(tab, url);
    return tab;
  }

  async close(tab: BrowserTab): Promise<void> {
    await this.#client.send("Target.closeTarget", { targetId: tab.targetId });
  }

  async activate(tab: BrowserTab): Promise<void> {
    await this.#client.send("Target.activateTarget", { targetId: tab.targetId });
  }

  async title(tab: BrowserTab): Promise<{ title: string; url: string }> {
    const { targetInfo } = await this.#client.send("Target.getTargetInfo", { targetId: tab.targetId });
    return { title: targetInfo.title, url: targetInfo.url };
  }

  /**
   * A left click at a point of the page's viewport, as trusted input. No
   * `mouseMoved` first: moves wait for an animation frame, which a tab in
   * the background never draws (5 s, then a time out).
   */
  async click(tab: BrowserTab, x: number, y: number): Promise<void> {
    await this.#drawn(tab);
    const at = { x, y };
    await this.send(tab, "Input.dispatchMouseEvent", { type: "mousePressed", ...at, button: "left", buttons: 1, clickCount: 1 });
    await this.send(tab, "Input.dispatchMouseEvent", { type: "mouseReleased", ...at, button: "left", buttons: 0, clickCount: 1 });
  }

  /**
   * Makes a tab draw a frame now: a tab in the background runs no rendering
   * steps (scroll events, intersection observers) until it draws, so a list
   * that loads as it scrolls loads nothing (read_page's `all`).
   */
  async draw(tab: BrowserTab): Promise<void> {
    await this.#drawn(tab);
  }

  async insertText(tab: BrowserTab, text: string): Promise<void> {
    await this.#drawn(tab);
    await this.send(tab, "Input.insertText", { text });
  }

  async key(tab: BrowserTab, event: Record<string, unknown>): Promise<void> {
    if (event.type !== "keyUp" && event.type !== "char") await this.#drawn(tab);
    await this.send(tab, "Input.dispatchKeyEvent", event);
  }

  /**
   * Makes the tab draw a frame before input. A tab opened in the background
   * and never shown (an agent's, in its own Space) has drawn nothing, and
   * Chrome drops input to it: the click was "done" and nothing happened.
   * A one-pixel copy (with the screenshot's invisible highlight as its damage)
   * makes it draw; after that, input lands even while it stays hidden.
   */
  async #drawn(tab: BrowserTab): Promise<void> {
    await this.send(tab, "DOM.enable").catch(() => {});
    await this.send(tab, "Overlay.enable").catch(() => {});
    await this.send(tab, "Overlay.highlightRect", { x: 0, y: 0, width: 1, height: 1, color: { r: 0, g: 0, b: 0, a: 0 } }).catch(() => {});
    try {
      await this.send(tab, "Page.captureScreenshot", { format: "jpeg", quality: 1, clip: { x: 0, y: 0, width: 1, height: 1, scale: 1 } }, 1_500);
    } catch {
      // A tab that can't draw still gets the input: no worse than before.
    } finally {
      await this.send(tab, "Overlay.hideHighlight").catch(() => {});
    }
  }

  async screenshot(tab: BrowserTab, format: "png" | "jpeg", fullPage: boolean): Promise<string> {
    // A still page may draw no new frame for the copy (seen with a tab in
    // the background beside it): a transparent highlight is damage nobody
    // sees, and the frame it draws is the one copied.
    await this.send(tab, "DOM.enable").catch(() => {});
    await this.send(tab, "Overlay.enable").catch(() => {});
    await this.send(tab, "Overlay.highlightRect", { x: 0, y: 0, width: 1, height: 1, color: { r: 0, g: 0, b: 0, a: 0 } }).catch(() => {});
    try {
      return await this.#capture(tab, format, fullPage);
    } finally {
      await this.send(tab, "Overlay.hideHighlight").catch(() => {});
    }
  }

  async #capture(tab: BrowserTab, format: "png" | "jpeg", fullPage: boolean): Promise<string> {
    const { data } = await this.send(
      tab,
      "Page.captureScreenshot",
      { format, ...(format === "jpeg" ? { quality: 80 } : {}), captureBeyondViewport: fullPage },
      8_000,
    ).catch((error: unknown) => {
      if (error instanceof CdpError && error.code === -1) {
        throw new Refusal(`${tab.id} drew no picture in time: a tab in the background may not draw. switch_tab brings it in front, if the person agrees.`, "no_picture");
      }
      throw error;
    });
    return data;
  }

  /** Runs a function in the page (its own world, or Toasti's isolated one) and answers its JSON. */
  async evaluate(tab: BrowserTab, fn: string, args: unknown[], world: "page" | "isolated"): Promise<unknown> {
    let contextId: number | undefined;
    if (world === "isolated") {
      const { frameTree } = await this.send(tab, "Page.getFrameTree");
      contextId = (await this.send(tab, "Page.createIsolatedWorld", { frameId: frameTree.frame.id, worldName: "toasti-agent" })).executionContextId;
    }
    const expression = `(async () => { const f = (${fn}); return await f(...${JSON.stringify(args)}); })()`;
    const answer = await this.send(tab, "Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, ...(contextId ? { contextId } : {}) });
    if (answer.exceptionDetails) {
      throw new Refusal(`It threw: ${answer.exceptionDetails.exception?.description ?? answer.exceptionDetails.text}`, "script_threw");
    }
    return answer.result?.value;
  }
}

export { CdpError };
