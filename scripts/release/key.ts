/** The Ed25519 key that signs updates lives only in this Mac's login Keychain. */
const SERVICE = "Toasti update signing key";
const ACCOUNT = "toasti-updates";

export interface SigningKey {
  privateKey: CryptoKey;
  /** Raw 32 bytes as base64, for `UPDATE_KEY` in `src/updates/channel.ts`. */
  publicKey: string;
}

const base64 = (bytes: ArrayBuffer): string => Buffer.from(bytes).toString("base64");

/** `secret` is the PKCS #8 form as base64. */
export async function signingKey(secret: string): Promise<SigningKey> {
  const privateKey = await crypto.subtle.importKey("pkcs8", Buffer.from(secret, "base64"), "Ed25519", true, ["sign"]);
  const { x } = await crypto.subtle.exportKey("jwk", privateKey);
  if (!x) throw new Error("The signing key has no public half");
  return { privateKey, publicKey: Buffer.from(x, "base64url").toString("base64") };
}

export async function newSecret(): Promise<string> {
  const pair = await crypto.subtle.generateKey("Ed25519", true, ["sign", "verify"]);
  if (!("privateKey" in pair)) throw new Error("Expected a key pair");
  return base64(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
}

export async function readKey(): Promise<SigningKey | null> {
  const found = Bun.spawn(["/usr/bin/security", "find-generic-password", "-s", SERVICE, "-a", ACCOUNT, "-w"], {
    stdout: "pipe",
    stderr: "ignore",
  });
  const secret = (await new Response(found.stdout).text()).trim();
  const code = await found.exited;
  // 44: errSecItemNotFound. A locked Keychain must not look like a missing key.
  if (code === 44) return null;
  if (code !== 0 || !secret) throw new Error("Could not read the signing key from the Keychain");
  return signingKey(secret);
}

/** The secret goes through stdin, so it never shows in the process list. */
export async function createKey(): Promise<SigningKey> {
  if (await readKey()) throw new Error("This Mac already has a signing key; installed copies trust only that one");
  const secret = await newSecret();
  const store = Bun.spawn(["/usr/bin/security", "-i"], { stdin: "pipe", stdout: "ignore", stderr: "ignore" });
  store.stdin.write(`add-generic-password -s "${SERVICE}" -a ${ACCOUNT} -w ${secret}\n`);
  await store.stdin.end();
  await store.exited;
  const kept = await readKey();
  if (kept?.publicKey !== (await signingKey(secret)).publicKey) throw new Error("The Keychain did not keep the signing key");
  return kept;
}
