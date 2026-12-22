/** The signed file every installed copy asks for (mirin's docs/metal/desktop.md). */
import { checkForUpdate } from "../../packages/browser/node_modules/@mirinjs/metal/src/index.ts";
import { APP_ID, CHANNEL, MAX_BYTES } from "../../packages/browser/src/updates/channel.ts";

export const LATEST = `${CHANNEL}/latest.json`;

export async function sealPayload(payload: Uint8Array, privateKey: CryptoKey): Promise<string> {
  const signature = await crypto.subtle.sign("Ed25519", privateKey, new Uint8Array(payload));
  return JSON.stringify({
    payload: Buffer.from(payload).toString("base64"),
    signature: Buffer.from(signature).toString("base64"),
  });
}

/** The release a copy at `currentRelease` is offered, read the way that copy reads it. */
export const offered = (publicKey: string, currentRelease: number) =>
  checkForUpdate({ appId: APP_ID, currentRelease, manifestUrl: LATEST, publicKey, maxBytes: MAX_BYTES });

/** 0 before the first release. Anything but a clear "not found" stops the script. */
export async function liveRelease(publicKey: string): Promise<number> {
  const { status } = await fetch(LATEST, { method: "HEAD", redirect: "error" });
  if (status === 404) return 0;
  const live = await offered(publicKey, 0);
  if (!live) throw new Error("The channel has no readable release");
  return live.release;
}
