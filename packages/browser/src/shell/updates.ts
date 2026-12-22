/** The updater as the shell reads it (`updates/updater.ts`); null in a copy that has none. */
import { createContext, useContext, useSyncExternalStore } from "react";
import type { Updater, UpdateStatus } from "../updates/updater.ts";

export const UpdaterContext = createContext<Updater | null>(null);

const never = (): (() => void) => () => {};
const none = (): null => null;

export interface UpdateModel {
  status: UpdateStatus;
  check: () => void;
  retry: () => void;
  install: () => void;
}

export function useUpdates(): UpdateModel | null {
  const updater = useContext(UpdaterContext);
  const status = useSyncExternalStore<UpdateStatus | null>(updater?.subscribe ?? never, updater?.status ?? none);
  if (!updater || !status) return null;
  return { status, check: () => void updater.check(), retry: () => void updater.retry(), install: () => void updater.install() };
}
