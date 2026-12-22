/** The sidebar's hover card: when it shows (`hover-card.ts`), where it stands and what it cuts. */
import { describe, expect, test } from "bun:test";
import { cardPlace, cutMiddle } from "../src/shell/HoverCard.tsx";
import { HoverRest, type HoverTarget, REST_MS, WARM_MS } from "../src/shell/hover-card.ts";

const card = (title: string): HoverTarget => ({ title, url: "https://example.org/", at: { x: 10, y: 100, width: 230, height: 34 } });

describe("when it shows", () => {
  const start = () => {
    const shown: (string | null)[] = [];
    const rest = new HoverRest((target) => shown.push(target?.title ?? null));
    return { rest, shown };
  };

  test("only once the pointer rests, and a pass over the row shows nothing", async () => {
    const { rest, shown } = start();
    rest.point("a", card("A"));
    rest.point("a", null);
    await Bun.sleep(REST_MS + 60);
    expect(shown).toEqual([]);
    rest.point("a", card("A"));
    await Bun.sleep(REST_MS + 60);
    expect(shown).toEqual(["A"]);
  });

  test("moving on shows the next at once, whichever of the leave and the enter comes first", async () => {
    const { rest, shown } = start();
    rest.point("a", card("A"));
    await Bun.sleep(REST_MS + 60);
    rest.point("b", card("B"));
    rest.point("a", null);
    await Bun.sleep(30);
    expect(shown).toEqual(["A", "B"]);
    rest.point("b", null);
    rest.point("c", card("C"));
    await Bun.sleep(30);
    expect(shown.at(-1)).toBe("C");
    // Over a gap between rows it goes, and comes back at once while still warm.
    rest.point("c", null);
    await Bun.sleep(30);
    expect(shown.at(-1)).toBeNull();
    rest.point("d", card("D"));
    await Bun.sleep(Math.min(30, WARM_MS));
    expect(shown.at(-1)).toBe("D");
  });

  test("something opening drops it, and the pointer must rest again", async () => {
    const { rest, shown } = start();
    rest.point("a", card("A"));
    await Bun.sleep(REST_MS + 60);
    rest.drop();
    expect(shown).toEqual(["A", null]);
    rest.point("b", card("B"));
    await Bun.sleep(60);
    expect(shown).toEqual(["A", null]);
    rest.drop();
  });
});

describe("where it stands", () => {
  const at = { x: 10, y: 100, width: 230, height: 34 };
  const window = { beside: 250, windowWidth: 1200, windowHeight: 800 };
  test("beside the sidebar on its side, level with the row and growing inwards", () => {
    expect(cardPlace({ ...window, at, side: "left" })).toEqual({ left: 258, maxWidth: 340, top: 100 });
    expect(cardPlace({ ...window, at: { ...at, y: 700 }, side: "right" })).toEqual({ right: 258, maxWidth: 340, bottom: 66 });
  });

  test("narrower in a small window", () => {
    expect(cardPlace({ ...window, windowWidth: 500, at, side: "left" }).maxWidth).toBe(234);
  });
});

test("a very long address keeps its start and its end", () => {
  expect(cutMiddle("/short", 20)).toBe("/short");
  const cut = cutMiddle(`/start/${"x".repeat(900)}/the-end`, 100);
  expect(cut.length).toBe(100);
  expect(cut).toStartWith("/start/");
  expect(cut).toEndWith("/the-end");
});
