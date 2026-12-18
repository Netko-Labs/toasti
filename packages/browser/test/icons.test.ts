import { describe, expect, test } from "bun:test";
import { iconSvg, isIconName, opticalStroke, phosphorName } from "../src/shell/icons.tsx";

describe("shell icons", () => {
  test("the sidebar toggle shows the side where the panel opens", () => {
    for (const weight of ["regular", "fill"] as const) {
      expect(iconSvg("sidebarRight", weight, 18)).toContain('transform="translate(256 0) scale(-1 1)"');
      expect(iconSvg("sidebar", weight, 18)).not.toContain("scale(-1");
    }
  });

  test("navigation reads as Mac chevrons", () => {
    expect(phosphorName("back")).toBe("caret-left");
    expect(phosphorName("forward")).toBe("caret-right");
    expect(isIconName("back")).toBe(true);
  });

  test("regular lines thicken as icons shrink, never past bold", () => {
    expect(opticalStroke(28)).toBe(0);
    expect(opticalStroke(22)).toBe(0);
    expect(opticalStroke(16)).toBe(5.5);
    expect(opticalStroke(13)).toBe(8);
    expect(opticalStroke(11)).toBe(8);
    for (const size of [11, 12, 13, 14, 15, 16, 17, 18, 20]) {
      expect(opticalStroke(size)).toBeGreaterThanOrEqual(opticalStroke(size + 1));
    }
  });

  test("only sized regular icons carry the optical outline", () => {
    expect(iconSvg("search", "regular", 16)).toContain('stroke-width="5.5"');
    expect(iconSvg("search", "regular", 24)).not.toContain("stroke");
    expect(iconSvg("search", "fill", 12)).not.toContain("stroke");
    expect(iconSvg("check", "bold", 12)).not.toContain("stroke");
    expect(iconSvg("search")).not.toContain("stroke");
  });
});
