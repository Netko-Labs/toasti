/** Quitting is the only end with code 0: anything else is a crash, or an unknown one. */
export function isOrderlyExit(exit: { code: number | null } | undefined): boolean {
  return exit?.code === 0;
}

/**
 * How a child process ended, in the words Toasti's log uses: "exit code 0",
 * "signal SIGSEGV", or "an unknown exit" (a Metal host from before mirin said
 * how its host ended).
 */
export function describeExit(exit: { code: number | null; signal: string | null } | undefined): string {
  if (exit?.signal) return `signal ${exit.signal}`;
  if (exit?.code !== null && exit?.code !== undefined) return `exit code ${exit.code}`;
  return "an unknown exit";
}
