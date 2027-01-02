/** Chromium owns WebContents. Only tab state and changes of the remote Core
 * Animation tree cross this pipe. Video and animation stay in the GPU process. */
import { closeSync, writeSync } from "node:fs";
import { ENGINE_NEW_TAB } from "../state/internal.ts";
import { parseEngineLine, type Dismiss, type EngineCommand, type EngineTab, type LibraryMessage, type MenuUpdate, type ShellRequest } from "./protocol.ts";
import { parseLayer, type Layer } from "./mac-layer.ts";
import type { MacPopup } from "./mac-popup.ts";
import type { MacSurface } from "./mac-surface.ts";
import { PLACE, type Viewport } from "./mac-input.ts";

const methods = new Map([
  ["Input.dispatchMouseEvent", "pointer"],
  ["Input.dispatchKeyEvent", "key"],
  ["Input.imeSetComposition", "compose"],
  ["Input.insertText", "insert"],
  ["Emulation.setFocusEmulationEnabled", "focus"],
]);

/** Chromium's limit for one line, either way (`Channel::kLimit`). */
const MAX_LINE = 1024 * 1024;
/** And for one message, all its pieces together (`Channel::kMaxMessage`). */
const MAX_MESSAGE = 64 * MAX_LINE;
/** In UTF-16 units, which are at most three bytes each: a piece always fits a line. */
const PIECE = MAX_LINE / 4;

/** `json` as the pipe takes it: a line, or pieces marked "+" and, on the last, "-" (docs/bridge.md, "Version 1"). */
export function pipeLines(json: string): string[] {
  if (Buffer.byteLength(json) < MAX_LINE) return [json];
  const lines: string[] = [];
  for (let at = 0; at < json.length; ) {
    let end = Math.min(at + PIECE, json.length);
    // Half an emoji isn't UTF-8.
    if (end < json.length && (json.charCodeAt(end - 1) & 0xfc00) === 0xd800) end--;
    lines.push((end < json.length ? "+" : "-") + json.slice(at, end));
    at = end;
  }
  return lines;
}

export class NativePages {
  #ready = Promise.withResolvers<void>();
  #started = false;
  #closed = false;
  #tab = 0;
  #layer?: Layer;
  #favicons?: Map<number, string>;
  #out: Buffer[] = [];
  #waiting = 0;
  #retry?: ReturnType<typeof setTimeout>;
  #size: Viewport | null = null;
  #place?: Record<string, unknown>;
  features = new Set<string>();

  constructor(
    private readonly pipe: { read: number; write: number },
    private readonly surface: MacSurface,
    private readonly popup: MacPopup,
    private readonly publish: (tabs: EngineTab[]) => void,
    private readonly request: (request: ShellRequest | Dismiss | MenuUpdate) => void,
    private readonly library: (message: LibraryMessage) => void,
    private readonly dark: boolean,
    private readonly fail: () => void,
  ) {}

  async start(url?: string) {
    const timeout = setTimeout(() => this.#ready.reject(new Error("Expected Toasti WebContents support")), 15000);
    void this.#read().catch((error) => {
      if (this.#closed) return;
      console.error("toasti: Chromium channel failed", error);
      this.fail();
    });
    try {
      await this.#ready.promise;
      this.#started = true;
      this.command({ type: "colorScheme", scheme: this.dark ? "dark" : "light" });
      if (this.#place) this.input(PLACE, this.#place);
      if (this.#size) this.resize(this.#size);
      this.command({ type: "go", url: url ?? ENGINE_NEW_TAB });
    } finally {
      clearTimeout(timeout);
    }
  }

  async #read() {
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let pending = "";
    let partial = "";
    for await (const bytes of Bun.file(this.pipe.read).stream()) {
      if (this.#closed) return;
      pending += decoder.decode(bytes, { stream: true });
      let end;
      while ((end = pending.indexOf("\n")) >= 0) {
        let line = pending.slice(0, end);
        pending = pending.slice(end + 1);
        if (end >= MAX_LINE) throw new Error("Oversized WebContents message");
        const mark = line[0];
        if (mark === "+" || mark === "-") {
          partial += line.slice(1);
          if (partial.length > MAX_MESSAGE) throw new Error("Oversized WebContents message");
          if (mark === "+") continue;
          line = partial;
          partial = "";
        }
        if (!this.#receive(line)) throw new Error("Invalid WebContents message");
      }
      if (pending.length >= MAX_LINE) throw new Error("Oversized WebContents message");
    }
    this.#ready.reject(new Error("Chromium closed the WebContents pipe"));
  }

  #receive(line: string) {
    const message = parseEngineLine(line, this.#favicons) ?? parseLayer(line);
    switch (message?.type) {
      case "hello":
        if (this.features.size || message.version !== 1 || !message.features.includes("webContents")) return false;
        this.features = new Set(message.features);
        if (this.features.has("faviconDeltas")) this.#favicons = new Map();
        this.#ready.resolve();
        break;
      case "clear":
        this.#tab = message.tab;
        this.#layer = undefined;
        this.surface.clear();
        break;
      case "layer":
        if (message.tab === this.#tab) {
          this.#layer = message;
          this.surface.layer(message);
        }
        break;
      case "popup":
        if (message.tab === this.#tab) this.popup.show(message);
        break;
      case "popupClosed":
        this.popup.closed();
        break;
      case "tabs":
        if (this.#favicons) {
          // Rebuild from live tabs only, so closing a tab releases its bytes.
          this.#favicons.clear();
          for (const tab of message.tabs) {
            if (tab.favicon) this.#favicons.set(tab.id, tab.favicon);
          }
        }
        this.publish(message.tabs);
        break;
      case "menu":
      case "menuUpdate":
      case "dialog":
      case "file":
      case "extensionInstall":
      case "passkey":
      case "dismiss": this.request(message); break;
      case "bookmarks":
      case "bookmarkAdded":
      case "historyResults":
      case "historyChanged":
      case "historyImported":
      case "extensions":
      case "extensionLoaded":
      case "extensionNews": this.library(message); break;
      default: return false;
    }
    return true;
  }

  /** Whether Chromium got it. */
  #write(message: object): boolean {
    if (this.#closed) return false;
    const json = JSON.stringify(message);
    const lines = pipeLines(json);
    // Chromium quits on what it can't take (`Channel::Read`), and every tab with it.
    if (lines.length > 1 && (!this.features.has("pieces") || Buffer.byteLength(json) > MAX_MESSAGE)) {
      console.error(`toasti: a message of ${Buffer.byteLength(json)} bytes is too long for Chromium's pipe, so it wasn't sent`);
      return false;
    }
    // Chromium stopped reading.
    if (this.#waiting > MAX_MESSAGE) {
      this.fail();
      return false;
    }
    const bytes = Buffer.from(`${lines.join("\n")}\n`);
    this.#out.push(bytes);
    this.#waiting += bytes.length;
    return this.#retry !== undefined || this.#drain();
  }

  /** Bun's end of the pipe doesn't block: what doesn't fit goes once Chromium has read some. */
  #drain(): boolean {
    this.#retry = undefined;
    try {
      for (let [bytes] = this.#out; bytes; [bytes] = this.#out) {
        const written = writeSync(this.pipe.write, bytes);
        if (!written) throw new Error("Closed pipe");
        this.#waiting -= written;
        if (written < bytes.length) this.#out[0] = bytes.subarray(written);
        else this.#out.shift();
      }
      return true;
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "EAGAIN") {
        this.#retry = setTimeout(() => this.#drain(), 1);
        return true;
      }
      this.fail();
      return false;
    }
  }

  resize(size: Viewport | null) {
    const connected = !!this.#size;
    this.#size = size;
    if (!size || !this.#started) return;
    this.#write({ type: "configure", ...size });
    if (!connected && this.#layer) this.surface.layer(this.#layer);
  }

  input(name: string, params: Record<string, unknown>) {
    if (name === PLACE) {
      this.#place = params;
      if (this.#started) this.#write({ type: "place", ...params });
      return;
    }
    const method = methods.get(name);
    if (!method || !this.#tab || (method !== "focus" && !this.surface.visible())) return;
    this.#write({ type: "input", tab: this.#tab, event: { ...params, method } });
  }

  /** Input on the open popup's embed. */
  popupInput(name: string, params: Record<string, unknown>) {
    if (name === PLACE) {
      this.#write({ type: "place", popup: true, ...params });
      return;
    }
    const method = methods.get(name);
    const tab = this.popup.tab();
    if (!method || !tab) return;
    this.#write({ type: "input", tab, popup: true, event: { ...params, method } });
  }

  command(command: EngineCommand): boolean {
    return this.#write(command);
  }

  dispose() {
    this.#closed = true;
    clearTimeout(this.#retry);
    this.#ready.reject(new Error("Chromium exited"));
    this.surface.clear();
    this.popup.closed();
    closeSync(this.pipe.write);
  }
}
