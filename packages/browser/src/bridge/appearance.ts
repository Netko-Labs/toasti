/**
 * The desktop's light or dark before the window opens, so Chrome starts
 * with it (`--force-dark-mode`) and a page never flashes the other one. The
 * window says it afterwards (`useWindowAppearance`), and the shell tells
 * Chrome every change through the bridge.
 *
 * Linux: xdg-desktop-portal's Settings, `org.freedesktop.appearance`
 * `color-scheme` (1 prefers dark, 2 light, 0 no preference), read with
 * systemd's `busctl`. Anything else, or no answer in time: not dark.
 */

const READ = [
  "busctl",
  "--user",
  "--json=short",
  "call",
  "org.freedesktop.portal.Desktop",
  "/org/freedesktop/portal/desktop",
  "org.freedesktop.portal.Settings",
  "ReadOne",
  "ss",
  "org.freedesktop.appearance",
  "color-scheme",
];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** busctl's JSON answer to `ReadOne`, a variant holding a uint32: `{"type":"v","data":[{"type":"u","data":1}]}`. */
export function prefersDarkFromReply(text: string): boolean {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return false;
  }
  if (!isRecord(value) || !Array.isArray(value.data)) return false;
  const inner: unknown = value.data[0];
  return isRecord(inner) && inner.type === "u" && inner.data === 1;
}

export function desktopPrefersDark(os: string = process.platform): boolean {
  if (os !== "linux") return false;
  try {
    const read = Bun.spawnSync(READ, { stdout: "pipe", stderr: "ignore", timeout: 1000 });
    return read.exitCode === 0 && prefersDarkFromReply(read.stdout.toString());
  } catch {
    return false;
  }
}
