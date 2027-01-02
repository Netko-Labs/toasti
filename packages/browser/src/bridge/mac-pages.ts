/** One Chromium process, one DevTools session per page. Only the visible
 * page produces frames. Chrome remains responsible for navigation and JS. */
import type { CdpClient, CdpEvent } from "../agents/cdp.ts";
import { ENGINE_NEW_TAB } from "../state/internal.ts";
import type { Dismiss, EngineCommand, EngineTab, ShellRequest } from "./protocol.ts";
import { PLACE, type Viewport } from "./mac-input.ts";
import { MacStream } from "./mac-stream.ts";
import type { MacSurface } from "./mac-surface.ts";

interface Page {
  tab: EngineTab;
  session: string;
  dialog?: number;
}

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

export class MacPages {
  #pages = new Map<string, Page>();
  #next = 0;
  #active?: Page;
  #stream: MacStream;
  #nextDialog = 0;
  #operations = Promise.resolve();
  #scheme: "dark" | "light";
  #stopped = false;
  #unsubscribe: () => void;
  #titles?: ReturnType<typeof setTimeout>;

  constructor(
    private readonly cdp: CdpClient,
    private readonly surface: MacSurface,
    private readonly tabs: (tabs: EngineTab[]) => void,
    private readonly request: (request: ShellRequest | Dismiss) => void,
    dark: boolean,
  ) {
    this.#scheme = dark ? "dark" : "light";
    this.#stream = new MacStream(cdp, surface, (op) => this.#queue(op), this.#report);
    this.#unsubscribe = cdp.on((event) => this.#event(event));
  }

  #report = (error: unknown) => {
    if (!this.#stopped) console.error("toasti: Chromium page", error instanceof Error ? error.message : error);
  };

  // Keep tab operations in order even when a click arrives while attaching.
  // Input and acknowledgments must never wait on a navigation or a dialog.
  #queue(run: () => Promise<void>) {
    this.#operations = this.#operations.then(() => this.#stopped ? undefined : run()).catch(this.#report);
  }

  #publish() {
    if (!this.#stopped) this.tabs([...this.#pages.values()].map(({ tab }) => ({ ...tab })));
  }

  async start(url?: string) {
    const { targetInfos } = await this.cdp.send("Target.getTargets");
    const initial = Array.isArray(targetInfos) && targetInfos.find((info: unknown) => record(info) && info.type === "page");
    if (!initial || typeof initial.targetId !== "string") throw new Error("Chromium did not open a page");
    const page = await this.#attach(initial.targetId, url ?? ENGINE_NEW_TAB);
    await this.cdp.send("Target.setDiscoverTargets", { discover: true, filter: [{ type: "page" }] });
    await this.#activate(page);
    await this.#navigate(page, url ?? ENGINE_NEW_TAB);
    this.#refreshTitles();
  }

  // This build emits targetInfoChanged for navigation but not for every
  // document.title change. Ask for the lightweight target list, never run
  // scripts in a page to inspect its contents.
  #refreshTitles() {
    if (this.#stopped) return;
    this.#titles = setTimeout(async () => {
      try {
        const { targetInfos } = await this.cdp.send("Target.getTargets", { filter: [{ type: "page" }] });
        if (!Array.isArray(targetInfos)) return;
        let changed = false;
        for (const info of targetInfos) {
          if (!record(info) || typeof info.targetId !== "string" || typeof info.title !== "string") continue;
          const page = this.#pages.get(info.targetId);
          if (page && page.tab.title !== info.title) {
            page.tab.title = info.title;
            changed = true;
          }
        }
        if (changed) this.#publish();
      } catch (error) {
        this.#report(error);
      } finally {
        this.#refreshTitles();
      }
    }, 500);
  }

  async #attach(target: string, url: string): Promise<Page> {
    const { sessionId } = await this.cdp.send("Target.attachToTarget", { targetId: target, flatten: true });
    if (typeof sessionId !== "string") throw new Error("Chromium did not attach to the page");
    const page: Page = {
      session: sessionId,
      tab: { id: ++this.#next, window: 1, active: false, url, title: "", target, favicon: "",
        loading: false, progress: 1, back: false, forward: false, crashed: "", muted: false, audible: false },
    };
    this.#pages.set(target, page);
    await this.cdp.send("Page.enable", {}, sessionId);
    await this.#color(page);
    return page;
  }

  #color(page: Page) {
    return this.cdp.send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-color-scheme", value: this.#scheme }],
    }, page.session);
  }

  async #activate(page: Page) {
    if (this.#active === page) return;
    if (this.#active) this.#active.tab.active = false;
    this.#active = page;
    page.tab.active = true;
    this.#publish();
    await this.#stream.activate(page.session);
  }

  resize(size: Viewport | null) {
    this.#stream.resize(size);
  }

  input(method: string, params: Record<string, unknown>) {
    const page = this.#active;
    if (!page || page.dialog || method === PLACE) return;
    if (method === "Emulation.setFocusEmulationEnabled" || this.surface.visible()) {
      this.cdp.send(method, params, page.session).catch(this.#report);
    }
  }

  async #navigate(page: Page, url: string) {
    const { errorText } = await this.cdp.send("Page.navigate", { url }, page.session);
    if (errorText) await this.#history(page);
  }

  async #history(page: Page, move = 0) {
    const { currentIndex, entries } = await this.cdp.send("Page.getNavigationHistory", {}, page.session);
    if (!Number.isInteger(currentIndex) || !Array.isArray(entries) || !this.#pages.has(page.tab.target)) return;
    // The headless process and newly created targets start at a synthetic
    // about:blank. Never offer Back to that empty bootstrap entry.
    const first = entries[0]?.url === "about:blank" ? 1 : 0;
    page.tab.back = currentIndex > first;
    page.tab.forward = currentIndex + 1 < entries.length;
    if (move) {
      if (currentIndex + move < first) return;
      const entryId = entries[currentIndex + move]?.id;
      if (typeof entryId === "number") await this.cdp.send("Page.navigateToHistoryEntry", { entryId }, page.session);
    } else this.#publish();
  }

  command(command: EngineCommand) {
    if (command.type === "answer") {
      const page = [...this.#pages.values()].find((p) => p.dialog === command.id);
      if (page) this.cdp.send("Page.handleJavaScriptDialog", {
        accept: command.accept === true, promptText: command.text ?? "",
      }, page.session).catch(this.#report);
      return;
    }
    this.#queue(async () => {
      if (command.type === "colorScheme") {
        this.#scheme = command.scheme;
        await Promise.all([...this.#pages.values()].map((page) => this.#color(page)));
        return;
      }
      if (command.type === "go" && command.tab === undefined) {
        const { targetId } = await this.cdp.send("Target.createTarget", { url: "about:blank", background: true });
        if (typeof targetId !== "string") throw new Error("Chromium did not create a page");
        const page = await this.#attach(targetId, command.url);
        if (!command.background) await this.#activate(page);
        else this.#publish();
        return this.#navigate(page, command.url);
      }
      if (!("tab" in command)) return;
      const page = [...this.#pages.values()].find((p) => p.tab.id === command.tab);
      if (!page) return;
      switch (command.type) {
        case "activate": return this.#activate(page);
        case "go": return this.#navigate(page, command.url);
        case "close":
          if (this.#pages.size === 1) return this.#navigate(page, ENGINE_NEW_TAB);
          await this.cdp.send("Target.closeTarget", { targetId: page.tab.target });
          return this.#remove(page);
        case "back": return this.#history(page, -1);
        case "forward": return this.#history(page, 1);
        case "reload": await this.cdp.send("Page.reload", {}, page.session); break;
        case "stop": await this.cdp.send("Page.stopLoading", {}, page.session); break;
      }
    });
  }

  async #remove(page: Page) {
    if (!this.#pages.delete(page.tab.target)) return;
    this.#stream.removed(page.session);
    if (page.dialog) this.request({ type: "dismiss", id: page.dialog });
    if (page === this.#active) {
      this.#active = undefined;
      const next = [...this.#pages.values()].at(-1);
      if (next) return this.#activate(next);
    }
    this.#publish();
  }

  #event({ sessionId, method, params }: CdpEvent) {
    if (method === "Page.screencastFrame" && sessionId) return this.#stream.frame(sessionId, params);
    const info = params.targetInfo;
    if (record(info) && info.type === "page" && typeof info.targetId === "string") {
      const target = info.targetId;
      const known = this.#pages.get(target);
      if (method === "Target.targetCreated" && !known && info.openerId) {
        const url = typeof info.url === "string" ? info.url : "";
        this.#queue(async () => {
          if (!this.#pages.has(target)) await this.#activate(await this.#attach(target, url));
        });
      } else if (known && method === "Target.targetInfoChanged") {
        if (typeof info.title === "string") known.tab.title = info.title;
        if (typeof info.url === "string") known.tab.url = info.url;
        this.#publish();
      }
      return;
    }
    const page = typeof params.targetId === "string" ? this.#pages.get(params.targetId)
      : [...this.#pages.values()].find((p) => p.session === sessionId);
    if (!page) return;
    switch (method) {
      case "Target.targetDestroyed":
        this.#queue(() => this.#remove(page));
        return;
      case "Target.targetCrashed":
        page.tab.crashed = "crashed";
        page.tab.loading = false;
        break;
      case "Page.frameStartedLoading":
        page.tab.crashed = "";
        page.tab.loading = true;
        page.tab.progress = 0.15;
        break;
      case "Page.frameNavigated":
        if (!record(params.frame) || params.frame.parentId) return;
        if (typeof params.frame.url === "string") page.tab.url = params.frame.url;
        page.tab.progress = 0.65;
        break;
      case "Page.navigatedWithinDocument":
      case "Page.loadEventFired":
      case "Page.frameStoppedLoading":
        page.tab.loading = false;
        page.tab.progress = 1;
        this.#history(page).catch(this.#report);
        break;
      case "Page.javascriptDialogOpening": {
        const kind = params.type;
        if (kind !== "confirm" && kind !== "alert" && kind !== "prompt" && kind !== "beforeunload") return;
        page.dialog = ++this.#nextDialog;
        this.request({ type: "dialog", id: page.dialog, tab: page.tab.id, kind, title: String(params.url ?? ""),
          message: String(params.message ?? ""), default: String(params.defaultPrompt ?? ""), reload: false });
        return;
      }
      case "Page.javascriptDialogClosed":
        if (page.dialog) this.request({ type: "dismiss", id: page.dialog });
        page.dialog = undefined;
        return;
      default: return;
    }
    this.#publish();
  }

  dispose() {
    this.#stopped = true;
    this.#stream.dispose();
    clearTimeout(this.#titles);
    this.#unsubscribe();
  }
}
