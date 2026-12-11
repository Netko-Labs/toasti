/**
 * The few icons the shell draws: lucide's (https://lucide.dev, ISC license,
 * Copyright (c) Lucide Contributors), copied as SVG and tinted by Metal; a
 * few line icons (the Spaces' tile icons) are the canvas's, drawn in the
 * same style.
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
  up: svg(`<path d="m18 15-6-6-6 6"/>`),
  down: svg(`<path d="m6 9 6 6 6-6"/>`),
  close: svg(`<path d="M18 6 6 18"/><path d="m6 6 12 12"/>`),
  search: svg(`<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>`),
  split: svg(`<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M12 3v18"/>`),
  sidebar: svg(`<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/>`),
  sun: svg(
    `<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>`,
  ),
  moon: svg(`<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>`),
  monitor: svg(`<rect width="20" height="14" x="2" y="3" rx="2"/><path d="M8 21h8"/><path d="M12 17v4"/>`),
  palette: svg(
    `<path d="M12 22a1 1 0 0 1 0-20 10 9 0 0 1 10 9 5 5 0 0 1-5 5h-2.25a1.75 1.75 0 0 0-1.4 2.8l.3.4a1.75 1.75 0 0 1-1.4 2.8z"/><circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/>`,
  ),
  check: svg(`<path d="M20 6 9 17l-5-5"/>`),
  clock: svg(`<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>`),
  download: svg(`<path d="M12 15V3"/><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/>`),
  pause: svg(`<rect x="14" y="4" width="4" height="16" rx="1"/><rect x="6" y="4" width="4" height="16" rx="1"/>`),
  play: svg(`<path d="M6 3 20 12 6 21z"/>`),
  file: svg(`<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/>`),
  alert: svg(`<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>`),
  move: svg(`<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>`),
  sweep: svg(`<rect width="20" height="5" x="2" y="3" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8"/><path d="M10 12h4"/>`),
  edit: svg(`<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>`),
  folder: svg(
    `<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.7-.9l-.8-1.2A2 2 0 0 0 7.9 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>`,
  ),
  pin: svg(`<path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>`),
  trash: svg(`<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>`),
  chevronRight: svg(`<path d="m9 18 6-6-6-6"/>`),
  chevronDown: svg(`<path d="m6 9 6 6 6-6"/>`),
  home: svg(`<path d="M3 11 12 4l9 7v9H3z"/><path d="M10 20v-5h4v5"/>`),
  bag: svg(`<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>`),
  book: svg(`<path d="M4 5h6a2 2 0 0 1 2 2v12a2 2 0 0 0-2-2H4z"/><path d="M20 5h-6a2 2 0 0 0-2 2v12a2 2 0 0 1 2-2h6z"/>`),
  code: svg(`<path d="m8 8-4 4 4 4"/><path d="m16 8 4 4-4 4"/>`),
  plane: svg(`<path d="M3 13 21 5l-6 16-3-7z"/>`),
  star: svg(`<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>`),
  cart: svg(`<path d="M3 4h2l2 11h11l2-8H6"/><circle cx="9" cy="19" r="1"/><circle cx="17" cy="19" r="1"/>`),
  leaf: svg(`<path d="M5 19C5 10 11 5 19 5c0 8-5 14-14 14z"/><path d="m5 19 7-7"/>`),
  // The canvas's speaker (Tab row states): playing, and muted.
  sound: svg(`<path d="M11 5 6 9H2v6h4l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a10 10 0 0 1 0 14"/>`),
  muted: svg(`<path d="M11 5 6 9H2v6h4l5 4z"/><path d="m22 9-6 6"/><path d="m16 9 6 6"/>`),
  // The now-playing card's (lucide's skip-back, skip-forward, picture-in-picture-2, arrow-up-right).
  previous: svg(`<path d="M19 20 9 12l10-8z"/><path d="M5 19V5"/>`),
  next: svg(`<path d="m5 4 10 8-10 8z"/><path d="M19 5v14"/>`),
  pip: svg(`<path d="M21 9V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v10c0 1.1.9 2 2 2h4"/><rect width="10" height="7" x="12" y="13" rx="2"/>`),
  goTo: svg(`<path d="M7 7h10v10"/><path d="M7 17 17 7"/>`),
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
