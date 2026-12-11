/**
 * What the shell does on a bug that would end it: an uncaught error or an
 * unhandled rejection ends Bun at once, which leaves mirin's window on
 * screen, frozen (the host outlives a driver that goes away), and Chrome
 * without its clean quit. Instead the shell says what happened and quits as
 * the person would (`stop`): the session kept, Chrome quit, the window closed.
 */
export interface FatalEvents {
  on(event: "uncaughtException" | "unhandledRejection", listener: (error: unknown) => void): unknown;
}

export function quitOnFatal(stop: (code: number) => void, events: FatalEvents, log: (line: string) => void = console.error): void {
  const fatal = (kind: string) => (error: unknown) => {
    log(`toasti: ${kind}, quitting: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
    stop(1);
  };
  events.on("uncaughtException", fatal("uncaught error"));
  events.on("unhandledRejection", fatal("unhandled rejection"));
}
