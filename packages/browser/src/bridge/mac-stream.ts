/** Pace Chromium's page stream to the visible Mirin embed. Resizes and
 * target changes share the same queue as navigation in MacPages. */
import type { CdpClient } from "../agents/cdp.ts";
import type { MacSurface } from "./mac-surface.ts";
import type { Viewport } from "./mac-input.ts";

type Enqueue = (operation: () => Promise<void>) => void;

// A new cast can report the new viewport in its metadata while the JPEG
// still belongs to the previous layout. Only inspect the header at startup.
// Unknown layouts go through the normal decoder. Allow a pixel of rounding
// per axis when Chromium downscales to the pixel budget.
function staleAspect(data: string, { width, height }: Viewport): boolean {
  const header = Buffer.from(data.slice(0, 1024), "base64");
  if (header[0] !== 0xff || header[1] !== 0xd8) return false;
  for (let at = 2; at + 9 <= header.length && header[at] === 0xff;) {
    const marker = header[at + 1];
    const length = header.readUInt16BE(at + 2);
    if (length < 2 || marker === 0xda) break;
    if ((marker === 0xc0 || marker === 0xc2) && length >= 8) {
      const rows = header.readUInt16BE(at + 5);
      const columns = header.readUInt16BE(at + 7);
      return Math.abs(columns * height - rows * width) > width + height;
    }
    at += length + 2;
  }
  return false;
}

export class MacStream {
  #viewport: Viewport | null = null;
  #active?: string;
  #casting?: string;
  #resize?: ReturnType<typeof setTimeout>;
  #retry?: ReturnType<typeof setTimeout>;
  #stopped = false;
  #attempt = 0;
  #waitingForSize = true;
  #gpu = true;
  #cast = 0;
  #firstSize?: () => void;

  constructor(
    private readonly cdp: Pick<CdpClient, "send">,
    private readonly surface: Pick<MacSurface, "clear" | "discard" | "frame" | "share">,
    private readonly enqueue: Enqueue,
    private readonly report: (error: unknown) => void,
  ) {}

  resize(size: Viewport | null) {
    this.#viewport = size;
    this.#waitingForSize = true;
    clearTimeout(this.#resize);
    clearTimeout(this.#retry);
    if (this.#firstSize) {
      if (size) this.#firstSize();
      return;
    }
    if (!this.#active) return;
    this.#resize = setTimeout(() => this.enqueue(() => this.#start()), 32);
  }

  async activate(session: string) {
    this.surface.clear();
    // Set the real viewport before the initial navigation. A headless
    // target otherwise starts at its bootstrap size and can stop producing
    // correctly sized surfaces until the next navigation or resize.
    if (!this.#viewport && !this.#stopped) {
      await new Promise<void>((resolve) => { this.#firstSize = resolve; });
      this.#firstSize = undefined;
    }
    if (this.#stopped) return;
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
    const cast = ++this.#cast;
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
    this.#waitingForSize = true;
    this.#casting = session;
    // Limit both dimensions and total pixels on large external displays.
    const ratio = Math.min(scale, 8192 / width, 8192 / height, Math.sqrt((16 * 1024 * 1024) / width / height));
    const maxWidth = Math.max(1, Math.floor(width * ratio));
    const maxHeight = Math.max(1, Math.floor(height * ratio));
    if (this.#gpu) {
      const token = await this.surface.share(maxWidth, maxHeight, (retry) => this.enqueue(async () => {
        if (cast !== this.#cast || session !== this.#active || this.#stopped) return;
        if (retry && attempt < 2) {
          await this.#start(attempt + 1);
          return;
        }
        this.#gpu = false;
        this.surface.clear();
        console.error("toasti: IOSurface unavailable, switching to JPEG");
        await this.#start();
      }));
      if (session !== this.#active || this.#stopped || !this.#viewport) return;
      if (token) {
        try {
          await this.cdp.send("Page.startScreencast", {
            format: "toasti-iosurface:" + token, maxWidth, maxHeight,
          }, session);
          return;
        } catch (error) {
          this.#gpu = false;
          this.surface.clear();
          this.report(error);
        }
      }
    }
    await this.cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth, maxHeight }, session);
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
    const wrongViewport = meta && typeof meta === "object" && "deviceWidth" in meta && "deviceHeight" in meta &&
      (meta.deviceWidth !== width || meta.deviceHeight !== height);
    if (this.#attempt < 2 && (wrongViewport || (this.#waitingForSize && staleAspect(params.data, this.#viewport)))) {
      ack();
      this.#retry ??= setTimeout(() => this.enqueue(() => this.#start(this.#attempt + 1)), 150);
      return;
    }
    clearTimeout(this.#retry);
    this.#retry = undefined;
    this.#waitingForSize = false;
    this.surface.frame(params.data, ack);
  }

  dispose() {
    this.#stopped = true;
    this.#firstSize?.();
    clearTimeout(this.#resize);
    clearTimeout(this.#retry);
    this.surface.clear();
  }
}
