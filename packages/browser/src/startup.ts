/**
 * Settings › Startup: continue where you left off (Chrome's own session
 * restore, `docs/bridge.md`), or start fresh. Chrome restores whatever its
 * profile's session files hold (the bridge sets its startup pref to the
 * last session), so starting fresh is forgetting them before Chrome starts.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

/** The folder Chrome keeps its last session in, inside a profile. */
export const sessionsFolder = (profile: string): string => join(profile, "Default", "Sessions");

/** Before Chrome starts: with `restore` off, the last session is forgotten, so Chrome opens fresh. */
export function prepareStartup(profile: string, restore: boolean): void {
  if (restore) return;
  rmSync(sessionsFolder(profile), { recursive: true, force: true });
}

/** Chrome's own preferences, inside a profile: read as it starts, written as it quits. */
export const preferencesFile = (profile: string): string => join(profile, "Default", "Preferences");

/** Says the profile's default zoom is the TV's, so a run off a TV puts Chrome's own back. */
export const tvZoomMark = (profile: string): string => join(profile, "toasti-tv-zoom");

/** The default storage partition's key in Chrome's zoom preferences (`ChromeZoomLevelPrefs`). */
const PARTITION = "x";

/** Chrome's zoom level for a size in percent: its levels are powers of 1.2 (`blink::ZoomFactorToZoomLevel`). */
export const zoomLevel = (percent: number): number => Math.log(percent / 100) / Math.log(1.2);

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Before Chrome starts: the size every page starts at, for a TV (docs/decisions.md, "Toasti on a
 * TV"). It is Chrome's own default zoom (`partition.default_zoom_level`, what chrome://settings
 * calls "Page zoom"), so a site the person sized with the menu's Smaller and Larger keeps its own,
 * and one set back to 100 % stays there. `percent` null is a run off a TV: a default the TV left
 * goes back to Chrome's. A preferences file that can't be read is left alone, and Chrome starts at
 * its own size.
 */
export function prepareDefaultZoom(profile: string, percent: number | null): void {
  const file = preferencesFile(profile);
  const mark = tvZoomMark(profile);
  if (percent === null && !existsSync(mark)) return;
  let prefs: Record<string, unknown> = {};
  if (existsSync(file)) {
    try {
      const read: unknown = JSON.parse(readFileSync(file, "utf8"));
      if (!isRecord(read)) return;
      prefs = read;
    } catch {
      return;
    }
  }
  const partition = isRecord(prefs.partition) ? prefs.partition : {};
  const levels = isRecord(partition.default_zoom_level) ? { ...partition.default_zoom_level } : {};
  if (percent === null || percent === 100) delete levels[PARTITION];
  else levels[PARTITION] = zoomLevel(percent);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify({ ...prefs, partition: { ...partition, default_zoom_level: levels } }));
  if (percent === null) rmSync(mark, { force: true });
  else writeFileSync(mark, `${percent}\n`);
}
