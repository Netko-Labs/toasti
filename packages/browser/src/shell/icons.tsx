/**
 * The shell's icons: Phosphor's (https://phosphoricons.com, MIT License,
 * Copyright (c) 2023 Phosphor Icons; `PHOSPHOR-LICENSE` beside this file),
 * vendored as SVG bodies by `scripts/phosphor.ts` and tinted by Metal.
 *
 * Icons stand bare, never on a tile (docs/decisions.md, "No tiles"):
 * regular at rest, filled when selected (`weight="fill"`, in the accent);
 * bold only for small marks (a check, a caret) that would thin out.
 * Regular gains an outline stroke at small sizes so its 16-unit lines hold
 * about 1.35pt on screen, the way SF Symbols thicken as they shrink.
 */
import { Svg } from "@mirinjs/metal";
import { PHOSPHOR, type PhosphorName } from "./phosphor.ts";

/** The names the shell has always used, as Phosphor's. */
const ALIAS = {
  back: "caret-left",
  forward: "caret-right",
  reload: "arrow-clockwise",
  lock: "lock-simple",
  up: "caret-up",
  down: "caret-down",
  close: "x",
  search: "magnifying-glass",
  split: "square-split-horizontal",
  sidebar: "sidebar-simple",
  sidebarRight: "sidebar-simple",
  alert: "warning",
  move: "arrow-bend-up-right",
  sweep: "broom",
  edit: "pencil-simple",
  pin: "push-pin",
  chevronRight: "caret-right",
  chevronDown: "caret-down",
  home: "house",
  bag: "shopping-bag",
  book: "book-open",
  plane: "airplane-tilt",
  cart: "shopping-cart",
  sound: "speaker-high",
  muted: "speaker-slash",
  previous: "skip-back",
  next: "skip-forward",
  pip: "picture-in-picture",
  goTo: "arrow-up-right",
  download: "download-simple",
  library: "books",
  more: "dots-three",
  settings: "gear-six",
  sliders: "sliders-horizontal",
  history: "clock-counter-clockwise",
  bookmark: "bookmark-simple",
} as const satisfies Record<string, PhosphorName>;

export type IconName = keyof typeof ALIAS | PhosphorName;

/** At rest, selected, or a small mark drawn heavier. */
export type IconWeight = "regular" | "fill" | "bold";

const WEIGHT: Record<IconWeight, 0 | 1 | 2> = { regular: 0, fill: 1, bold: 2 };

/** The Phosphor icon a name draws. */
export function phosphorName(name: IconName): PhosphorName {
  return (ALIAS as Record<string, PhosphorName>)[name] ?? (name as PhosphorName);
}

/** Whether `name` is an icon the shell has. */
export function isIconName(name: unknown): name is IconName {
  return typeof name === "string" && (Object.hasOwn(ALIAS, name) || Object.hasOwn(PHOSPHOR, name));
}

const REGULAR_LINE = 16;
const BOLD_LINE = 24;
const TARGET_LINE_PT = 1.35;

/** Extra outline, in 256-grid units, that keeps regular lines legible at `size` points. */
export function opticalStroke(size: number): number {
  const needed = (TARGET_LINE_PT * 256) / size - REGULAR_LINE;
  const clamped = Math.min(Math.max(needed, 0), BOLD_LINE - REGULAR_LINE);
  return Math.round(clamped * 2) / 2;
}

/** The icon as one SVG for Metal to tint; `size` turns on optical weight for regular. */
export function iconSvg(name: IconName, weight: IconWeight = "regular", size?: number): string {
  const shape = PHOSPHOR[phosphorName(name)][WEIGHT[weight]];
  // Reflect just the panel mark, keeping its view box and hit area.
  const body = name === "sidebarRight" ? `<g transform="translate(256 0) scale(-1 1)">${shape}</g>` : shape;
  const stroke = weight === "regular" && size !== undefined ? opticalStroke(size) : 0;
  const outline =
    stroke > 0
      ? ` stroke="currentColor" stroke-width="${stroke}" stroke-linejoin="round" stroke-linecap="round"`
      : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" fill="currentColor"${outline}>${body}</svg>`;
}

export function Icon({
  name,
  size = 16,
  color,
  weight = "regular",
}: {
  name: IconName;
  size?: number;
  color: string;
  weight?: IconWeight;
}): React.ReactElement {
  return <Svg markup={iconSvg(name, weight, size)} size={size} color={color} />;
}
