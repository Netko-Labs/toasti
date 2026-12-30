/** Chrome's passkey dialog as the shell keeps it: its steps, its code, and its place among the requests. */
import { expect, test } from "bun:test";
import { parseEngineLine } from "../src/bridge/protocol.ts";
import { codeMarkup, isPinReady, type PasskeyRequest } from "../src/state/passkeys.ts";
import { arrive, shownRequests } from "../src/state/popups.ts";

const parse = (step: Record<string, unknown>) =>
  parseEngineLine(JSON.stringify({ type: "passkey", id: 3, tab: 2, step: 1, title: "Use your passkey", ...step })) as PasskeyRequest | null;

test("a step says what it needs, in Toasti's name", () => {
  expect(parse({ text: "Let Chromium use Bluetooth", accept: { label: "Open settings", enabled: true }, cancel: "Cancel", other: "" })).toEqual({
    type: "passkey",
    id: 3,
    tab: 2,
    step: 1,
    title: "Use your passkey",
    text: "Let Toasti use Bluetooth",
    notes: [],
    error: "",
    hint: "",
    isBusy: false,
    accept: { label: "Open settings", isEnabled: true },
    cancel: "Cancel",
    choices: [],
  });
});

test("choices keep Chrome's index, and an account its own words", () => {
  const request = parse({
    choices: [{ index: 2, name: "ana@chromium.org", detail: "Chromium profile" }, { index: "0", name: "x" }, { index: 1, name: "" }],
    account: { name: "Chromium fan", detail: "" },
  });
  expect(request?.choices).toEqual([{ index: 2, name: "ana@chromium.org", detail: "Toasti profile" }]);
  expect(request?.account).toEqual({ name: "Chromium fan", detail: "" });
});

test("a code that isn't whole isn't drawn", () => {
  expect(parse({ code: { size: 2, cells: "1001" } })?.code).toEqual({ size: 2, cells: "1001" });
  for (const code of [{ size: 2, cells: "100" }, { size: 2, cells: '1"/>' }, { size: 0, cells: "" }, { size: 1.5, cells: "11" }, { size: 500, cells: "1".repeat(250000) }]) {
    expect(parse({ code })?.code).toBeUndefined();
  }
});

test("a code draws each row's dark runs", () => {
  expect(codeMarkup({ size: 3, cells: "110000101" })).toContain('d="M0 0h2v1h-2zM0 2h1v1h-1zM2 2h1v1h-1z"');
});

test("a PIN goes once it is long enough, and typed twice when new", () => {
  expect(isPinReady({ min: 4, isNew: false }, "123", "")).toBe(false);
  expect(isPinReady({ min: 4, isNew: false }, "1234", "")).toBe(true);
  expect(isPinReady({ min: 4, isNew: true }, "1234", "1235")).toBe(false);
  expect(isPinReady({ min: 4, isNew: true }, "1234", "1234")).toBe(true);
  expect(isPinReady({ min: 4, isNew: false }, "🔑🔑", "")).toBe(false);
});

test("the next step takes the last one's place, over its own page only", () => {
  const first = parse({}) as PasskeyRequest;
  const other = parse({ id: 4 }) as PasskeyRequest;
  const next = parse({ step: 2, title: "Touch your key" }) as PasskeyRequest;
  const { requests } = arrive(arrive([first], other).requests, next);
  expect(requests).toEqual([next, other]);
  expect(shownRequests(requests, new Map(), String)).toEqual([]);
  expect(arrive(requests, { type: "dismiss", id: 3 }).requests).toEqual([other]);
});
