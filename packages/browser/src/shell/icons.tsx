/**
 * The shell's icons: Phosphor's (https://phosphoricons.com, MIT License,
 * Copyright (c) 2023 Phosphor Icons; `PHOSPHOR-LICENSE` beside this file),
 * vendored as SVG bodies by `scripts/phosphor.ts` and tinted by Metal.
 *
 * Icons stand bare, never on a tile (docs/decisions.md, "No tiles"):
 * regular at rest, filled when selected (`weight="fill"`, in the accent);
 * bold only for small marks (a check, a caret) that would thin out.
 */
import { Svg } from "@mirinjs/metal";
import { PHOSPHOR, type PhosphorName } from "./phosphor.ts";

/** The names the shell has always used, as Phosphor's. */
const ALIAS = {
  back: "arrow-left",
  forward: "arrow-right",
  reload: "arrow-clockwise",
  lock: "lock-simple",
  up: "caret-up",
  down: "caret-down",
  close: "x",
  search: "magnifying-glass",
  split: "square-split-horizontal",
  sidebar: "sidebar-simple",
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

/** The icon as one SVG for Metal to tint. */
export function iconSvg(name: IconName, weight: IconWeight = "regular"): string {
  const body = PHOSPHOR[phosphorName(name)][WEIGHT[weight]];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" fill="currentColor">${body}</svg>`;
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
  return <Svg markup={iconSvg(name, weight)} size={size} color={color} />;
}
