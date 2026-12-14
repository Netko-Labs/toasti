/**
 * The icon a Space wears (docs/decisions.md, 2026-12-14, "Spaces are
 * switched by icons"): one of Phosphor's, from the set New Space offers
 * (`shell/phosphor.ts`, `SPACE_ICON_TAGS`), found by its name, its tags or
 * a few everyday words. Saved Spaces from before had a letter (no icon) or
 * one of eight line icons: they load as the nearest Phosphor icon, the
 * letter's by the Space's name, or the house.
 */
import { type PhosphorName, SPACE_ICON_TAGS } from "../shell/phosphor.ts";

export type SpaceIcon = PhosphorName;

/** Every icon a Space may wear, in the grid's order. */
export const SPACE_ICONS: readonly SpaceIcon[] = Object.keys(SPACE_ICON_TAGS) as SpaceIcon[];

/** The house: a Space with nothing nearer. */
export const DEFAULT_SPACE_ICON: SpaceIcon = "house";
/** An agent's Space wears the robot. */
export const AGENT_SPACE_ICON: SpaceIcon = "robot";

/** The eight line icons Spaces had before, as Phosphor's. */
const OLD_ICONS: Record<string, SpaceIcon> = {
  home: "house",
  bag: "shopping-bag",
  book: "book-open",
  code: "code",
  plane: "airplane-tilt",
  star: "star",
  cart: "shopping-cart",
  leaf: "leaf",
};

/** Everyday words a Space is named by, and the icon each suggests. */
const WORDS: Record<string, SpaceIcon> = {
  home: "house",
  house: "house",
  family: "house",
  personal: "user",
  me: "user",
  work: "briefcase",
  job: "briefcase",
  office: "briefcase",
  business: "briefcase",
  trip: "airplane-tilt",
  trips: "airplane-tilt",
  travel: "airplane-tilt",
  holiday: "airplane-tilt",
  vacation: "airplane-tilt",
  music: "music-notes",
  study: "graduation-cap",
  school: "graduation-cap",
  university: "graduation-cap",
  class: "graduation-cap",
  learn: "graduation-cap",
  cook: "cooking-pot",
  cooking: "cooking-pot",
  recipes: "cooking-pot",
  kitchen: "cooking-pot",
  food: "fork-knife",
  bake: "bread",
  baking: "bread",
  shop: "shopping-bag",
  shopping: "shopping-bag",
  games: "game-controller",
  gaming: "game-controller",
  fitness: "barbell",
  gym: "barbell",
  money: "piggy-bank",
  finance: "piggy-bank",
  bank: "bank",
  reading: "books",
  books: "books",
  dev: "code",
  coding: "code",
  photos: "camera",
  photo: "camera",
  garden: "plant",
  pets: "paw-print",
  dog: "dog",
  movies: "film-slate",
  film: "film-slate",
  news: "newspaper",
  art: "palette",
  design: "palette",
  health: "heartbeat",
  sport: "basketball",
  sports: "basketball",
  research: "flask",
  science: "flask",
  side: "rocket",
  project: "rocket",
  projects: "rocket",
  ideas: "lightbulb",
  camping: "tent",
  outdoors: "mountains",
};

export function isSpaceIcon(value: unknown): value is SpaceIcon {
  return typeof value === "string" && Object.hasOwn(SPACE_ICON_TAGS, value);
}

/** The words of a name, lowercased. */
const wordsOf = (text: string): string[] => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** The icon a Space named `name` suggests: by its words, then by Phosphor's names and tags; else the house. */
export function guessSpaceIcon(name: string): SpaceIcon {
  const words = wordsOf(name);
  for (const word of words) {
    const known = WORDS[word];
    if (known) return known;
  }
  for (const word of words) {
    if (word.length < 3) continue;
    const named = SPACE_ICONS.find((icon) => icon.split("-").includes(word));
    if (named) return named;
    const tagged = SPACE_ICONS.find((icon) => wordsOf(SPACE_ICON_TAGS[icon] ?? "").includes(word));
    if (tagged) return tagged;
  }
  return DEFAULT_SPACE_ICON;
}

/** A saved Space's icon as today's: one of the set, an old line icon's, or (a letter) the name's guess. */
export function spaceIconFor(saved: unknown, name: string): SpaceIcon {
  if (isSpaceIcon(saved)) return saved;
  if (typeof saved === "string" && Object.hasOwn(OLD_ICONS, saved)) return OLD_ICONS[saved] as SpaceIcon;
  return guessSpaceIcon(name);
}

/** The icons that answer `query` (New Space's search): by name, tag or everyday word; all of them for none. */
export function searchSpaceIcons(query: string): SpaceIcon[] {
  const words = wordsOf(query);
  if (words.length === 0) return [...SPACE_ICONS];
  const suggested = new Set(words.map((word) => WORDS[word]).filter((icon): icon is SpaceIcon => icon !== undefined));
  return SPACE_ICONS.filter(
    (icon) =>
      suggested.has(icon) ||
      words.every((word) => icon.includes(word) || wordsOf(SPACE_ICON_TAGS[icon] ?? "").some((tag) => tag.startsWith(word))),
  );
}
