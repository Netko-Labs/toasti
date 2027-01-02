/**
 * The shell's menus as macOS's own (`desktop.popupMenu`). `main.tsx` provides the host's; where
 * there is none (Linux, Windows, tests) the menus are drawn.
 */
import { DesktopError, type DesktopServices } from "@mirinjs/metal";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { NativeChoices, type NativeRow } from "../state/native-menu.ts";

export type OpenNativeMenu = DesktopServices["popupMenu"];

export const NativeMenuContext = createContext<OpenNativeMenu | null>(null);

export function useNativeMenus(): OpenNativeMenu | null {
  return useContext(NativeMenuContext);
}

/** Shows `rows` at a point of the window from its first paint until it is gone from the tree. */
export function NativeMenu({
  open,
  rows,
  x,
  y,
  onDismiss,
  onChosen,
  onUnsupported,
}: {
  open: OpenNativeMenu;
  rows: readonly NativeRow[];
  x: number;
  y: number;
  /** It closed with nothing chosen. */
  onDismiss: () => void;
  /** A row was chosen and has run, and this is still in the tree. */
  onChosen?: () => void;
  /** The host can't show it: it has to be drawn. */
  onUnsupported: () => void;
}): null {
  const [choices] = useState(() => new NativeChoices());
  const [isChosen, setChosen] = useState(false);
  const menu = useRef<ReturnType<OpenNativeMenu> | null>(null);
  const shown = useRef("");
  const calls = useRef({ onDismiss, onChosen, onUnsupported });
  calls.current = { onDismiss, onChosen, onUnsupported };
  const items = choices.items(rows);
  const written = JSON.stringify(items);

  useEffect(() => {
    if (!items) return calls.current.onUnsupported();
    if (menu.current) {
      if (shown.current !== written) menu.current.update(items).catch(report);
      shown.current = written;
      return;
    }
    const opened = open(items, { x, y });
    menu.current = opened;
    shown.current = written;
    opened.chosen.then(
      (id) => {
        if (menu.current !== opened) return;
        if (id === null) return calls.current.onDismiss();
        choices.run(id);
        setChosen(true);
      },
      (error: unknown) => {
        if (menu.current !== opened) return;
        report(error);
        // Left open for so long that the host stopped answering for it, it isn't drawn after all.
        if (error instanceof DesktopError && error.code === "timeout") calls.current.onDismiss();
        else calls.current.onUnsupported();
      },
    );
  });
  useEffect(
    () => () => {
      menu.current?.close().catch(report);
      menu.current = null;
    },
    [],
  );
  useEffect(() => {
    if (isChosen) calls.current.onChosen?.();
  }, [isChosen]);
  return null;
}

function report(error: unknown): void {
  console.error(`toasti: the native menu failed: ${error}`);
}
