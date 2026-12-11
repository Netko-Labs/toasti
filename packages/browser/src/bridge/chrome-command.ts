/**
 * How the shell starts Chrome: with core dumps off (RLIMIT_CORE 0), set by
 * a shell that then execs Chrome, so Chrome keeps the pid the shell knows
 * and its fds (CDP on 3 and 4). Chrome's processes inherit the limit.
 *
 * Why (qa's finding 1, alpha night): with systemd-coredump as the core
 * handler, as on Fedora and CachyOS, a crashed renderer took 8–20 s of
 * CPU to dump. It wasn't gone until then, so Chrome didn't see the crash:
 * the tab stayed loading, not "crashed", and Back and Reload waited on it.
 * With the limit at 0, systemd-coredump keeps nothing and the renderer
 * goes at once. Chrome's own crash reports (crashpad) and the stack
 * traces a development build writes to chrome.log don't need core dumps.
 */
export function chromeCommand(chrome: string, args: readonly string[]): string[] {
  return ["/bin/sh", "-c", 'ulimit -c 0 && exec "$0" "$@"', chrome, ...args];
}
