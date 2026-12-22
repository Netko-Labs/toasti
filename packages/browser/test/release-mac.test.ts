/** The release script's own pieces (scripts/release): the key's form, and a manifest Metal accepts. */
import { expect, test } from "bun:test";
import { newSecret, signingKey } from "../../../scripts/release/key.ts";
import { sealPayload } from "../../../scripts/release/manifest.ts";
import { UPDATE_KEY } from "../src/updates/channel.ts";

test("a stored key gives back its public half and signs what that half verifies", async () => {
  const { privateKey, publicKey } = await signingKey(await newSecret());
  expect(Buffer.from(publicKey, "base64")).toHaveLength(32);
  const payload = new TextEncoder().encode('{"release":1}');
  const sealed = JSON.parse(await sealPayload(payload, privateKey)) as { payload: string; signature: string };
  expect(Object.keys(sealed)).toEqual(["payload", "signature"]);
  const verify = await crypto.subtle.importKey("raw", Buffer.from(publicKey, "base64"), "Ed25519", false, ["verify"]);
  const bytes = Buffer.from(sealed.payload, "base64");
  expect(bytes.toString()).toBe('{"release":1}');
  expect(await crypto.subtle.verify("Ed25519", verify, Buffer.from(sealed.signature, "base64"), bytes)).toBe(true);
});

test("the pinned key is one raw Ed25519 public key", () => {
  expect(Buffer.from(UPDATE_KEY, "base64")).toHaveLength(32);
  expect(Buffer.from(UPDATE_KEY, "base64").toString("base64")).toBe(UPDATE_KEY);
});
