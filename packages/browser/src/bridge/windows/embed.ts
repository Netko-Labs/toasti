/** Windows Mirin embed. Only the connected Metal host sees the page frames.
 * The return stream carries Mirin's normal length-prefixed little-endian input. */
import { FrameLeases, type Release } from "./frames.ts";
import { createServer, type Socket } from "node:net";

export interface Viewport { width: number; height: number; deviceScaleFactor: number }
export type Input = (method: string, params: Record<string, unknown>) => void;

// Mirin shift/control/alt/super -> CDP alt/control/meta/shift.
function modifiers(bits: number): number {
  return ((bits & 1) << 3) | (bits & 2) | ((bits & 4) >> 2) | ((bits & 8) >> 1);
}

const virtualKeys: Record<string, number> = {
  Backspace: 8, Tab: 9, Enter: 13, Shift: 16, Control: 17, Alt: 18, Escape: 27, " ": 32,
  PageUp: 33, PageDown: 34, End: 35, Home: 36, ArrowLeft: 37, ArrowUp: 38,
  ArrowRight: 39, ArrowDown: 40, Insert: 45, Delete: 46, Meta: 91,
};

export class EmbedInput {
  private pending = Buffer.alloc(0);
  private buttons = 0;

  constructor(
    private resize: (size: Viewport) => void,
    private input: Input,
    private release?: (ticket: number, failed: boolean) => void,
  ) {}

  receive(data: Buffer): void {
    this.pending = Buffer.concat([this.pending, data]);
    while (this.pending.length >= 4) {
      const size = this.pending.readUInt32LE();
      if (size < 4 || size > 160) throw new Error("Invalid embed input length");
      if (this.pending.length < size + 4) break;
      const packet = this.pending.subarray(4, size + 4);
      this.pending = this.pending.subarray(size + 4);
      this.event(packet);
    }
  }

  private event(p: Buffer): void {
    const u = (i: number) => p.readUInt32LE(i * 4);
    const f = (i: number) => p.readFloatLE(i * 4);
    switch (u(0)) {
      case 30:
        if (p.length !== 12) throw new Error("Invalid surface release");
        this.release?.(u(1), !!u(2));
        break;
      case 16: {
        const scale = f(3);
        if (!(scale > 0) || !Number.isFinite(scale) || !u(1) || !u(2)) return;
        this.resize({ width: Math.round(u(1) / scale), height: Math.round(u(2) / scale), deviceScaleFactor: scale });
        break;
      }
      case 18: {
        const action = u(1);
        const bit = [0, 1, 4, 2][u(2)] ?? 0;
        if (action === 1) this.buttons |= bit;
        if (action === 2) this.buttons &= ~bit;
        this.input("Input.dispatchMouseEvent", {
          type: action === 1 ? "mousePressed" : action === 2 ? "mouseReleased" : "mouseMoved",
          x: action === 3 ? -1 : f(3), y: action === 3 ? -1 : f(4),
          button: ["none", "left", "middle", "right"][u(2)], buttons: this.buttons,
          clickCount: u(6), modifiers: modifiers(u(5)),
        });
        break;
      }
      case 19:
        this.input("Input.dispatchMouseEvent", {
          type: "mouseWheel", x: f(1), y: f(2), deltaX: f(3), deltaY: f(4), modifiers: modifiers(u(5)),
        });
        break;
      case 20:
        if (!u(1)) this.buttons = 0;
        this.input("Emulation.setFocusEmulationEnabled", { enabled: !!u(1) });
        break;
      case 22: {
        const key = p.toString("utf8", 16).replace(/\0+$/, "");
        const flags = modifiers(u(3));
        const up = u(1) === 1;
        const character = [...key].length === 1;
        const text = flags & 7 || up ? "" : key === "Enter" ? "\r" : character ? key : "";
        const vk = virtualKeys[key] ?? (/^[A-Za-z0-9]$/.test(key) ? key.toUpperCase().charCodeAt(0) : 0);
        this.input("Input.dispatchKeyEvent", {
          type: up ? "keyUp" : text ? "keyDown" : "rawKeyDown",
          key, text, modifiers: flags, windowsVirtualKeyCode: vk, autoRepeat: u(1) === 2,
        });
        break;
      }
      case 25:
        this.input("Input.insertText", { text: p.toString("utf8", 4).replace(/\0+$/, "") });
        break;
    }
  }
}

export async function openEmbed(resize: (size: Viewport) => void, input: Input, detached: () => void) {
  const socket = "\\\\.\\pipe\\mirin-embed-" + crypto.randomUUID().replaceAll("-", "");
  const token = Buffer.from(crypto.randomUUID().replaceAll("-", ""));
  let peer: Socket | undefined;
  const leases = new FrameLeases();
  const server = createServer((connection) => {
    if (peer) return connection.destroy();
    // A local process can enumerate pipe names. Require the separate token
    // sent to the host over stdio before accepting input or exposing pixels.
    let received = 0;
    connection.setTimeout(5000, () => connection.destroy());
    const events = new EmbedInput(resize, input, (id, failed) => leases.release(id, failed));
    connection.on("data", (data: Buffer) => {
      try {
        if (received < token.length) {
          const part = data.subarray(0, token.length - received);
          if (!part.equals(token.subarray(received, received + part.length))) return connection.destroy();
          received += part.length;
          if (received < token.length) return;
          if (peer) return connection.destroy();
          peer = connection;
          connection.setTimeout(0);
          data = data.subarray(part.length);
        }
        events.receive(data);
      } catch {
        connection.destroy();
      }
    });
    connection.on("error", () => connection.destroy());
    connection.on("close", () => {
      if (peer !== connection) return;
      peer = undefined;
      detached();
      leases.close();
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(socket, resolve);
  });
  return {
    socket: socket + "#" + token.toString(),
    frame(data: Buffer, done: Release): void {
      const connection = peer;
      if (!connection || connection.destroyed) return done();
      leases.send(data, done, (packet) => connection.write(packet));
    },
    close(): void {
      peer?.destroy();
      server.close();
    },
  };
}
