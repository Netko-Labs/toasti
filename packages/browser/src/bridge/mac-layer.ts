/** What Chromium says of the Core Animation trees it draws: the page's, and an open extension popup's. */
interface Tree {
  tab: number;
  context: number;
  width: number;
  height: number;
  scale: number;
}

export interface Layer extends Tree {
  type: "layer";
}

export interface PopupLayer extends Tree {
  type: "popup";
  extension: string;
}

export type LayerMessage = Layer | PopupLayer | { type: "clear" | "popupClosed"; tab: number };

export function parseLayer(line: string): LayerMessage | null {
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    return null;
  }
  if (!message || !Number.isSafeInteger(message.tab) || message.tab < 0) return null;
  const { type, tab, context, width, height, scale, extension } = message;
  if (type === "clear" || type === "popupClosed") return { type, tab };
  if (!tab || !Number.isInteger(context) || context < 1 || context > 0xffffffff ||
      !Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 ||
      width > 16384 || height > 16384 || width * height > 64 * 1024 * 1024 ||
      !Number.isFinite(scale) || scale < 0.5 || scale > 8) return null;
  if (type === "layer") return { type, tab, context, width, height, scale };
  return type === "popup" && typeof extension === "string" ? { type, tab, extension, context, width, height, scale } : null;
}
