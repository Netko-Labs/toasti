/** Metal's updater with Toasti's releases (docs/updates.md). A build without a version never checks. */
import { createUpdater, githubReleases, type Updater } from "@mirinjs/metal";
import { APP_ID, MAX_BYTES, REPOSITORY, UPDATE_KEY } from "./channel.ts";
import type { Health } from "./health.ts";

/** `close` ends the window and Chromium but not this process. If the swap then fails, Metal starts this version again. */
export function startUpdates(close: () => Promise<void>, health: Health): Updater {
  return createUpdater({
    appId: APP_ID,
    manifestUrl: githubReleases(REPOSITORY),
    publicKey: UPDATE_KEY,
    maxBytes: MAX_BYTES,
    isWorking: health.isWorking,
    async quit() {
      // The window is gone even when this fails, so the restart goes on.
      await close().catch((error: unknown) => console.error("toasti: closing for the update failed:", error));
      return true;
    },
  });
}
