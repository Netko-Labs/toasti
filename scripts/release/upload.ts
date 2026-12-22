/** Objects first, the index next, the signed manifest last: a copy never sees a release that isn't whole. */
import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { CHANNEL } from "../../packages/browser/src/updates/channel.ts";
import { LATEST } from "./manifest.ts";

const BUCKET = "toasti-updates";
const PARALLEL = 6;

const keyOf = (url: string): string => new URL(url).pathname.slice(1);

async function isPublished(url: string, size: number): Promise<boolean> {
  const { status, headers } = await fetch(url, {
    method: "HEAD",
    redirect: "error",
    headers: { "accept-encoding": "identity" },
  });
  if (status === 404) return false;
  if (status !== 200) throw new Error(`Unexpected answer ${status} from ${url}`);
  return Number(headers.get("content-length")) === size;
}

async function put(url: string, file: string, type: string): Promise<void> {
  const upload = Bun.spawn(
    ["cf", "r2", "objects", "put", keyOf(url), "--bucket-name", BUCKET, "--file", file, "--content-type", type, "--quiet"],
    { stdin: "ignore", stdout: "ignore", stderr: "pipe" },
  );
  const [code, problem] = await Promise.all([upload.exited, new Response(upload.stderr).text()]);
  if (code !== 0) throw new Error(`Could not upload ${keyOf(url)}: ${problem.trim().slice(0, 400)}`);
}

export async function publish(folder: string, release: number): Promise<{ sent: number; bytes: number }> {
  const objects = join(folder, "objects");
  const queue = (await readdir(objects)).values();
  let sent = 0;
  let bytes = 0;
  await Promise.all(
    Array.from({ length: PARALLEL }, async () => {
      for (const name of queue) {
        const file = join(objects, name);
        const url = `${CHANNEL}/objects/${name}`;
        const { size } = await stat(file);
        if (await isPublished(url, size)) continue;
        await put(url, file, "application/octet-stream");
        if (!(await isPublished(url, size))) throw new Error(`${url} is not readable after its upload`);
        sent += 1;
        bytes += size;
      }
    }),
  );
  await put(`${CHANNEL}/${release}.json`, join(folder, "index.json"), "application/json");
  await put(LATEST, join(folder, "latest.json"), "application/json");
  return { sent, bytes };
}
