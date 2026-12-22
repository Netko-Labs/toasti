/** The updater of a released copy; other builds have none. */
import { resolve } from "node:path";
import { checkForUpdate, removePreviousVersion } from "@mirinjs/metal";
import { APP_ID, CHANNEL, installedRelease, MAX_BYTES, UPDATE_KEY } from "./channel.ts";
import type { Health } from "./health.ts";
import { createUpdater, type Updater } from "./updater.ts";

/**
 * `quit` closes the window and Chromium but not this process. If the swap
 * then fails, Metal has put this version back, so it starts again.
 */
export function startUpdates(quit: () => Promise<void>, health: Health): Updater | undefined {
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
    settle: async () => health.isWorking() && removePreviousVersion(APP_ID),
    async quit() {
      closed = true;
      await quit();
      return true;
    },
  });
  updater.subscribe(() => {
    if (!closed || updater.status().kind !== "failed") return;
    // A launch of its own: the swap may have failed on replacing this process.
    Bun.spawn(["/usr/bin/open", "-n", resolve(process.execPath, "../../..")], { env: process.env }).unref();
    process.exit(1);
  });
  updater.start();
  return updater;
}
