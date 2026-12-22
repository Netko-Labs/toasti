/**
 * Where a packaged Toasti starts. An update that crashed is undone before the
 * shell loads, so a crash anywhere in the shell counts (docs/updates.md).
 */
import { rollBackFailedUpdate } from "@mirinjs/metal";
import { APP_ID, installedRelease } from "./updates/channel.ts";

const release = installedRelease();
if (release !== null) await rollBackFailedUpdate(APP_ID, release);
await import("./main.tsx");
