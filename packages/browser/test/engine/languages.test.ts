/**
 * Settings › Languages against a real Chrome (docs/bridge.md, "Settings from Chrome"): the order the
 * shell sends is what Chrome keeps, reports back and gives pages, and a code it can't ask for is
 * left out. `TOASTI_ENGINE_TESTS=1 bun test test/engine` (harness.ts).
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BridgeMessage, ENGINE_TESTS, type Engine, startEngine } from "./harness.ts";

describe.skipIf(!ENGINE_TESTS)("the languages pages are asked for", () => {
  let engine: Engine;

  beforeAll(async () => {
    engine = await startEngine();
  }, 60_000);

  afterAll(async () => {
    await engine?.stop();
  });

  const reported = (codes: string[]) => (message: BridgeMessage) =>
    message.type === "languages" && JSON.stringify(message.languages) === JSON.stringify(codes);

  async function pageLanguages(): Promise<unknown> {
    const { result } = await engine.cdp("Runtime.evaluate", { expression: "navigator.languages", returnByValue: true });
    return (result as { value: unknown }).value;
  }

  test("Chrome says at start what it asks for, and what it can", async () => {
    const first = await engine.next((message) => message.type === "languages");
    expect(first.languages).toContain("en-US");
    expect(first.forced).toEqual([]);
    expect(first.available).toBeArray();
  });

  test("a new order reaches Chrome and the page, and keeps the dictionary still in use", async () => {
    engine.send({ type: "languages", languages: ["es-419", "pt-BR", "en-US"] });
    const answer = await engine.next(reported(["es-419", "pt-BR", "en-US"]));
    expect(answer.spellCheckLanguages).toEqual(["en-US"]);
    expect(await pageLanguages()).toEqual(["es-419", "pt-BR", "en-US"]);
  });

  test("a code Chrome can't ask for is left out, and a removed language's dictionary goes", async () => {
    engine.send({ type: "languages", languages: ["es-419", "xx-nope", "pt-BR"] });
    const answer = await engine.next(reported(["es-419", "pt-BR"]));
    expect(answer.spellCheckLanguages).toEqual([]);
    expect(await pageLanguages()).toEqual(["es-419", "pt-BR"]);
  });

  test("a list with nothing Chrome can ask for changes nothing, and Chrome says what stays", async () => {
    const before = engine.messages.length;
    engine.send({ type: "languages", languages: ["xx-nope"] });
    const answer = await engine.next((message) => message.type === "languages" && engine.messages.indexOf(message) >= before);
    expect(answer.languages).toEqual(["es-419", "pt-BR"]);
  });
});
