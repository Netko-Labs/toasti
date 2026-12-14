/**
 * The stub's favicons: the invented sites' marks from the experience
 * canvas (`Favicon`, https://claude.ai/artifact/QHDZkusMhBVJi5umHCHoBM),
 * drawn here as vectors. Metal tints an `<Svg>` as one mask, so each mark
 * is layers of one colour each, stacked. Bare glyphs take a lighter twin
 * on a dark surface so they keep 3:1 there; marks on their own tile keep
 * their colours. The globe stands for a page without a favicon.
 */

export interface MarkLayer {
  /** The layer's shapes, in a 16 × 16 box. */
  body: string;
  /** Its colour by day, and on a dark surface. */
  light: string;
  dark: string;
}

const fixed = (body: string, color: string): MarkLayer => ({ body, light: color, dark: color });
const twin = (body: string, light: string, dark: string): MarkLayer => ({ body, light, dark });

export const MARKS = {
  broth: [
    twin(
      `<path d="M1.6 7.4h12.8a6.4 6.4 0 0 1-6.4 6.6 6.4 6.4 0 0 1-6.4-6.6z" fill="#000"/><path d="M6 1.6c-.9 1.1.9 2 0 3.8M10 1.6c-.9 1.1.9 2 0 3.8" fill="none" stroke="#000" stroke-width="1.4" stroke-linecap="round"/>`,
      "#2F7D5B",
      "#6FBF97",
    ),
  ],
  tide: [
    fixed(`<circle cx="8" cy="8" r="8" fill="#000"/>`, "#2F6BA3"),
    fixed(
      `<path d="M2.8 6.6q1.3-1.7 2.6 0t2.6 0 2.6 0 2.6 0M2.8 10.2q1.3-1.7 2.6 0t2.6 0 2.6 0 2.6 0" fill="none" stroke="#000" stroke-width="1.5" stroke-linecap="round"/>`,
      "#FFFFFF",
    ),
  ],
  ume: [
    twin(`<circle cx="8" cy="9.6" r="5.6" fill="#000"/>`, "#A8435A", "#E58AA0"),
    fixed(`<path d="M8 6.6v2.8" stroke="#000" stroke-width="1.1" stroke-linecap="round"/>`, "#00000038"),
    twin(
      `<path d="M8.1 4.5c.3-2 1.9-3.2 4.4-3.1-.4 2-2 3.2-4.4 3.1z" fill="#000"/><path d="M7.8 3.4v1.8" stroke="#000" stroke-width="1.2" stroke-linecap="round"/>`,
      "#2F7D5B",
      "#6FBF97",
    ),
  ],
  kettle: [
    fixed(`<rect width="16" height="16" rx="3.6" fill="#000"/>`, "#7A4F2A"),
    fixed(
      `<path d="M5.6 6.4c0-2.7 4.8-2.7 4.8 0" fill="none" stroke="#000" stroke-width="1.2"/><path d="M3.9 12.8 4.8 7.6a1.2 1.2 0 0 1 1.2-1h4a1.2 1.2 0 0 1 1.2 1l.9 5.2z" fill="#000"/><path d="M11.5 8.8 13.2 7" stroke="#000" stroke-width="1.4" stroke-linecap="round"/>`,
      "#FFFFFF",
    ),
  ],
  kombu: [
    twin(
      `<path d="M5.9 5.4V4.3a2.1 2.1 0 0 1 4.2 0v1.1" fill="none" stroke="#000" stroke-width="1.4" stroke-linecap="round"/><path d="M3 5.4h10l-.8 8.5a1 1 0 0 1-1 .9H4.8a1 1 0 0 1-1-.9z" fill="#000"/>`,
      "#3D7AB0",
      "#6FA8DC",
    ),
    fixed(`<path d="M5.6 10.2q1.2-1.5 2.4 0t2.4 0" fill="none" stroke="#000" stroke-width="1.3" stroke-linecap="round"/>`, "#FFFFFF"),
  ],
  miso: [
    fixed(`<rect width="16" height="16" rx="3.6" fill="#000"/>`, "#B4632A"),
    fixed(`<rect x="4" y="3.2" width="8" height="2.3" rx="0.8" fill="#000"/>`, "#FFFFFF"),
    fixed(`<path d="M4.7 6.3h6.6v5.8a1.4 1.4 0 0 1-1.4 1.4H6.1a1.4 1.4 0 0 1-1.4-1.4z" fill="#000"/>`, "#FCE4D4"),
  ],
  knife: [
    twin(`<path d="M1.6 14.4 10.3 5.7l2 2C9.6 11.2 6.3 13.6 1.6 14.4z" fill="#000"/>`, "#5B6470", "#AEB6C2"),
    twin(`<path d="M10.8 5.2l1.9-1.9a1.35 1.35 0 0 1 1.9 1.9l-1.9 1.9z" fill="#000"/>`, "#8A5A0E", "#D29A4A"),
  ],
  noodle: [
    twin(`<path d="M8 1.1a5.1 5.1 0 0 0-5.1 5.1c0 3.9 5.1 8.7 5.1 8.7s5.1-4.8 5.1-8.7A5.1 5.1 0 0 0 8 1.1z" fill="#000"/>`, "#D9434E", "#EE7F86"),
    fixed(`<circle cx="8" cy="6.2" r="2" fill="#000"/>`, "#FFFFFF"),
  ],
  pantry: [
    fixed(`<rect width="16" height="16" rx="3.6" fill="#000"/>`, "#1F4A3C"),
    fixed(`<path d="M3.8 3.4v9.2" stroke="#000" stroke-width="1.3" stroke-linecap="round"/>`, "#8FD0B5"),
    fixed(`<path d="M6 4.2h6.2M6 6.8h6.2M6 9.4h6.2M6 12h3.6" stroke="#000" stroke-width="1.3" stroke-linecap="round"/>`, "#DDEFE5"),
  ],
  timer: [
    twin(
      `<circle cx="8" cy="9.3" r="5.3" fill="none" stroke="#000" stroke-width="1.7"/><path d="M8 9.3V6.7M6.3 1.6h3.4M8 1.8v2.2" stroke="#000" stroke-width="1.7" stroke-linecap="round"/>`,
      "#B4632A",
      "#F2B36B",
    ),
  ],
  simmer: [
    fixed(`<circle cx="8" cy="8" r="8" fill="#000"/>`, "#B23A44"),
    fixed(`<path d="M6.4 5v6L11.3 8z" fill="#000" stroke="#000" stroke-width="0.9" stroke-linejoin="round"/>`, "#FFFFFF"),
  ],
  wiki: [
    twin(
      `<path d="M8 4.4C6.5 3.3 4.4 3 1.6 3.3v9.5c2.8-.3 4.9 0 6.4 1.1 1.5-1.1 3.6-1.4 6.4-1.1V3.3c-2.8-.3-4.9 0-6.4 1.1zM8 4.6v9.1" fill="none" stroke="#000" stroke-width="1.5" stroke-linejoin="round"/>`,
      "#4A6478",
      "#9DB4C8",
    ),
  ],
  intranet: [
    fixed(`<rect width="16" height="16" rx="3.6" fill="#000"/>`, "#4A6478"),
    fixed(`<path d="M4.4 13.2V4a.8.8 0 0 1 .8-.8h5.6a.8.8 0 0 1 .8.8v9.2z" fill="#000"/>`, "#FFFFFF"),
    fixed(`<path d="M6.4 5.6h1M8.6 5.6h1M6.4 8h1M8.6 8h1M8 10.6v2.6" stroke="#000" stroke-width="1.2" stroke-linecap="round"/>`, "#4A6478"),
  ],
  globe: [
    twin(
      `<circle cx="8" cy="8" r="6.3" fill="none" stroke="#000" stroke-width="1.3"/><path d="M1.8 8h12.4M8 1.7c-2.3 2.5-2.3 10.1 0 12.6M8 1.7c2.3 2.5 2.3 10.1 0 12.6" fill="none" stroke="#000" stroke-width="1.3"/>`,
      "#6B5B4F",
      "#AEAEB2",
    ),
  ],
} as const satisfies Record<string, readonly MarkLayer[]>;

export type MarkName = keyof typeof MARKS;

/** A favicon that names one of the stub's marks: `mark:<name>`. */
export const MARK_PREFIX = "mark:";

export function markOf(favicon: string | undefined): MarkName | null {
  if (!favicon?.startsWith(MARK_PREFIX)) return null;
  const name = favicon.slice(MARK_PREFIX.length);
  return Object.hasOwn(MARKS, name) ? (name as MarkName) : null;
}

export function markSvg(layer: MarkLayer): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16">${layer.body}</svg>`;
}
