import { expect, test } from "bun:test";

import { describeExit } from "../src/exits.ts";

test("a child's exit says its code or the signal that ended it", () => {
  expect(describeExit({ code: 0, signal: null })).toBe("exit code 0");
  expect(describeExit({ code: 1, signal: null })).toBe("exit code 1");
  expect(describeExit({ code: null, signal: "SIGSEGV" })).toBe("signal SIGSEGV");
  expect(describeExit(undefined)).toBe("an unknown exit");
  expect(describeExit({ code: null, signal: null })).toBe("an unknown exit");
});
