/**
 * Split view's layout (docs/bridge.md, "Split view and Glance"): where each page shown at once
 * goes, as rows and columns the person resizes, swaps and fills, kept per Space and with the
 * session. Chrome knows none of it: each page is its own window in its own embed, sized by the
 * box the shell gives it. Pure: the tree, the rectangles it makes in the page area, and the
 * Glance's card.
 *
 * A leaf names a page: `MAIN`, the page area's own tab (whichever the main window shows), or a
 * pane's tab id. A container lays its parts out in a row or a column, each part a share of it.
 */

/** The leaf of the page area's own tab: whichever tab the main window shows. */
export const MAIN = "main";

export type SplitNode = { page: string } | { dir: "row" | "column"; parts: SplitNode[]; sizes: number[] };

export interface SplitLayout {
  tree: SplitNode;
  /** The page that has the whole page area for now ("Give this pane the whole page"), the rest kept. */
  whole?: string;
}

/** A part never gets less than this share of its row or column. */
export const MIN_SHARE = 0.12;

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Where a page goes in the page area. */
export interface PageRect extends Rect {
  page: string;
}

/**
 * A handle between two parts of a row (dragged across) or a column (dragged up and down): the
 * gap between them. `path` and `index` name it for `resizeSplit` (between `parts[index]` and
 * `parts[index + 1]` of the container at `path`); `span` is the container's length along its
 * direction, so a drag of `dx` pixels is `dx / span` of it.
 */
export interface SplitHandle extends Rect {
  path: number[];
  index: number;
  dir: "row" | "column";
  span: number;
}

const isLeaf = (node: SplitNode): node is { page: string } => "page" in node;

/** Every page in the tree, in reading order (left to right, top to bottom). */
export function pagesIn(node: SplitNode): string[] {
  return isLeaf(node) ? [node.page] : node.parts.flatMap(pagesIn);
}

/** Shares that add up to 1, none below `MIN_SHARE` (as far as the count allows). */
function normalized(sizes: readonly number[]): number[] {
  const positive = sizes.map((size) => (Number.isFinite(size) && size > 0 ? size : 0));
  const total = positive.reduce((sum, size) => sum + size, 0);
  if (total <= 0) return sizes.map(() => 1 / sizes.length);
  return positive.map((size) => size / total);
}

/** The tree without `pages` left out: emptied containers go, and a container of one is its part. */
function prune(node: SplitNode, keep: ReadonlySet<string>): SplitNode | null {
  if (isLeaf(node)) return keep.has(node.page) ? node : null;
  const parts: SplitNode[] = [];
  const sizes: number[] = [];
  node.parts.forEach((part, i) => {
    const pruned = prune(part, keep);
    if (pruned) {
      parts.push(pruned);
      sizes.push(node.sizes[i] ?? 0);
    }
  });
  if (parts.length === 0) return null;
  if (parts.length === 1) return parts[0] ?? null;
  // A part of the same direction joins its parent's parts, at its share.
  const flat: SplitNode[] = [];
  const flatSizes: number[] = [];
  const shares = normalized(sizes);
  parts.forEach((part, i) => {
    if (!isLeaf(part) && part.dir === node.dir) {
      const inner = normalized(part.sizes);
      part.parts.forEach((child, j) => {
        flat.push(child);
        flatSizes.push((shares[i] ?? 0) * (inner[j] ?? 0));
      });
    } else {
      flat.push(part);
      flatSizes.push(shares[i] ?? 0);
    }
  });
  return { dir: node.dir, parts: flat, sizes: normalized(flatSizes) };
}

/** The leaf with the most room in a 16:10 page area (the last of equals), with its shape. */
function roomiest(node: SplitNode): { path: number[]; wide: boolean } {
  let best = { path: [] as number[], area: -1, wide: true };
  const walk = (at: SplitNode, path: number[], width: number, height: number): void => {
    if (isLeaf(at)) {
      if (width * height >= best.area) best = { path, area: width * height, wide: width >= height };
      return;
    }
    const sizes = normalized(at.sizes);
    at.parts.forEach((part, i) => {
      const share = sizes[i] ?? 0;
      walk(part, [...path, i], at.dir === "row" ? width * share : width, at.dir === "column" ? height * share : height);
    });
  };
  walk(node, [], 1.6, 1);
  return { path: best.path, wide: best.wide };
}

/** `node` with the leaf at `path` split in two: it and `page`, across if it's wide, else stacked. */
function splitLeaf(node: SplitNode, path: readonly number[], page: string, wide: boolean): SplitNode {
  if (path.length === 0) return { dir: wide ? "row" : "column", parts: [node, { page }], sizes: [0.5, 0.5] };
  if (isLeaf(node)) return node;
  const [i, ...rest] = path;
  const parts = node.parts.map((part, j) => (j === i ? splitLeaf(part, rest, page, wide) : part));
  return prune({ ...node, parts }, new Set(pagesIn({ ...node, parts }))) ?? node;
}

/**
 * The layout for `pages` (`MAIN` and the panes' tabs, in Chrome's order): pages that went are
 * taken out, and each new one splits the roomiest page, across a wide one and under a tall one
 * (two pages side by side, a third under the second, a fourth under the first). None for fewer
 * than two pages.
 */
export function fitLayout(layout: SplitLayout | undefined, pages: readonly string[]): SplitLayout | null {
  if (pages.length < 2) return null;
  const keep = new Set(pages);
  let tree = layout ? prune(layout.tree, keep) : null;
  for (const page of pages) {
    if (tree === null) {
      tree = { page };
      continue;
    }
    if (pagesIn(tree).includes(page)) continue;
    const { path, wide } = roomiest(tree);
    tree = splitLeaf(tree, path, page, wide);
  }
  if (tree === null) return null;
  const whole = layout?.whole !== undefined && keep.has(layout.whole) ? layout.whole : undefined;
  return { tree, ...(whole !== undefined ? { whole } : {}) };
}

/** Each page's rectangle in a page area of `width` by `height`, with `gap` between pages. */
export function layoutRects(layout: SplitLayout, width: number, height: number, gap: number): PageRect[] {
  if (layout.whole !== undefined) return [{ page: layout.whole, x: 0, y: 0, width, height }];
  return walkRects(layout.tree, { x: 0, y: 0, width, height }, gap, [], () => {});
}

/** The handles between parts, for the UI to draw and drag (none while one page has it all). */
export function layoutHandles(layout: SplitLayout, width: number, height: number, gap: number): SplitHandle[] {
  if (layout.whole !== undefined) return [];
  const handles: SplitHandle[] = [];
  walkRects(layout.tree, { x: 0, y: 0, width, height }, gap, [], (handle) => handles.push(handle));
  return handles;
}

function walkRects(node: SplitNode, box: Rect, gap: number, path: number[], handle: (handle: SplitHandle) => void): PageRect[] {
  if (isLeaf(node)) return [{ page: node.page, ...box }];
  const row = node.dir === "row";
  const length = row ? box.width : box.height;
  const free = Math.max(0, length - gap * (node.parts.length - 1));
  const sizes = normalized(node.sizes);
  const rects: PageRect[] = [];
  let at = row ? box.x : box.y;
  node.parts.forEach((part, i) => {
    // Whole pixels, the last part taking what rounding left.
    const end = i === node.parts.length - 1 ? (row ? box.x + box.width : box.y + box.height) : Math.round(at + free * (sizes[i] ?? 0));
    const size = Math.max(0, end - at);
    const inner: Rect = row ? { x: at, y: box.y, width: size, height: box.height } : { x: box.x, y: at, width: box.width, height: size };
    rects.push(...walkRects(part, inner, gap, [...path, i], handle));
    if (i < node.parts.length - 1) {
      handle(
        row
          ? { x: end, y: box.y, width: gap, height: box.height, path, index: i, dir: "row", span: free }
          : { x: box.x, y: end, width: box.width, height: gap, path, index: i, dir: "column", span: free },
      );
    }
    at = end + gap;
  });
  return rects;
}

function nodeAt(node: SplitNode, path: readonly number[]): SplitNode | null {
  let at: SplitNode = node;
  for (const i of path) {
    if (isLeaf(at)) return null;
    const next = at.parts[i];
    if (!next) return null;
    at = next;
  }
  return at;
}

function replaceAt(node: SplitNode, path: readonly number[], replacement: SplitNode): SplitNode {
  if (path.length === 0 || isLeaf(node)) return path.length === 0 ? replacement : node;
  const [i, ...rest] = path;
  return { ...node, parts: node.parts.map((part, j) => (j === i ? replaceAt(part, rest, replacement) : part)) };
}

/**
 * Moves the handle between `parts[index]` and `parts[index + 1]` of the container at `path` by
 * `by` (a share of the container: a drag's pixels over the handle's `span`), keeping each of the
 * two at least `MIN_SHARE`. Anything else is left as it was.
 */
export function resizeSplit(layout: SplitLayout, path: readonly number[], index: number, by: number): SplitLayout {
  const node = nodeAt(layout.tree, path);
  if (!node || isLeaf(node) || index < 0 || index >= node.parts.length - 1 || !Number.isFinite(by)) return layout;
  const sizes = normalized(node.sizes);
  const pair = (sizes[index] ?? 0) + (sizes[index + 1] ?? 0);
  const floor = Math.min(MIN_SHARE, pair / 2);
  const first = Math.min(pair - floor, Math.max(floor, (sizes[index] ?? 0) + by));
  sizes[index] = first;
  sizes[index + 1] = pair - first;
  return { ...layout, tree: replaceAt(layout.tree, path, { ...node, sizes }) };
}

/** Pages `a` and `b` change places; their rectangles stay. */
export function swapPages(layout: SplitLayout, a: string, b: string): SplitLayout {
  if (a === b) return layout;
  const pages = pagesIn(layout.tree);
  if (!pages.includes(a) || !pages.includes(b)) return layout;
  const swap = (node: SplitNode): SplitNode => {
    if (isLeaf(node)) return node.page === a ? { page: b } : node.page === b ? { page: a } : node;
    return { ...node, parts: node.parts.map(swap) };
  };
  const whole = layout.whole === a ? b : layout.whole === b ? a : layout.whole;
  return { tree: swap(layout.tree), ...(whole !== undefined ? { whole } : {}) };
}

/** The page after `page` in reading order, round: "Swap with the next pane". */
export function nextPage(layout: SplitLayout, page: string): string | null {
  const pages = pagesIn(layout.tree);
  const at = pages.indexOf(page);
  if (at < 0 || pages.length < 2) return null;
  return pages[(at + 1) % pages.length] ?? null;
}

/** `page` takes the whole page area, or (null) the split comes back. */
export function wholePage(layout: SplitLayout, page: string | null): SplitLayout {
  if (page === null || !pagesIn(layout.tree).includes(page)) return { tree: layout.tree };
  return { tree: layout.tree, whole: page };
}

/** Whether `value` is a layout as the session file keeps it (any page names). */
export function isSplitLayout(value: unknown): value is SplitLayout {
  if (typeof value !== "object" || value === null) return false;
  const { tree, whole } = value as Record<string, unknown>;
  return isSplitNode(tree, 0) && (whole === undefined || typeof whole === "string");
}

function isSplitNode(value: unknown, depth: number): value is SplitNode {
  if (typeof value !== "object" || value === null || depth > 8) return false;
  const node = value as Record<string, unknown>;
  if (typeof node.page === "string") return true;
  return (
    (node.dir === "row" || node.dir === "column") &&
    Array.isArray(node.parts) &&
    Array.isArray(node.sizes) &&
    node.parts.length >= 2 &&
    node.parts.length === node.sizes.length &&
    node.sizes.every((size) => typeof size === "number" && Number.isFinite(size)) &&
    node.parts.every((part) => isSplitNode(part, depth + 1))
  );
}

/** The layout with each page renamed by `rename` (to and from the session's addresses); none if a page has no name. */
export function renamePages(layout: SplitLayout, rename: (page: string) => string | null): SplitLayout | null {
  let missing = false;
  const walk = (node: SplitNode): SplitNode => {
    if (isLeaf(node)) {
      const page = rename(node.page);
      if (page === null) missing = true;
      return { page: page ?? node.page };
    }
    return { ...node, parts: node.parts.map(walk) };
  };
  const tree = walk(layout.tree);
  const whole = layout.whole === undefined ? undefined : rename(layout.whole);
  if (missing) return null;
  return { tree, ...(whole ? { whole } : {}) };
}

/**
 * The Glance's card in a page area of `width` by `height`: centred, at most 800 wide, leaving room
 * beside it for its buttons (`side`, a column 46 wide on the right) and under it for its keys.
 */
export function glanceRect(width: number, height: number): Rect {
  const side = 46;
  const cardWidth = Math.max(0, Math.min(800, width - 2 * (side + 24)));
  const top = Math.min(32, Math.round(height * 0.05));
  const cardHeight = Math.max(0, height - top - Math.min(64, Math.round(height * 0.1)));
  return { x: Math.round((width - cardWidth - side) / 2), y: top, width: cardWidth, height: cardHeight };
}
