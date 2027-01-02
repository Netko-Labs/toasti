/** Exercises a native page through Mirin's socket without moving the user's pointer. */
const WIDTH = 800;
const HEIGHT = 600;
const SCALE = 2;

function frame(type: number, length: number, fill: (body: Buffer) => void): Buffer {
  const bytes = Buffer.alloc(4 + length);
  bytes.writeUInt32LE(length);
  bytes.writeUInt32LE(type, 4);
  fill(bytes.subarray(8));
  return bytes;
}

function pointer(action: number, x: number, y: number, button = 1): Buffer {
  return frame(18, 28, (body) => {
    body.writeUInt32LE(action);
    body.writeUInt32LE(button, 4);
    body.writeFloatLE(x, 8);
    body.writeFloatLE(y, 12);
    body.writeUInt32LE(1, 20);
  });
}

export interface NativePage {
  write(bytes: Buffer): void;
  click(x: number, y: number): void;
  rightClick(x: number, y: number): void;
  move(x: number, y: number): void;
  /** Gives it the keyboard: a page without it opens no calendar. */
  focus(): void;
  /** Where the page's corner is on the desktop, as the window moves. */
  place(x: number, y: number): void;
  /** Input stays gated until Mirin acknowledges the active remote layer. */
  presented(): Promise<void>;
  end(): void;
}

export async function connectPage(socket: string): Promise<NativePage> {
  let incoming = Buffer.alloc(0);
  const shown = Promise.withResolvers<void>();
  const peer = await Bun.connect({
    unix: socket,
    socket: {
      data(from, bytes) {
        incoming = Buffer.concat([incoming, bytes]);
        while (incoming.length >= 4 && incoming.length >= 4 + incoming.readUInt32LE()) {
          const length = incoming.readUInt32LE();
          if (length === 24 && incoming.readUInt32LE(4) === 9) {
            const sequence = incoming.readBigUInt64LE(20);
            from.write(frame(21, 24, (body) => body.writeBigUInt64LE(sequence)));
            shown.resolve();
          }
          incoming = incoming.subarray(4 + length);
        }
      },
    },
  });
  peer.write(frame(16, 16, (body) => {
    body.writeUInt32LE(WIDTH * SCALE);
    body.writeUInt32LE(HEIGHT * SCALE, 4);
    body.writeFloatLE(SCALE, 8);
  }));
  return {
    write: (bytes) => { peer.write(bytes); },
    click: (x, y) => { peer.write(Buffer.concat([pointer(1, x, y), pointer(2, x, y)])); },
    rightClick: (x, y) => { peer.write(Buffer.concat([pointer(1, x, y, 3), pointer(2, x, y, 3)])); },
    move: (x, y) => { peer.write(pointer(0, x, y, 0)); },
    focus: () => { peer.write(frame(20, 8, (body) => { body.writeUInt32LE(1); })); },
    place: (x, y) => { peer.write(frame(28, 12, (body) => { body.writeFloatLE(x); body.writeFloatLE(y, 4); })); },
    // Chromium drops input until a page has first drawn, a moment after its layer is here.
    presented: () => Promise.race([
      shown.promise.then(() => Bun.sleep(300)),
      Bun.sleep(5000).then(() => { throw new Error("The page was never shown"); }),
    ]),
    end: () => { peer.end(); },
  };
}
