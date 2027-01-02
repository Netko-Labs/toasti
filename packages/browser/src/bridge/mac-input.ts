/** Mirin embed v1 input. Coordinates are already in logical (CSS) pixels. */
export interface Viewport {
  width: number;
  height: number;
  scale: number;
}

/** Not DevTools': where the page's corner is on the desktop, for the lists Chromium opens in windows of its own. */
export const PLACE = "Toasti.place";

export type Dispatch = (method: string, params: Record<string, unknown>) => void;

// Mirin Shift/Control/Alt/Super -> DevTools Alt/Control/Meta/Shift.
function modifiers(bits: number): number {
  return ((bits & 1) << 3) | (bits & 2) | ((bits & 4) >> 2) | ((bits & 8) >> 1);
}

const virtualKeys: Record<string, number> = {
  Backspace: 8, Tab: 9, Enter: 13, Shift: 16, Control: 17, Alt: 18, Escape: 27,
  " ": 32, PageUp: 33, PageDown: 34, End: 35, Home: 36, ArrowLeft: 37,
  ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Insert: 45, Delete: 46, Meta: 91,
};

function dispatchKey(send: Dispatch, key: string, action: number, mods: number): void {
  const up = action === 1;
  const character = Array.from(key).length === 1;
  const letter = /^[a-z]$/i.test(key);
  const digit = /^\d$/.test(key);
  const code = letter ? "Key" + key.toUpperCase() : digit ? "Digit" + key : key === " " ? "Space" : character ? "" : key;
  const vk = letter || digit ? key.toUpperCase().charCodeAt(0) : virtualKeys[key] ?? 0;
  const text = up || (mods & 6) ? "" : character ? key : key === "Enter" ? "\r" : "";
  const commands: Record<string, string> = { a: "selectAll", c: "copy", v: "paste", x: "cut", z: "undo" };
  const command = mods === 4 ? commands[key.toLowerCase()] : mods === 12 && key === "Z" ? "redo" : undefined;
  send("Input.dispatchKeyEvent", {
    type: up ? "keyUp" : text ? "keyDown" : "rawKeyDown",
    key, code, text, modifiers: mods, windowsVirtualKeyCode: vk, autoRepeat: action === 2,
    ...(!up && command ? { commands: [command] } : {}),
  });
}

export class MacInput {
  #buttons = 0;
  constructor(
    private readonly resize: (size: Viewport) => void,
    private readonly send: Dispatch,
    private readonly presented: (sequence: bigint) => void,
  ) {}

  receive(packet: Buffer): boolean {
    if (packet.length < 4) return false;
    const u = (offset: number) => packet.readUInt32LE(offset);
    const f = (offset: number) => packet.readFloatLE(offset);
    const text = (offset: number) => packet.toString("utf8", offset).split("\0", 1)[0];
    switch (u(0)) {
      case 16: {
        if (packet.length !== 16) return false;
        const scale = f(12);
        if (!(scale > 0 && scale <= 8)) return false;
        if (!u(4) || !u(8)) return true;
        this.resize({ width: Math.round(u(4) / scale), height: Math.round(u(8) / scale), scale });
        break;
      }
      case 17:
        return packet.length === 12;
      case 18: {
        if (packet.length !== 28 || u(4) > 3 || u(8) > 3 || ![f(12), f(16)].every(Number.isFinite)) return false;
        const action = u(4);
        const button = u(8);
        const bit = [0, 1, 4, 2][button];
        if (action === 1) this.#buttons |= bit;
        if (action === 2) this.#buttons &= ~bit;
        this.send("Input.dispatchMouseEvent", {
          type: ["mouseMoved", "mousePressed", "mouseReleased", "mouseMoved"][action],
          button: ["none", "left", "middle", "right"][button],
          buttons: this.#buttons, clickCount: u(24), modifiers: modifiers(u(20)),
          x: action === 3 ? -1 : f(12), y: action === 3 ? -1 : f(16),
        });
        break;
      }
      case 19: {
        if (packet.length !== 24 || ![f(4), f(8), f(12), f(16)].every(Number.isFinite)) return false;
        // Remote layers carry the two NSEventPhase masks above the modifier bits.
        const flags = u(20);
        const precise = (flags & 0x10) !== 0;
        const phase = (flags >>> 8) & 0x3f;
        const momentumPhase = (flags >>> 16) & 0x3f;
        if (flags & ~0x003f3f1f || (!precise && (phase || momentumPhase))) return false;
        this.send("Input.dispatchMouseEvent", {
          type: "mouseWheel", x: f(4), y: f(8), deltaX: f(12), deltaY: f(16), modifiers: modifiers(flags),
          ...(precise ? { precise, phase, momentumPhase } : {}),
        });
        break;
      }
      case 20:
        if (packet.length !== 8) return false;
        if (!u(4)) this.#buttons = 0;
        this.send("Emulation.setFocusEmulationEnabled", { enabled: u(4) !== 0 });
        break;
      case 21:
        if (packet.length !== 24) return false;
        this.presented(packet.readBigUInt64LE(4));
        break;
      case 22:
        if (packet.length !== 40 || u(4) > 2) return false;
        dispatchKey(this.send, text(16), u(4), modifiers(u(12)));
        break;
      case 28: {
        const [x, y] = packet.length === 12 ? [f(4), f(8)] : [NaN, NaN];
        if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
        this.send(PLACE, { x: Math.round(x), y: Math.round(y) });
        break;
      }
      case 24:
        if (packet.length !== 56) return false;
        this.send("Input.imeSetComposition", { text: text(8), selectionStart: u(4), selectionEnd: u(4) });
        break;
      case 25:
        if (packet.length !== 52) return false;
        this.send("Input.insertText", { text: text(4) });
        break;
      default:
        return false;
    }
    return true;
  }
}
