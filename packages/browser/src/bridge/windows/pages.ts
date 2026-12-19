/** WinPerf uses Chromium's page targets. Toasti owns the window, tab
 * strip and all internal pages. Only the visible target sends frames. */
import { CdpError, type CdpClient, type CdpEvent } from "../../agents/cdp.ts";
import { ENGINE_NEW_TAB } from "../../state/internal.ts";
import type { EngineCommand, EngineTab } from "../protocol.ts";
import { decodeSurface, type Deliver } from "./frames.ts";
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
  private generation = 0;
  private firstFrame?: ReturnType<typeof setTimeout>;
  private software = false;
  private retries = 0;
  private corrections = 0;
  private correcting = false;
  private stopped = false;

  constructor(
    private cdp: CdpClient,
    private report: (tabs: EngineTab[]) => void,
    private frame: Deliver,
    dark: boolean,
  ) {
    this.scheme = dark ? "dark" : "light";
    cdp.on((event) => this.event(event));
  }

  stop(): void {
    this.stopped = true;
    this.invalidate();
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
    const previous = this.invalidate();
    this.active = page;
    this.retries = 0;
    this.publish();
    if (previous) await this.cdp.send("Page.stopScreencast", {}, previous.session).catch(() => {});
    await this.cdp.send("Page.bringToFront", {}, page.session);
    await this.configure(page);
  }

  private invalidate(): Page | undefined {
    const previous = this.casting;
    this.casting = undefined;
    ++this.generation;
    clearTimeout(this.firstFrame);
    return previous;
  }

  detach(): void {
    this.viewport = undefined;
    const previous = this.invalidate();
    if (previous) this.enqueue(async () => {
      await this.cdp.send("Page.stopScreencast", {}, previous.session).catch(() => {});
    });
  }

  private recover(page: Page, generation: number): void {
    if (this.generation !== generation || this.casting !== page || this.stopped) return;
    if (this.retries >= 2) {
      console.error("Toasti could not import the Windows surface");
      this.invalidate();
      this.enqueue(async () => {
        await this.cdp.send("Page.stopScreencast", {}, page.session).catch(() => {});
      });
      return;
    }
    this.software = true;
    ++this.retries;
    // Multiple failed leases can belong to the same invalidated stream.
    const retry = ++this.generation;
    this.enqueue(async () => {
      if (retry === this.generation) await this.configure(page);
    });
  }

  private async size(page: Page, viewport: Viewport): Promise<void> {
    // Resize both the headless window and the emulated surface.
    try {
      const { windowId } = await this.cdp.send("Browser.getWindowForTarget", { targetId: page.tab.target });
      await this.cdp.send("Browser.setContentsSize", { windowId, width: viewport.width, height: viewport.height });
    } catch (error) {
      // Chromium can refuse to resize a maximized or fullscreen window.
      // The renderer can still supply frames at the requested viewport.
      if (!(error instanceof CdpError)) throw error;
    }
    await this.cdp.send("Emulation.setDeviceMetricsOverride", { ...viewport, mobile: false }, page.session);
  }

  private async configure(page: Page): Promise<void> {
    if (!this.viewport || this.active !== page) return;
    const viewport = this.viewport;
    const previous = this.invalidate();
    const generation = this.generation;
    if (previous) await this.cdp.send("Page.stopScreencast", {}, previous.session);
    await this.size(page, viewport);
    if (this.stopped || page !== this.active || viewport !== this.viewport || generation !== this.generation) return;
    this.casting = page;
    this.corrections = 0;
    this.correcting = false;
    // A device may advertise shared textures but never deliver one. Retry
    // with a read-only mapping, including on a static page with no damage.
    this.firstFrame = setTimeout(() => this.recover(page, generation), this.software ? 5000 : 2000);
    try {
      await this.cdp.send("Page.startScreencast", {
        format: this.software ? "toasti-bgra" : "toasti-native",
        maxWidth: Math.round(viewport.width * viewport.deviceScaleFactor),
        maxHeight: Math.round(viewport.height * viewport.deviceScaleFactor),
      }, page.session);
    } catch (error) {
      if (generation === this.generation) this.invalidate();
      throw error;
    }
  }

  resize(viewport: Viewport): void {
    this.viewport = viewport;
    this.retries = 0;
    this.enqueue(async () => {
      // Skip superseded sizes when the user drags a window edge.
      if (this.active && viewport === this.viewport) await this.configure(this.active);
    });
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
      const page = this.casting;
      const generation = this.generation;
      const ack = () => {
        void this.cdp.send("Page.screencastFrameAck", { sessionId: params.sessionId }, sessionId).catch(() => {});
      };
      const viewport = this.viewport;
      if (!page || sessionId !== page.session || !viewport) return ack();
      const packet = decodeSurface(params.data);
      if (!packet) {
        ack();
        return this.recover(page, generation);
      }
      // Headless chrome can change its toolbar height *after* committing a
      // navigation, while reporting unchanged CSS metrics. Reconcile the
      // actual surface and skip the transient letterboxed frame.
      const wrongSize = Math.abs(packet.readUInt32LE(16) - viewport.width * viewport.deviceScaleFactor) > 1 ||
        Math.abs(packet.readUInt32LE(20) - viewport.height * viewport.deviceScaleFactor) > 1;
      if (wrongSize && this.corrections < 3) {
        ack();
        if (!this.correcting) {
          this.correcting = true;
          ++this.corrections;
          this.enqueue(async () => {
            try {
              if (this.generation === generation && viewport === this.viewport) await this.size(page, viewport);
            } finally {
              if (this.generation === generation) this.correcting = false;
            }
          });
        }
        return;
      }
      clearTimeout(this.firstFrame);
      this.frame(packet, (failed) => {
        ack();
        if (generation !== this.generation) return;
        if (failed) this.recover(page, generation);
        else this.retries = 0;
      });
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
        if (this.active === page) this.corrections = 0;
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
    this.invalidate();
    this.active = undefined;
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
