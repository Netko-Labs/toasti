/**
 * Settings › Startup: continue where you left off (Chrome's own session
 * restore, `docs/bridge.md`), or start fresh. Chrome restores whatever its
 * profile's session files hold (the bridge sets its startup pref to the
 * last session), so starting fresh is forgetting them before Chrome starts.
 */
import { rmSync } from "node:fs";
import { join } from "node:path";

/** The folder Chrome keeps its last session in, inside a profile. */
export const sessionsFolder = (profile: string): string => join(profile, "Default", "Sessions");

/** Before Chrome starts: with `restore` off, the last session is forgotten, so Chrome opens fresh. */
export function prepareStartup(profile: string, restore: boolean): void {
  if (restore) return;
  rmSync(sessionsFolder(profile), { recursive: true, force: true });
}
