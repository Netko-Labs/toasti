/**
 * Chrome's passkey and security key dialog, one step at a time (docs/bridge.md, "Passkeys"): what
 * a step says and offers, and the drawing of the code a phone scans. Pure.
 */

/** A way to go on (a phone, a security key), or an account with a passkey. */
export interface PasskeyChoice {
  /** Chrome's own, for the answer. */
  index: number;
  name: string;
  detail: string;
}

/** One of the two ways the code's step offers: its name, and what to do. */
export interface PasskeyWay {
  title: string;
  text: string;
}

/** A QR code's squares, row after row: "1" is dark. */
export interface PasskeyCode {
  size: number;
  cells: string;
}

/** A step of the dialog. The next one comes with the same `id`, in its place. */
export interface PasskeyRequest {
  type: "passkey";
  id: number;
  tab: number;
  /** The answer names its step: one to a step that has passed does nothing. */
  step: number;
  title: string;
  text: string;
  notes: string[];
  error: string;
  hint: string;
  /** Chrome waits for something else: the phone, a touch of the key. */
  isBusy: boolean;
  accept?: { label: string; isEnabled: boolean };
  cancel?: string;
  /** Back to every way there is. */
  other?: string;
  choices: PasskeyChoice[];
  /** The one account, or way, the step is about. */
  account?: { name: string; detail: string };
  /** A security key's PIN, at least `min` characters; `isNew`: one to set, typed twice. */
  pin?: { min: number; isNew: boolean };
  phone?: PasskeyWay;
  code?: PasskeyCode;
  key?: PasskeyWay;
}

/** A code's most squares a side (version 40). */
const MAX_SIZE = 177;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const str = (value: unknown): string => (typeof value === "string" ? value : "");
/** Chrome's sentence, with the browser's name in it. */
const words = (value: unknown): string => str(value).replaceAll("Chromium", "Toasti");

function parseWay(value: unknown): PasskeyWay | undefined {
  return isRecord(value) ? { title: words(value.title), text: words(value.text) } : undefined;
}

function parseCode(value: unknown): PasskeyCode | undefined {
  if (!isRecord(value) || typeof value.size !== "number") return undefined;
  const { size } = value;
  const cells = str(value.cells);
  const isWhole = Number.isInteger(size) && size > 0 && size <= MAX_SIZE && cells.length === size * size && /^[01]*$/.test(cells);
  return isWhole ? { size, cells } : undefined;
}

/** Chrome's `passkey` request, or null when it isn't one. */
export function parsePasskey(value: Record<string, unknown>, id: number, tab: number): PasskeyRequest | null {
  if (typeof value.step !== "number" || typeof value.title !== "string") return null;
  const choices = (Array.isArray(value.choices) ? value.choices : []).filter(isRecord).flatMap((choice): PasskeyChoice[] =>
    typeof choice.index === "number" && str(choice.name) ? [{ index: choice.index, name: str(choice.name), detail: words(choice.detail) }] : [],
  );
  const phone = parseWay(value.phone);
  const key = parseWay(value.key);
  const code = parseCode(value.code);
  return {
    type: "passkey",
    id,
    tab,
    step: value.step,
    title: words(value.title),
    text: words(value.text),
    notes: (Array.isArray(value.notes) ? value.notes : []).map(words).filter((note) => note !== ""),
    error: words(value.error),
    hint: words(value.hint),
    isBusy: value.busy === true,
    ...(isRecord(value.accept) ? { accept: { label: words(value.accept.label), isEnabled: value.accept.enabled === true } } : {}),
    ...(str(value.cancel) ? { cancel: words(value.cancel) } : {}),
    ...(str(value.other) ? { other: words(value.other) } : {}),
    choices,
    ...(isRecord(value.account) && str(value.account.name) ? { account: { name: str(value.account.name), detail: words(value.account.detail) } } : {}),
    ...(isRecord(value.pin)
      ? { pin: { min: typeof value.pin.min === "number" ? Math.max(1, value.pin.min) : 4, isNew: value.pin.isNew === true } }
      : {}),
    ...(phone ? { phone } : {}),
    ...(code ? { code } : {}),
    ...(key ? { key } : {}),
  };
}

/** The code as one drawing: each row's runs of dark squares, and nothing for the light ones. */
export function codeMarkup({ size, cells }: PasskeyCode): string {
  let path = "";
  for (let y = 0; y < size; y++) {
    for (const run of cells.slice(y * size, (y + 1) * size).matchAll(/1+/g)) {
      path += `M${run.index} ${y}h${run[0].length}v1h-${run[0].length}z`;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><path d="${path}"/></svg>`;
}

/** Whether a typed PIN can go to the key; Chrome counts its characters, not its bytes. */
export function isPinReady(pin: { min: number; isNew: boolean }, typed: string, again: string): boolean {
  return [...typed].length >= pin.min && (!pin.isNew || typed === again);
}
