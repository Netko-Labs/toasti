/** Mac embed control and input. Shared frames travel directly to Metal.
 * The JPEG fallback bounds its queue to one in flight and one waiting. */
import type { Socket } from "bun";
import { MacShare } from "./mac-share.ts";
import { MacInput, type Dispatch, type Viewport } from "./mac-input.ts";

const MAX_PACKET = 16 * 1024 * 1024;

interface Pending {
  data: string;
  ack: () => void;
}

export function macSurface(path: string, resize: (viewport: Viewport | null) => void, send: Dispatch) {
  let peer: Socket<undefined> | null = null;
  let incoming = Buffer.alloc(0);
  let writing: Buffer | null = null;
  let pending: Pending | null = null;
  let sequence = 0n;
  let inFlight = false;
  let visible = false;
  let clear = false;
  let request: Buffer | null = null;
  const gpu = new MacShare((packet) => {
    request = packet;
    if (packet) pump();
  });
  const input = new MacInput(resize, send, (painted) => {
    if (gpu.presented(painted)) {
      visible = true;
      return;
    }
    if (painted !== sequence || !inFlight) return;
    visible = true;
    inFlight = false;
    pump();
  });

  function pump() {
    if (!peer) return;
    if (!writing && clear) {
      writing = Buffer.from([4, 0, 0, 0, 7, 0, 0, 0]);
      clear = false;
    }
    if (!writing && request) {
      writing = request;
      request = null;
    }
    if (!writing && !inFlight && pending) {
      const { data, ack } = pending;
      pending = null;
      const bytes = Buffer.from(data, "base64");
      ack();
      if (!bytes.length || bytes.length > MAX_PACKET - 12) return;
      const header = Buffer.alloc(16);
      header.writeUInt32LE(12 + bytes.length, 0);
      header.writeUInt32LE(6, 4);
      header.writeBigUInt64LE(++sequence, 8);
      writing = Buffer.concat([header, bytes]);
      inFlight = true;
    }
    if (writing) {
      const sent = peer.write(writing);
      if (sent < 0) return peer.terminate();
      writing = sent === writing.length ? null : writing.subarray(sent);
      if (!writing && (clear || request || (pending && !inFlight))) pump();
    }
  }

  function discard() {
    pending?.ack();
    pending = null;
  }

  const server = Bun.listen<undefined>({
    unix: path,
    socket: {
      open(socket) {
        if (peer) return socket.terminate();
        peer = socket;
        incoming = Buffer.alloc(0);
        // Hello, and asking where the embed is on the desktop (mirin's `watchPlace`).
        writing = Buffer.from([8, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 4, 0, 0, 0, 10, 0, 0, 0]);
        inFlight = false;
        pump();
      },
      data(socket, bytes) {
        if (socket !== peer) return;
        incoming = Buffer.concat([incoming, bytes]);
        while (incoming.length >= 4) {
          const length = incoming.readUInt32LE(0);
          if (length < 4 || length > 64) return socket.terminate();
          if (incoming.length < 4 + length) return;
          const packet = incoming.subarray(4, 4 + length);
          const ok = packet.readUInt32LE(0) === 32 ? gpu.status(packet) : input.receive(packet);
          if (!ok) return socket.terminate();
          incoming = incoming.subarray(4 + length);
        }
      },
      drain: pump,
      error(socket) { socket.terminate(); },
      close(socket) {
        if (peer !== socket) return;
        peer = null;
        visible = false;
        writing = null;
        gpu.disconnected();
        discard();
        resize(null);
      },
    },
  });

  return {
    producer: (pid: number) => gpu.producer(pid),
    share: (width: number, height: number, fail: (retry: boolean) => void) =>
      peer ? gpu.start(width, height, fail) : Promise.resolve(undefined),
    layer({ context, width, height }: { context: number; width: number; height: number }) {
      if (!peer) return;
      request = Buffer.alloc(28);
      request.writeUInt32LE(24);
      request.writeUInt32LE(9, 4);
      request.writeUInt32LE(context, 8);
      request.writeUInt32LE(width, 12);
      request.writeUInt32LE(height, 16);
      request.writeBigUInt64LE(++sequence, 20);
      inFlight = true;
      pump();
    },
    frame(data: string, ack: () => void) {
      if (!peer || data.length > Math.ceil(MAX_PACKET / 3) * 4) return ack();
      discard();
      pending = { data, ack };
      pump();
    },
    discard,
    visible: () => visible,
    clear() {
      gpu.clear();
      request = null;
      discard();
      inFlight = false;
      visible = false;
      clear = true;
      pump();
    },
    close() {
      gpu.clear();
      request = null;
      discard();
      server.stop(true);
    },
  };
}

export type MacSurface = ReturnType<typeof macSurface>;
