/**
 * A squircle: a rounded rectangle whose corners ease into its sides, as macOS draws its own.
 * Metal rounds a view's corners with plain arcs, so this is a drawing laid behind the content.
 */
import { Svg, View } from "@mirinjs/metal";
import { useMemo } from "react";

/** How much of a side one corner takes, in radii. */
const REACH = 1.52866483;

/** A corner for a radius of 1: distances from it along the side the path comes in on, and along the one it leaves on. */
const CORNER = [
  "L", [REACH, 0],
  "C", [1.08849323, 0], [0.86840689, 0], [0.66993427, 0.065496],
  "L", [0.63149399, 0.074911],
  "C", [0.37282392, 0.16905899], [0.16906013, 0.37282401], [0.074911, 0.63149399],
  "C", [0, 0.86840701], [0, 1.08849299], [0, REACH],
] as const;

/** The path, clockwise from the top. A radius too large for the box is cut to what fits. */
export function squirclePath(width: number, height: number, radius: number): string {
  const r = Math.min(radius, Math.min(width, height) / 2 / REACH);
  const corners: ((along: number, off: number) => [number, number])[] = [
    (along, off) => [width - along * r, off * r],
    (along, off) => [width - off * r, height - along * r],
    (along, off) => [along * r, height - off * r],
    (along, off) => [off * r, along * r],
  ];
  const steps = corners.flatMap((corner) =>
    CORNER.map((step) => (typeof step === "string" ? step : corner(step[0], step[1]).map((n) => Number(n.toFixed(3))).join(" "))),
  );
  return `M${steps.slice(1).join(" ")} Z`;
}

/** Fills its parent, `width` by `height`, behind what comes after it. */
export function Squircle({ width, height, radius, color }: { width: number; height: number; radius: number; color: string }): React.ReactElement {
  const markup = useMemo(
    () => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}"><path d="${squirclePath(width, height, radius)}" fill="#000"/></svg>`,
    [width, height, radius],
  );
  return (
    <View style={{ position: "absolute", top: 0, left: 0 }}>
      <Svg markup={markup} width={width} height={height} color={color} />
    </View>
  );
}
