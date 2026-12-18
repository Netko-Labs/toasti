import { describe, expect, test } from "bun:test";
import { gridIcons } from "../src/shell/SpaceSheet.tsx";
import { guessSpaceIcon, isSpaceIcon, SPACE_ICONS, searchSpaceIcons, spaceIconFor } from "../src/state/space-icons.ts";

describe("Space icons (SpaceNew)", () => {
  test("every Space icon is vendored", () => {
    expect(SPACE_ICONS.length).toBeGreaterThan(100);
    for (const icon of ["house", "briefcase", "robot", "tent", "airplane-tilt"]) expect(isSpaceIcon(icon)).toBe(true);
  });

  test("a saved letter or old line icon loads as the nearest Phosphor icon, or the house", () => {
    expect(spaceIconFor("bag", "Shopping")).toBe("shopping-bag");
    expect(spaceIconFor("plane", "Anything")).toBe("airplane-tilt");
    expect(spaceIconFor("home", "Work")).toBe("house");
    expect(spaceIconFor(null, "Work")).toBe("briefcase");
    expect(spaceIconFor(null, "Zzqx")).toBe("house");
    expect(spaceIconFor("tent", "Camping")).toBe("tent");
  });

  test("the name suggests an icon until one is picked", () => {
    expect(guessSpaceIcon("Summer trip")).toBe("airplane-tilt");
    expect(guessSpaceIcon("")).toBe("house");
  });

  test("search finds by name, tag and everyday word", () => {
    expect(searchSpaceIcons("dog")).toContain("dog");
    expect(searchSpaceIcons("trip")).toContain("airplane-tilt");
    expect(searchSpaceIcons("")).toHaveLength(SPACE_ICONS.length);
    expect(searchSpaceIcons("qqqqzz")).toEqual([]);
  });

  test("the grid shows 40 at most and keeps the icon picked in view", () => {
    const last = SPACE_ICONS.at(-1) as (typeof SPACE_ICONS)[number];
    const grid = gridIcons("", last);
    expect(grid).toHaveLength(40);
    expect(grid[0]).toBe(last);
  });
});
