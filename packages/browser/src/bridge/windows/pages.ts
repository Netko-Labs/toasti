/** WinPerf uses stock Chromium's page targets. Toasti owns the window, tab
 * strip and all internal pages. Only the visible target sends frames. */
import { CdpError, type CdpClient, type CdpEvent } from "../../agents/cdp.ts";
import { ENGINE_NEW_TAB } from "../../state/internal.ts";
import type { EngineCommand, EngineTab } from "../protocol.ts";
import type { Viewport } from "./embed.ts";

interface Target { targetId: string; type: string; title: string; url: string; openerId?: string }
interface Page { tab: EngineTab; session: string; revision: number }
interface History { currentIndex: number; entries: { id: number; url: string; title: string }[] }

export class Pages {
  private pages = new Map<string, Page>();
  private active?: Page;
  private next = 1;
  private viewport?: Viewport;
  private scheme: string;
  private queue = Promise.resolve();
  private casting?: Page;
  private stopped = false;

  constructor(
    private cdp: CdpClient,
    private report: (tabs: EngineTab[]) => void,
    private frame: (data: string, done: () => void) => void,
    dark: boolean,
  ) {
    this.scheme = dark ? "dark" : "light";
    cdp.on((event) => this.event(event));
  }

  stop(): void {
    this.stopped = true;
  }

  private publish(): void {
    if (this.stopped) return;
    this.report(Array.from(this.pages.values(), (p) => ({ ...p.tab, active: this.active === p })));
  }

  private enqueue(work: () => Promise<void>): void {
    this.queue = this.queue.then(() => this.stopped ? undefined : work()).catch((error) => console.error("Toasti page:", error.message));
  }

  async start(newTab: boolean): Promise<void> {
    const { targetInfos }: { targetInfos: Target[] } = await this.cdp.send("Target.getTargets", {}, undefined, 90000);
    const targets = targetInfos.filter((info) => info.type === "page");
    if (targets.length === 0) await this.create(ENGINE_NEW_TAB, false);
    for (const target of targets) await this.attach(target, !this.active);
    // On the command line Chromium can discard the fragment and open its
    // own new-tab UI. Use the marker through Page.navigate instead.
    if (newTab && this.active) {
      await this.cdp.send("Page.navigate", { url: ENGINE_NEW_TAB }, this.active.session);
    }
    await this.cdp.send("Target.setDiscoverTargets", { discover: true });
  }

  private async attach(info: Target, show: boolean): Promise<void> {
    if (this.pages.has(info.targetId)) return;
    const { sessionId } = await this.cdp.send("Target.attachToTarget", { targetId: info.targetId, flatten: true });
    const page: Page = {
      session: sessionId, revision: 0,
      tab: {
        id: this.next++, target: info.targetId, title: info.title, url: info.url, window: 1,
        loading: false, progress: 1, back: false, forward: false, active: false,
        favicon: "", crashed: "", muted: false, audible: false,
      },
    };
    this.pages.set(info.targetId, page);
    await this.cdp.send("Page.enable", {}, sessionId);
    await this.appearance(page);
    if (show) await this.activate(page);
    else this.publish();
    this.history(page);
  }

  private appearance(page: Page): Promise<void> {
    return this.cdp.send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-color-scheme", value: this.scheme }],
    }, page.session);
  }

  private async create(url: string, background: boolean): Promise<void> {
    const { targetId } = await this.cdp.send("Target.createTarget", { url, background });
    const { targetInfo } = await this.cdp.send("Target.getTargetInfo", { targetId });
    await this.attach(targetInfo, !background || !this.active);
  }

  private async activate(page: Page): Promise<void> {
    if (this.active === page) return;
    const previous = this.casting;
    this.casting = undefined;
    this.active = page;
    this.publish();
    if (previous) await this.cdp.send("Page.stopScreencast", {}, previous.session).catch(() => {});
    await this.cdp.send("Page.bringToFront", {}, page.session);
    await this.configure(page);
  }

  private async configure(page: Page): Promise<void> {
    if (!this.viewport || this.active !== page) return;
    if (this.casting) {
      this.casting = undefined;
      await this.cdp.send("Page.stopScreencast", {}, page.session);
    }
    // The first navigation can replace the emulated surface with the
    // headless window's default-sized one. Size both before capturing.
    const viewport = this.viewport;
    try {
      const { windowId } = await this.cdp.send("Browser.getWindowForTarget", { targetId: page.tab.target });
      await this.cdp.send("Browser.setContentsSize", { windowId, width: viewport.width, height: viewport.height });
    } catch (error) {
      // Chromium can refuse to resize a maximized or fullscreen window.
      // The renderer can still supply frames at the requested viewport.
      if (!(error instanceof CdpError)) throw error;
    }
    await this.cdp.send("Emulation.setDeviceMetricsOverride", { ...viewport, mobile: false }, page.session);
    // Wait for a compositor frame at the new size before the screencast
    // chooses its resolution. Otherwise it can keep the previous aspect.
    const { data } = await this.cdp.send("Page.captureScreenshot", { format: "jpeg", quality: 92 }, page.session);
    if (this.stopped || page !== this.active) return;
    this.frame(data, () => {});
    this.casting = page;
    await this.cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, everyNthFrame: 1, sendLastFrame: true, maxFramesInFlight: 2 }, page.session);
  }

  resize(viewport: Viewport): void {
    this.viewport = viewport;
    this.enqueue(async () => { if (this.active) await this.configure(this.active); });
  }

  input(method: string, params: Record<string, unknown>): void {
    if (!this.active) return;
    void this.cdp.send(method, params, this.active.session).catch(() => {});
  }

  private history(page: Page): void {
    const revision = ++page.revision;
    void this.cdp.send("Page.getNavigationHistory", {}, page.session).then((h: History) => {
      if (page.revision !== revision || !this.pages.has(page.tab.target)) return;
      const current = h.entries[h.currentIndex];
      if (current?.url === page.tab.url && current.title) page.tab.title = current.title;
      page.tab.back = h.currentIndex > 0;
      page.tab.forward = h.currentIndex < h.entries.length - 1;
      this.publish();
    }).catch(() => {});
  }

  private event({ method, params, sessionId }: CdpEvent): void {
    if (this.stopped) return;
    if (method === "Page.screencastFrame") {
      // Let Chromium coalesce frames when the native decoder falls behind.
      const ack = () => {
        void this.cdp.send("Page.screencastFrameAck", { sessionId: params.sessionId }, sessionId).catch(() => {});
      };
      if (sessionId && this.casting?.session === sessionId && typeof params.data === "string") this.frame(params.data, ack);
      else ack();
      return;
    }
    if (method === "Target.targetCreated" || method === "Target.targetInfoChanged") {
      const info = params.targetInfo as Target;
      if (info.type !== "page") return;
      const page = this.pages.get(info.targetId);
      if (page) {
        page.tab.url = info.url;
        page.tab.title = info.title;
        this.publish();
      } else if (method === "Target.targetCreated") {
        this.enqueue(() => this.attach(info, !!info.openerId));
      }
      return;
    }
    if (method === "Target.targetDestroyed" || method === "Target.targetCrashed") {
      const page = this.pages.get(String(params.targetId));
      if (!page) return;
      if (method === "Target.targetDestroyed") this.remove(page);
      else {
        page.tab.crashed = "crashed";
        this.publish();
      }
      return;
    }
    if (!sessionId) return;
    const page = Array.from(this.pages.values()).find((p) => p.session === sessionId);
    if (!page) return;
    switch (method) {
      case "Page.frameStartedLoading":
      case "Page.frameStoppedLoading":
        page.tab.loading = method === "Page.frameStartedLoading";
        page.tab.progress = page.tab.loading ? 0 : 1;
        page.tab.crashed = "";
        this.publish();
        if (!page.tab.loading) this.history(page);
        break;
      case "Page.frameNavigated": {
        const frame = params.frame as { parentId?: string };
        // A cross-site navigation can replace the renderer and its surface.
        if (frame.parentId) break;
        if (this.active === page) this.enqueue(() => this.configure(page));
        this.history(page);
        break;
      }
      case "Page.navigatedWithinDocument":
      case "Page.loadEventFired":
        this.history(page);
        break;
      case "Page.javascriptDialogOpening":
        // Unanswered dialogs block navigation. Never grant consent for the user.
        void this.cdp.send("Page.handleJavaScriptDialog", { accept: false }, sessionId).catch(() => {});
        break;
    }
  }

  private remove(page: Page): void {
    if (!this.pages.delete(page.tab.target)) return;
    if (this.active !== page) return this.publish();
    this.active = this.casting = undefined;
    this.enqueue(async () => {
      const next = this.pages.values().next().value;
      if (next) await this.activate(next);
      else await this.create(ENGINE_NEW_TAB, false);
    });
  }

  send(command: EngineCommand): void {
    this.enqueue(async () => {
      if (command.type === "colorScheme") {
        this.scheme = command.scheme;
        await Promise.all(Array.from(this.pages.values(), (p) => this.appearance(p)));
        return;
      }
      if (command.type === "quit") {
        this.stop();
        return this.cdp.send("Browser.close");
      }
      if (command.type === "go" && command.tab === undefined) return this.create(command.url, !!command.background);
      if (!("tab" in command)) return;
      const page = Array.from(this.pages.values()).find((p) => p.tab.id === command.tab);
      if (!page) return;
      const session = page.session;
      switch (command.type) {
        case "activate": return this.activate(page);
        case "close":
          await this.cdp.send("Target.closeTarget", { targetId: page.tab.target });
          this.remove(page);
          break;
        case "go":
          await this.cdp.send("Page.navigate", { url: command.url }, session);
          break;
        case "reload": await this.cdp.send("Page.reload", {}, session); break;
        case "stop": await this.cdp.send("Page.stopLoading", {}, session); break;
        case "back":
        case "forward": {
          const history: History = await this.cdp.send("Page.getNavigationHistory", {}, session);
          const entry = history.entries[history.currentIndex + (command.type === "back" ? -1 : 1)];
          if (entry) await this.cdp.send("Page.navigateToHistoryEntry", { entryId: entry.id }, session);
          break;
        }
      }
    });
  }
}
