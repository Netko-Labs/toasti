/** The open extension popup on macOS: its page is a remote layer of its own, for an embed over the page's. */
import type { ExtensionPopup } from "../state/extensions.ts";
import type { Viewport } from "./mac-input.ts";
import type { PopupLayer } from "./mac-layer.ts";
import type { MacSurface } from "./mac-surface.ts";

export class MacPopup {
  #layer?: PopupLayer;
  #isConnected = false;

  constructor(
    private readonly surface: Pick<MacSurface, "layer" | "clear" | "visible">,
    private readonly publish: (popup: ExtensionPopup | null) => void,
  ) {}

  /** It opened, or its page grew or shrank. */
  show(layer: PopupLayer): void {
    this.#layer = layer;
    if (this.#isConnected) this.surface.layer(layer);
    const { extension, tab, width, height, scale } = layer;
    this.publish({ extension, tab, width: width / scale, height: height / scale });
  }

  closed(): void {
    if (!this.#layer) return;
    this.#layer = undefined;
    this.surface.clear();
    this.publish(null);
  }

  /** Its embed came (it is drawn once the popup is published) or went. */
  embed(size: Viewport | null): void {
    const wasConnected = this.#isConnected;
    this.#isConnected = size !== null;
    if (size && !wasConnected && this.#layer) this.surface.layer(this.#layer);
  }

  /** The tab it is over, once it is on screen to take input. */
  tab(): number | undefined {
    return this.surface.visible() ? this.#layer?.tab : undefined;
  }
}
