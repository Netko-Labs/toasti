/**
 * Colour arithmetic on `#RRGGBB`: mixing, alpha, WCAG luminance and
 * contrast. Shared by the glass (`glass.ts`) and the palette (`palette.ts`),
 * which needs it without the glass (the glass reads the palette).
 */

function channels(hex: string): [number, number, number] {
  return [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16)) as [number, number, number];
}

function toHex(values: number[]): string {
  return `#${values
    .map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase()}`;
}

/** `a` over `b` at weight `w` (0 to 1), as `#RRGGBB`. */
export function mix(a: string, b: string, w: number): string {
  const x = channels(a);
  const y = channels(b);
  return toHex(x.map((v, i) => v * w + (y[i] as number) * (1 - w)));
}

/** The words on a solid button or glyph: white wherever it keeps 4.5:1 (on a strong colour it reads better than black at the same ratio). */
export function inkOnFill(fill: string): string {
  return contrast("#FFFFFF", fill) >= 4.5 ? "#FFFFFF" : "#000000";
}

/** The colour under a glyph after a solid or translucent fill is drawn. */
export function over(fill: string, ground: string): string {
  if (fill.length !== 9) return fill;
  return mix(fill, ground, Number.parseInt(fill.slice(7), 16) / 255);
}

/** `#RRGGBB` at an opacity (0 to 1), as `#RRGGBBAA`. */
export function withAlpha(hex: string, alpha: number): string {
  return `${hex.slice(0, 7).toUpperCase()}${Math.round(Math.min(1, Math.max(0, alpha)) * 255)
    .toString(16)
    .padStart(2, "0")
    .toUpperCase()}`;
}

/** WCAG relative luminance. */
export function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio, 1 to 21. */
export function contrast(a: string, b: string): number {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
