/** TSF1 descriptors are fixed size. The actual pages stay in Viz allocations. */
export type Release = (failed?: boolean) => void;
export type Deliver = (descriptor: Buffer, release: Release) => void;

// Reserve the final word for the host lease. Reject images or malformed
// descriptors before allocating a packet or looking at any dimensions.
export function decodeSurface(data: unknown): Buffer | undefined {
  if (typeof data !== "string" || data.length !== 44) return;
  const packet = Buffer.alloc(36);
  if (packet.write(data, "base64") !== 32 || packet.readUInt32LE() !== 0x31465354) return;
  const kind = packet.readUInt32LE(4);
  if (kind !== 1 && kind !== 2) return;
  return packet;
}

export class FrameLeases {
  private callbacks = new Map<number, Release>();
  private next = 0;
  private pending?: { packet: Buffer; done: Release; write: (packet: Buffer) => void };

  // A local ticket also disambiguates an engine restart on the same pipe.
  send(packet: Buffer, done: Release, write: (packet: Buffer) => void): void {
    // Multiple stream generations can briefly overlap during a resize.
    // Preserve the final, possibly static, frame when the host catches up.
    if (this.callbacks.size >= 4) {
      this.pending?.done();
      this.pending = { packet, done, write };
      return;
    }
    this.next = (this.next % 0xffffffff) + 1;
    packet.writeUInt32LE(this.next, 32);
    if (process.env.TOASTI_TRACE) console.error("Toasti surface", packet.readUInt32LE(4) === 2 ? "DXGI" : "BGRA",
      packet.readUInt32LE(16), packet.readUInt32LE(20), this.next);
    this.callbacks.set(this.next, done);
    write(packet);
  }

  release(ticket: number, failed: boolean): void {
    const done = this.callbacks.get(ticket);
    this.callbacks.delete(ticket);
    done?.(failed);
    if (done && this.pending) {
      const { packet, done, write } = this.pending;
      this.pending = undefined;
      this.send(packet, done, write);
    }
  }

  close(): void {
    this.pending?.done();
    this.pending = undefined;
    const pending = this.callbacks;
    this.callbacks = new Map();
    for (const done of pending.values()) done();
  }
}
