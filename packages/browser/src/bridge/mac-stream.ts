/** Pace Chromium's page stream to the visible Mirin embed. Resizes and
 * target changes share the same queue as navigation in MacPages. */
import type { CdpClient } from "../agents/cdp.ts";
import type { MacSurface } from "./mac-surface.ts";
import type { Viewport } from "./mac-input.ts";

type Enqueue = (operation: () => Promise<void>) => void;

export class MacStream {
  #viewport: Viewport | null = null;
  #active?: string;
  #casting?: string;
  #resize?: ReturnType<typeof setTimeout>;
  #retry?: ReturnType<typeof setTimeout>;
  #stopped = false;
  #attempt = 0;

  constructor(
    private readonly cdp: CdpClient,
    private readonly surface: MacSurface,
    private readonly enqueue: Enqueue,
    private readonly report: (error: unknown) => void,
  ) {}

  resize(size: Viewport | null) {
    this.#viewport = size;
    clearTimeout(this.#resize);
    clearTimeout(this.#retry);
    this.#resize = setTimeout(() => this.enqueue(() => this.#start()), 32);
  }

  async activate(session: string) {
    this.surface.clear();
    this.#active = session;
    await this.cdp.send("Page.bringToFront", {}, session);
    await this.#start();
  }

  removed(session: string) {
    if (this.#casting === session) this.#casting = undefined;
    if (this.#active === session) {
      this.#active = undefined;
      this.surface.clear();
    }
  }

  async #start(attempt = 0) {
    clearTimeout(this.#retry);
    this.#retry = undefined;
    this.#attempt = attempt;
    const old = this.#casting;
    this.#casting = undefined;
    this.surface.discard();
    if (old) await this.cdp.send("Page.stopScreencast", {}, old).catch(this.report);
    const session = this.#active;
    if (!session || !this.#viewport || this.#stopped) return;
    const { width, height, scale } = this.#viewport;
    if (attempt) await this.cdp.send("Emulation.clearDeviceMetricsOverride", {}, session);
    await this.cdp.send("Emulation.setDeviceMetricsOverride", {
      width, height, deviceScaleFactor: scale, mobile: false,
    }, session);
    if (session !== this.#active || this.#stopped) return;
    this.#casting = session;
    // Limit both dimensions and total pixels on large external displays.
    const ratio = Math.min(scale, 8192 / width, 8192 / height, Math.sqrt((16 * 1024 * 1024) / width / height));
    await this.cdp.send("Page.startScreencast", {
      format: "jpeg", quality: 92, maxWidth: Math.floor(width * ratio), maxHeight: Math.floor(height * ratio),
    }, session);
  }

  frame(session: string, params: Record<string, unknown>) {
    const ack = () => this.cdp.send("Page.screencastFrameAck", { sessionId: params.sessionId }, session).catch(this.report);
    if (this.#casting !== session || typeof params.data !== "string" || !this.#viewport) {
      ack();
      return;
    }
    const { width, height } = this.#viewport;
    const meta = params.metadata;
    // Chromium's initial headless window can commit its own dimensions
    // after our first resize. A static page may never draw a second frame.
    if (meta && typeof meta === "object" && "deviceWidth" in meta && "deviceHeight" in meta &&
        (meta.deviceWidth !== width || meta.deviceHeight !== height) && this.#attempt < 2) {
      ack();
      this.#retry ??= setTimeout(() => this.enqueue(() => this.#start(this.#attempt + 1)), 150);
      return;
    }
    clearTimeout(this.#retry);
    this.#retry = undefined;
    this.surface.frame(params.data, ack);
  }

  dispose() {
    this.#stopped = true;
    clearTimeout(this.#resize);
    clearTimeout(this.#retry);
    this.surface.clear();
  }
}
