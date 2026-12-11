/**
 * Writes to a Bun socket without losing what it couldn't take at once (a
 * screenshot is megabytes): the rest waits for the socket's `drain`.
 */
export class SocketWriter {
  #pending: Uint8Array[] = [];
  #encoder = new TextEncoder();

  constructor(private readonly socket: { write(data: Uint8Array): number }) {}

  write(text: string): void {
    this.#pending.push(this.#encoder.encode(text));
    if (this.#pending.length === 1) this.drain();
  }

  /** Writes what waits; call from the socket's `drain` handler. */
  drain(): void {
    while (this.#pending.length > 0) {
      const head = this.#pending[0] as Uint8Array;
      const written = this.socket.write(head);
      if (written >= head.length) {
        this.#pending.shift();
        continue;
      }
      if (written > 0) this.#pending[0] = head.subarray(written);
      return;
    }
  }
}
