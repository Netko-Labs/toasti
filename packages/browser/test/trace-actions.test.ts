import { describe, expect, test } from "bun:test";
import { parseTraceAction, parseTraceAnswer, parseTraceSim, traceActionsPath } from "../src/shell/trace-actions.ts";

describe("actions from a trace run", () => {
  test("are read only with the trace on and a path given", () => {
    expect(traceActionsPath({ TOASTI_ACTIONS: "/run/x" })).toBeNull();
    expect(traceActionsPath({ TOASTI_TRACE: "1" })).toBeNull();
    expect(traceActionsPath({ TOASTI_TRACE: "1", TOASTI_ACTIONS: "/run/x" })).toBe("/run/x");
  });

  test("each line is an action, or nothing", () => {
    expect(parseTraceAction('{"type":"focusPane","by":1}')).toEqual({ type: "focusPane", by: 1 });
    expect(parseTraceAction("focusPane")).toBeNull();
    expect(parseTraceAction('{"by":1}')).toBeNull();
    expect(parseTraceAction("null")).toBeNull();
  });

  test("a line may answer one of Chrome's requests instead", () => {
    expect(parseTraceAnswer('{"answer":{"id":3,"choice":"openLinkInGlance"}}')).toEqual({ id: 3, choice: "openLinkInGlance" });
    expect(parseTraceAnswer('{"answer":{"choice":"x"}}')).toBeNull();
    expect(parseTraceAnswer('{"type":"focusPane"}')).toBeNull();
    expect(parseTraceAnswer("nope")).toBeNull();
  });

  test("a line of simulated input goes to the host as mirin's SimCommand", () => {
    expect(parseTraceSim('{"sim":{"kind":"key","keystroke":"ctrl-shift-o"}}')).toEqual({ kind: "key", keystroke: "ctrl-shift-o" });
    expect(parseTraceSim('{"sim":{"kind":"down","x":700,"y":400}}')).toEqual({ kind: "down", x: 700, y: 400 });
    expect(parseTraceSim('{"sim":{"keystroke":"x"}}')).toBeNull();
    expect(parseTraceSim('{"type":"newTab"}')).toBeNull();
    expect(parseTraceAction('{"sim":{"kind":"up"}}')).toBeNull();
  });
});
