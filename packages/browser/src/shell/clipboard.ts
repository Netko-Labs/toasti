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

/** Opens a folder or file in the desktop's own app (the host's `openPath`); null where the host can't. */
export type OpenPath = (path: string) => void;

export const OpenPathContext = createContext<OpenPath | null>(null);

export function useOpenPath(): OpenPath | null {
  return useContext(OpenPathContext);
}
