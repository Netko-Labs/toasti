import { describe, expect, test } from "bun:test";
import type { PickerRequest } from "../src/bridge/protocol.ts";
import { frontRequest } from "../src/shell/Requests.tsx";
import { placePicker } from "../src/shell/Pickers.tsx";
import { areaSvg } from "../src/shell/colour-images.ts";
import {
  addMonths,
  formatPicked,
  hsvToRgb,
  isoWeek,
  minuteStep,
  monthGrid,
  parseHex,
  parsePicked,
  rgbToHsv,
  stepClock,
  toHex,
  weekMonday,
  withinLimits,
} from "../src/state/pickers.ts";

describe("dates as HTML writes them", () => {
  test("each kind reads and writes its own form", () => {
    const cases: [PickerRequest["kind"], string][] = [
      ["date", "2026-12-19"],
      ["month", "2026-12"],
      ["week", "2026-W51"],
      ["time", "14:30"],
      ["datetime-local", "2026-12-19T14:30"],
    ];
    for (const [kind, value] of cases) expect(formatPicked(kind, parsePicked(kind, value))).toBe(value);
  });

  test("an empty or odd value is nothing picked", () => {
    expect(parsePicked("date", "")).toEqual({ day: null, clock: null });
    expect(parsePicked("date", "2026-02-30").day).toBeNull();
    expect(parsePicked("month", "2026-13").day).toBeNull();
    expect(parsePicked("time", "25:00").clock).toBeNull();
    expect(formatPicked("date", { day: null, clock: null })).toBeNull();
  });

  test("a datetime picked without a time takes midnight", () => {
    expect(formatPicked("datetime-local", { day: { year: 2026, month: 1, day: 2 }, clock: null })).toBe("2026-01-02T00:00");
  });

  test("ISO weeks, at the year's edges too", () => {
    expect(isoWeek({ year: 2026, month: 12, day: 14 })).toEqual({ year: 2026, week: 51 });
    // 1 January 2027 is a Friday: still the last week of 2026.
    expect(isoWeek({ year: 2027, month: 1, day: 1 })).toEqual({ year: 2026, week: 53 });
    expect(isoWeek({ year: 2024, month: 12, day: 30 })).toEqual({ year: 2025, week: 1 });
    expect(weekMonday(2026, 51)).toEqual({ year: 2026, month: 12, day: 14 });
  });

  test("a month shows six weeks from a Monday", () => {
    const grid = monthGrid(2026, 12);
    expect(grid).toHaveLength(42);
    expect(grid[0]).toEqual({ year: 2026, month: 11, day: 30 });
    expect(grid[1]).toEqual({ year: 2026, month: 12, day: 1 });
  });

  test("months step without spilling over", () => {
    expect(addMonths({ year: 2026, month: 1, day: 31 }, 1)).toEqual({ year: 2026, month: 2, day: 28 });
    expect(addMonths({ year: 2026, month: 1, day: 15 }, -1)).toEqual({ year: 2025, month: 12, day: 15 });
  });

  test("limits and steps", () => {
    expect(withinLimits("2026-12-19", "2026-12-01", "")).toBe(true);
    expect(withinLimits("2026-11-30", "2026-12-01", "")).toBe(false);
    expect(withinLimits("2026-W52", "", "2026-W51")).toBe(false);
    // Chrome's own limits for a field that sets none.
    expect(withinLimits("3000-01", "0001-01", "275760-09")).toBe(true);
    expect(withinLimits("2026-12-14T09:00", "0001-01-01T00:00", "275760-09-13T00:00")).toBe(true);
    expect(minuteStep("time", 900_000)).toBe(15);
    expect(minuteStep("time", 60_000)).toBe(1);
    expect(minuteStep("time", 1000)).toBe(1);
    expect(stepClock({ hour: 23, minute: 45 }, 1, 15)).toEqual({ hour: 0, minute: 0 });
    expect(stepClock({ hour: 0, minute: 10 }, -1, 1, true)).toEqual({ hour: 23, minute: 10 });
  });
});

describe("colours", () => {
  test("HEX, RGB and HSV round trip", () => {
    expect(parseHex("#2566AD")).toEqual({ r: 0x25, g: 0x66, b: 0xad });
    expect(parseHex("26a")).toEqual({ r: 0x22, g: 0x66, b: 0xaa });
    expect(parseHex("#12345")).toBeNull();
    for (const hex of ["#2566ad", "#ffffff", "#000000", "#b02f4e", "#16706e"]) {
      expect(toHex(hsvToRgb(rgbToHsv(parseHex(hex) ?? { r: 0, g: 0, b: 0 })))).toBe(hex);
    }
  });

  test("the area's gradient goes from white to the hue, then to black", () => {
    const svg = areaSvg(0, 248, 136);
    expect(svg).toContain('stop-color="#ff0000"');
    expect(svg).toContain('stop-color="#000000"');
  });
});

describe("the picker in front", () => {
  const picker = (kind: PickerRequest["kind"], y: number): PickerRequest => ({
    type: "picker",
    id: 3,
    tab: 1,
    kind,
    value: "",
    min: "",
    max: "",
    step: 0,
    x: 900,
    y,
    width: 160,
    height: 32,
  });

  test("it sits under the field, above it when only that fits, inside the page", () => {
    const area = { width: 1000, height: 800 };
    expect(placePicker(picker("date", 100), area)).toEqual({ left: 1000 - 292 - 8, top: 138 });
    expect(placePicker(picker("date", 700), area).top).toBe(700 - 6 - 372);
  });

  test("it comes before a sheet, as a menu does", () => {
    const sheet = { type: "dialog", id: 1, tab: 1, kind: "alert", title: "", message: "", default: "", reload: false } as const;
    expect(frontRequest([sheet, picker("color", 10)])?.id).toBe(3);
  });
});
