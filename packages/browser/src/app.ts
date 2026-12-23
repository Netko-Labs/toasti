/**
 * Where a packaged Toasti starts. An update that crashed is undone before the
 * shell loads, so a crash anywhere in the shell counts (docs/updates.md).
 */
import { rollBackFailedUpdate } from "@mirinjs/metal";
import { APP_ID } from "./updates/channel.ts";

await rollBackFailedUpdate(APP_ID);
await import("./main.tsx");
