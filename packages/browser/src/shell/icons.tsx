/**
 * The few icons the shell draws: lucide's (https://lucide.dev, ISC license,
 * Copyright (c) Lucide Contributors), copied as SVG and tinted by Metal.
 */
import { Svg } from "@mirinjs/metal";

const svg = (body: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

export const ICONS = {
  back: svg(`<path d="m15 18-6-6 6-6"/>`),
  forward: svg(`<path d="m9 18 6-6-6-6"/>`),
  reload: svg(`<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/>`),
  lock: svg(`<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>`),
  plus: svg(`<path d="M5 12h14"/><path d="M12 5v14"/>`),
  close: svg(`<path d="M18 6 6 18"/><path d="m6 6 12 12"/>`),
  search: svg(`<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>`),
  split: svg(`<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M12 3v18"/>`),
  sidebar: svg(`<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/>`),
  sun: svg(
    `<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>`,
  ),
  moon: svg(`<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>`),
  monitor: svg(`<rect width="20" height="14" x="2" y="3" rx="2"/><path d="M8 21h8"/><path d="M12 17v4"/>`),
  globe: svg(
    `<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>`,
  ),
} as const;

export type IconName = keyof typeof ICONS;

export function Icon({
  name,
  size = 16,
  color,
}: {
  name: IconName;
  size?: number;
  color: string;
}): React.ReactElement {
  return <Svg markup={ICONS[name]} size={size} color={color} />;
}
