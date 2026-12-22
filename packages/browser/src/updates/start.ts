/** The updater of a released copy; other builds have none. */
import { checkForUpdate, removePreviousVersion } from "@mirinjs/metal";
import { APP_ID, CHANNEL, installedRelease, MAX_BYTES, UPDATE_KEY } from "./channel.ts";
import { createUpdater, type Updater } from "./updater.ts";

/**
 * `quit` closes the window and Chromium but not this process. If the swap
 * then fails, Metal has put this version back, so it starts again.
 */
export function startUpdates(quit: () => Promise<void>): Updater | undefined {
  const release = installedRelease();
  if (release === null) return undefined;
  let closed = false;
  const updater = createUpdater({
    find: () =>
      checkForUpdate({
        appId: APP_ID,
        currentRelease: release,
        manifestUrl: `${CHANNEL}/latest.json`,
        publicKey: UPDATE_KEY,
        maxBytes: MAX_BYTES,
      }),
    settle: () => removePreviousVersion(APP_ID),
    async quit() {
      closed = true;
      await quit();
      return true;
    },
  });
  updater.subscribe(() => {
    if (closed && updater.status().kind === "failed") {
      process.execve?.(process.execPath, [process.execPath], process.env);
      process.exit(1);
    }
  });
  updater.start();
  return updater;
}
