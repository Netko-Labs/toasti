import { describe, expect, test } from "bun:test";
import { type FatalEvents, quitOnFatal } from "../src/fatal.ts";

function events() {
  const listeners = new Map<string, (error: unknown) => void>();
  const on: FatalEvents["on"] = (event, listener) => listeners.set(event, listener);
  return { events: { on }, emit: (event: string, error: unknown) => listeners.get(event)?.(error) };
}

describe("a bug that would end the shell", () => {
  test("an uncaught error quits cleanly, saying what happened", () => {
    const { events: ev, emit } = events();
    const stops: number[] = [];
    const lines: string[] = [];
    quitOnFatal((code) => stops.push(code), ev, (line) => lines.push(line));
    emit("uncaughtException", new Error("boom"));
    expect(stops).toEqual([1]);
    expect(lines[0]).toStartWith("toasti: uncaught error, quitting: Error: boom");
  });

  test("so does an unhandled rejection, whatever it was rejected with", () => {
    const { events: ev, emit } = events();
    const stops: number[] = [];
    const lines: string[] = [];
    quitOnFatal((code) => stops.push(code), ev, (line) => lines.push(line));
    emit("unhandledRejection", "no tab");
    expect(stops).toEqual([1]);
    expect(lines).toEqual(["toasti: unhandled rejection, quitting: no tab"]);
  });
});
