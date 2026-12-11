/**
 * The desktop's high contrast, from the XDG desktop portal's
 * `org.freedesktop.appearance` `contrast` (1: high), read once as the shell
 * starts with `busctl` (systemd's, on every desktop the portal runs on).
 * mirin doesn't report it, so this asks the portal itself. `null` when
 * there is no portal to ask (not Linux, no busctl, no portal or no key):
 * the shell then takes the desktop's contrast as standard.
 */

const ASK = [
  "busctl",
  "--user",
  "call",
  "org.freedesktop.portal.Desktop",
  "/org/freedesktop/portal/desktop",
  "org.freedesktop.portal.Settings",
  "ReadOne",
  "ss",
  "org.freedesktop.appearance",
  "contrast",
];

/** The portal's answer as busctl prints it (`v u 1`): high, standard, or null when it says something else. */
export function parseContrast(output: string): boolean | null {
  const match = /^v u (\d+)\s*$/.exec(output.trim());
  if (!match) return null;
  return match[1] === "1";
}

/** Ask the portal; settles within `timeoutMs` whatever it does. */
export async function readDesktopContrast(timeoutMs = 1000, os: string = process.platform): Promise<boolean | null> {
  if (os !== "linux" || !Bun.which("busctl")) return null;
  try {
    const child = Bun.spawn(ASK, { stdout: "pipe", stderr: "ignore", timeout: timeoutMs });
    const [output, code] = await Promise.all([new Response(child.stdout).text(), child.exited]);
    return code === 0 ? parseContrast(output) : null;
  } catch {
    return null;
  }
}
