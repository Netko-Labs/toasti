/**
 * Copying text to the system clipboard, through the Metal host's desktop
 * services (`transport.desktop`, mirin's `DesktopServices.writeText`):
 * `main.tsx` provides it; the stub and tests copy nowhere.
 */
import { createContext, useContext } from "react";

export type CopyText = (text: string) => void;

export const ClipboardContext = createContext<CopyText>(() => {});

export function useCopy(): CopyText {
  return useContext(ClipboardContext);
}
