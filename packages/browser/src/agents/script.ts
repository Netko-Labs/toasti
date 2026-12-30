/**
 * The page side (page/inject.ts) as one script to evaluate in Toasti's
 * isolated world: bundled once, on first use, and kept. A compiled Toasti has no
 * sources to bundle: scripts/compile-shell put the script beside it.
 */
import { join } from "node:path";
import { packaged, resources } from "../paths.ts";

let bundled: Promise<string> | null = null;

export function pageScript(): Promise<string> {
  bundled ??= (async () => {
    if (packaged) return await Bun.file(join(resources, "page.js")).text();
    const result = await Bun.build({
      entrypoints: [join(import.meta.dir, "page/inject.ts")],
      target: "browser",
      format: "iife",
      minify: true,
    });
    const output = result.outputs[0];
    if (!result.success || !output) throw new Error(`the page script didn't build: ${result.logs.join("; ")}`);
    return await output.text();
  })();
  return bundled;
}

/** An expression that installs the page side if this document lacks it, then answers one request. */
export async function pageCall(request: unknown): Promise<string> {
  const script = await pageScript();
  return `(async () => { if (!globalThis.__toasti) { ${script} } return await globalThis.__toasti.handle(${JSON.stringify(request)}); })()`;
}
