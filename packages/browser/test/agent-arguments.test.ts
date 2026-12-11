import { describe, expect, test } from "bun:test";
import { Refusal } from "../src/agents/browser.ts";
import { argumentProblem, callTool, TOOLS } from "../src/agents/tools.ts";

describe("a tool call's arguments", () => {
  test("a misnamed argument is refused, naming what the tool takes", () => {
    expect(argumentProblem("fill_element", { ref: 1, value: "a@b.test" })).toBe(
      "fill_element needs text and doesn't take value. It takes: ref, text, tab.",
    );
  });

  test("a right call, and optional arguments left out, pass", () => {
    expect(argumentProblem("fill_element", { ref: 1, text: "" })).toBeNull();
    expect(argumentProblem("fill_element", { ref: 1, text: "x", tab: "t2" })).toBeNull();
    expect(argumentProblem("list_tabs", {})).toBeNull();
    expect(argumentProblem("no_such_tool", { anything: 1 })).toBeNull();
  });

  test("every tool's required arguments are among those it takes", () => {
    for (const tool of TOOLS) {
      for (const key of tool.inputSchema.required ?? []) expect(Object.keys(tool.inputSchema.properties)).toContain(key);
    }
  });

  test("the refusal comes before the tool touches the page", async () => {
    const touched: string[] = [];
    const browser = new Proxy({}, { get: (_, key) => { touched.push(String(key)); return () => { throw new Error("touched"); }; } });
    const agent = { key: "k", name: "test", step() {} } as never;
    const call = callTool({ browser, spaces: () => [] } as never, agent, "fill_element", { ref: 1, value: "x" });
    await expect(call).rejects.toBeInstanceOf(Refusal);
    expect(touched).toEqual([]);
  });
});
