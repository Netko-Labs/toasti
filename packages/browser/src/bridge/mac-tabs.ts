/**
 * The shell's tabs over Chromium's on macOS. Chromium there keeps no session, so a tab from the
 * last run waits here, unloaded, until the person shows it. Chromium numbers its pages from 1 in
 * every process; a tab's id here outlives them, so the shell keeps its place.
 */
import type { EngineCommand, EngineTab } from "./protocol.ts";

/** A tab to open again: its address, how it looked, and whether it is the one to show first. */
export interface ReopenedTab {
  url: string;
  title?: string;
  /** A `data:` URL, as `EngineTab.favicon`. */
  icon?: string;
  front?: boolean;
}

interface Entry {
  tab: EngineTab;
  /** Chromium's id for it; missing while it waits. */
  page?: number;
  /** Set from asking Chromium for the page until it reports it: what to do with it then. */
  opening?: EngineCommand[];
  /** How it looked before it loaded again. */
  look?: Pick<EngineTab, "url" | "title" | "favicon">;
}

function waitingTab(id: number, { url, title = "", icon = "" }: ReopenedTab): EngineTab {
  return {
    id, url, title, favicon: icon, window: 1, active: false, loading: false, progress: 1, back: false,
    forward: false, crashed: "", target: "", audible: false, muted: false,
  };
}

export class MacTabs {
  #entries: Entry[];
  #front?: Entry;
  #next = 0;
  /** Chromium closes no last page: closed while others wait, it stays blank and hidden until one opens. */
  #spare?: number;

  constructor(
    private readonly publish: (tabs: EngineTab[]) => void,
    private readonly send: (command: EngineCommand) => void,
    reopened: readonly ReopenedTab[] = [],
  ) {
    this.#entries = reopened.map((tab) => ({ tab: waitingTab(++this.#next, tab) }));
    this.#front = this.#entries[reopened.findIndex((tab) => tab.front)];
  }

  /** A Chromium starts, the first or one after a crash: every tab waits again. Gives the address it opens first. */
  begin(): string | undefined {
    this.#spare = undefined;
    // The developer tools went with it; their page comes back.
    const inspected = this.#front?.tab.inspects;
    this.#entries = this.#entries.filter(({ tab }) => tab.inspects === undefined);
    if (inspected !== undefined) this.#front = this.#entries.find(({ tab }) => tab.id === inspected);
    for (const entry of this.#entries) {
      const { id, url, title, favicon, muted } = entry.tab;
      entry.page = undefined;
      entry.opening = undefined;
      entry.tab = { ...waitingTab(id, { url, title, icon: favicon }), muted };
    }
    if (!this.#front) return undefined;
    this.#expect(this.#front);
    return this.#front.tab.url;
  }

  /** Chromium's pages, as it reports them. */
  report(pages: readonly EngineTab[]): void {
    if (this.#spare !== undefined && !pages.some((page) => page.id === this.#spare)) this.#spare = undefined;
    const known = new Set([this.#spare, ...this.#entries.map((entry) => entry.page)]);
    const opened = pages.filter((page) => !known.has(page.id)).map((page) => this.#adopt(page));
    this.#entries = this.#entries.filter((entry) => entry.page === undefined || pages.some((page) => page.id === entry.page));
    for (const page of pages) {
      const entry = this.#entries.find((e) => e.page === page.id);
      if (entry) entry.tab = this.#dress(entry, page);
    }
    this.#front = this.#entries.find((entry) => entry.tab.active);
    this.#publish();
    if (this.#front && this.#spare !== undefined) this.send({ type: "close", tab: this.#spare });
    for (const { entry, commands } of opened) for (const command of commands) this.#toPage(entry, command);
  }

  command(command: EngineCommand): void {
    if (!("tab" in command) || command.tab === undefined) return this.send(command);
    const entry = this.#entries.find(({ tab }) => tab.id === command.tab);
    if (!entry) return;
    if (entry.page !== undefined) return this.#toPage(entry, command);
    if (entry.opening) {
      entry.opening.push(command);
      return;
    }
    switch (command.type) {
      case "close":
        return this.#drop(entry);
      case "mute":
        entry.tab = { ...entry.tab, muted: command.muted };
        return this.#publish();
      case "go":
        entry.tab = waitingTab(entry.tab.id, { url: command.url });
        return this.#open(entry, command.background);
      case "activate":
        return this.#open(entry);
      case "reload":
        return this.#open(entry, true);
      case "devtools":
        return this.#open(entry, false, command);
    }
  }

  /** The shell's id for Chromium's page; 0 for one it doesn't show. */
  idOf(page: number): number {
    return this.#entries.find((entry) => entry.page === page)?.tab.id ?? 0;
  }

  #publish(): void {
    this.publish(this.#entries.map(({ tab }) => tab));
  }

  #drop(entry: Entry): void {
    this.#entries = this.#entries.filter((e) => e !== entry);
    this.#publish();
  }

  #expect(entry: Entry): void {
    const { id, url, title, favicon, muted } = entry.tab;
    entry.look = { url, title, favicon };
    entry.opening = muted ? [{ type: "mute", tab: id, muted }] : [];
  }

  #open(entry: Entry, background?: boolean, then?: EngineCommand): void {
    this.#expect(entry);
    if (then) entry.opening?.push(then);
    this.send({ type: "go", url: entry.tab.url, ...(background ? { background } : {}) });
  }

  #toPage(entry: Entry, command: EngineCommand): void {
    const isLastPage = this.#spare === undefined && this.#entries.every((e) => e === entry || e.page === undefined);
    this.send({ ...command, tab: entry.page } as EngineCommand);
    if (command.type !== "close" || !isLastPage || this.#entries.length === 1) return;
    this.#spare = entry.page;
    this.#drop(entry);
  }

  /** A page Chromium made: the waiting tab it was asked for (by address, else the oldest), or a new one. */
  #adopt(page: EngineTab): { entry: Entry; commands: EngineCommand[] } {
    const asked = page.inspects === undefined ? this.#entries.filter((entry) => entry.opening) : [];
    let entry = asked.find(({ tab }) => tab.url === page.url) ?? asked[0];
    if (!entry) {
      entry = { tab: { ...page, id: ++this.#next } };
      this.#entries.push(entry);
    }
    const commands = entry.opening ?? [];
    entry.page = page.id;
    entry.opening = undefined;
    return { entry, commands };
  }

  /** Chromium's word on a tab, with its old title and icon until the page has its own. */
  #dress(entry: Entry, page: EngineTab): EngineTab {
    if (page.url !== entry.look?.url) entry.look = undefined;
    const { look } = entry;
    const { inspects, ...rest } = page;
    const isUntitled = page.loading || !page.title;
    return {
      ...rest,
      ...(inspects !== undefined ? { inspects: this.idOf(inspects) } : {}),
      id: entry.tab.id,
      title: (isUntitled && look?.title) || page.title,
      favicon: page.favicon || look?.favicon || "",
    };
  }
}
