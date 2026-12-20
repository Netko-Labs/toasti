/** The Unix socket establishes a fresh Mach receiver for each cast. Only
 * the recipient and Chromium exchange surface rights and release signals. */
interface Cast {
  token: Buffer;
  generation: bigint;
  resolve: (token?: string) => void;
  fail: (retry: boolean) => void;
  ready: boolean;
  timer?: ReturnType<typeof setTimeout>;
}

export class MacShare {
  #pid = 0;
  #cast?: Cast;

  constructor(private readonly write: (request: Buffer | null) => void) {}

  producer(pid: number): void {
    this.clear();
    this.#pid = pid;
  }

  start(width: number, height: number, fail: (retry: boolean) => void): Promise<string | undefined> {
    this.clear();
    if (!this.#pid) return Promise.resolve(undefined);
    const request = Buffer.alloc(36);
    request.writeUInt32LE(32, 0);
    request.writeUInt32LE(8, 4);
    request.writeUInt32LE(this.#pid, 8);
    request.writeUInt32LE(width, 12);
    request.writeUInt32LE(height, 16);
    const token = request.subarray(20);
    crypto.getRandomValues(token);
    const generation = BigInt(token.readUInt32LE(0)) | 0x80000000n;
    return new Promise((resolve) => {
      const cast: Cast = { token, generation, resolve, fail, ready: false };
      this.#cast = cast;
      cast.timer = setTimeout(() => this.#reject(cast), 1000);
      this.write(request);
    });
  }

  #reject(cast: Cast, retry = false): void {
    if (this.#cast !== cast) return;
    if (!retry) this.#pid = 0;
    this.clear();
    if (cast.ready) cast.fail(retry);
  }

  status(packet: Buffer): boolean {
    if (packet.length !== 24 || packet.readUInt32LE(4) > 3) return false;
    const cast = this.#cast;
    if (!cast || !cast.token.equals(packet.subarray(8))) return true;
    const status = packet.readUInt32LE(4);
    if (status === 0) {
      this.#reject(cast);
    } else if (status === 1 && !cast.ready) {
      clearTimeout(cast.timer);
      cast.ready = true;
      cast.timer = setTimeout(() => this.#reject(cast, true), 2000);
      cast.resolve(cast.token.toString("hex"));
    } else if (cast.ready && status === 2) {
      // Viz can revert to a letterboxed bootstrap size after a valid frame.
      // Give short transitions a chance to finish before resetting metrics.
      clearTimeout(cast.timer);
      cast.timer = setTimeout(() => this.#reject(cast, true), 150);
    } else if (cast.ready && status === 3) {
      clearTimeout(cast.timer);
    }
    return true;
  }

  presented(sequence: bigint): boolean {
    const cast = this.#cast;
    return !!cast?.ready && (sequence >> 32n) === cast.generation;
  }

  disconnected(): void {
    // A legacy host disconnects when it sees the first extension request.
    if (this.#cast && !this.#cast.ready) this.#pid = 0;
    this.clear();
  }

  clear(): void {
    const cast = this.#cast;
    this.#cast = undefined;
    clearTimeout(cast?.timer);
    cast?.resolve();
    this.write(null);
  }
}
