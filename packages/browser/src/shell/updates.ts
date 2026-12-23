/** The updater as the shell reads it; null in a copy that never updates itself. */
import type { Updater, UpdateStatus } from "@mirinjs/metal";
import { createContext, useContext, useSyncExternalStore } from "react";

export const UpdaterContext = createContext<Updater | null>(null);

export type LiveStatus = Exclude<UpdateStatus, { kind: "unsupported" }>;

export interface UpdateModel {
  status: LiveStatus;
  check: () => void;
  retry: () => void;
  restart: () => void;
}

const never = (): (() => void) => () => {};
const none = (): null => null;

export function useUpdates(): UpdateModel | null {
  const updater = useContext(UpdaterContext);
  const status = useSyncExternalStore<UpdateStatus | null>(updater?.subscribe ?? never, updater?.status ?? none);
  if (!updater || !status || status.kind === "unsupported") return null;
  return { status, check: () => void updater.check(), retry: () => void updater.retry(), restart: () => void updater.restart() };
}
