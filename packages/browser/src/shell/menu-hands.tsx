/**
 * The hands on a menu: one controller for every menu and list the shell draws (a page's menu, a
 * `<select>`'s list, the shell's own menus, a submenu), kept apart from how they look.
 *
 * - The keyboard (`state/menu-keys.ts`): the window's keys go to the menu in front first
 *   (`MenuKeys`, the Shell's `windowKey`), a submenu before the menu it came from.
 * - One highlight, the pointer's and the keyboard's: a row the pointer is on is the highlighted one,
 *   and the arrows go on from it.
 * - A row that opens a submenu opens it after the pointer rests on it a moment, or on →, Enter or
 *   Space; the pointer may cross the other rows on its way there (the submenu stays a moment, and
 *   stays for good once the pointer is in it).
 *
 * Rows register with the frame they are in (`useMenuRow`), in the order they are drawn.
 */
import type { Bounds, WindowKeyInfo } from "@mirinjs/metal";
import { createContext, useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import { type KeyRow, menuKey, NOTHING_TYPED, type Typed } from "../state/menu-keys.ts";

/** How long the pointer rests on a row before its submenu opens. */
export const OPEN_MS = 180;
/** How long a submenu stays while the pointer crosses the other rows toward it. */
export const LEAVE_MS = 320;

/** The keys' way to the menus in front: the last one to be shown hears them first. */
export interface MenuKeys {
  /** A menu hears the window's keys while it is shown; the function it returns stops that. */
  listen(handler: (key: WindowKeyInfo) => boolean): () => void;
  /** A key for the menu in front: true when it took it. */
  key(key: WindowKeyInfo): boolean;
}

export function newMenuKeys(): MenuKeys {
  const handlers: ((key: WindowKeyInfo) => boolean)[] = [];
  return {
    listen(handler) {
      handlers.push(handler);
      return () => {
        const at = handlers.lastIndexOf(handler);
        if (at >= 0) handlers.splice(at, 1);
      };
    },
    key: (key) => handlers.at(-1)?.(key) ?? false,
  };
}

export const MenuKeysContext = createContext<MenuKeys | null>(null);

/** A row as its frame knows it. */
interface FrameRow extends KeyRow {
  /** Where it was drawn (window pixels), for the order; rows not drawn yet keep the order they came in. */
  top: number | null;
  order: number;
  choose?: () => void;
  /** Open its submenu; `keys`: the keys opened it, so its first row is highlighted. */
  open?: (keys: boolean) => void;
  /** Its submenu is open. */
  expanded?: boolean;
}

export interface Frame {
  active: string | null;
  setActive(to: string | null | ((was: string | null) => string | null)): void;
  register(id: string, row: FrameRow): void;
  unregister(id: string): void;
  /** The row whose submenu is open. */
  opened(): string | null;
  /** The pointer moved onto another row while a submenu is open: it closes in a moment. */
  leaving(id: string): void;
  /** The pointer came back to the opener, or into the submenu: it stays. */
  stay(): void;
}

const FrameContext = createContext<Frame | null>(null);
export const MenuFrame = FrameContext.Provider;
/** The frame a row (or a submenu) is drawn in. */
export const useFrame = (): Frame | null => useContext(FrameContext);

export interface FrameOptions {
  /** Escape closes the menu (and its submenus); without it, Escape is the window's (a shell menu's overlay). */
  close?: () => void;
  /** It is a submenu: ← and Escape close it, back to its parent. */
  back?: () => void;
  /** It opens with its first row highlighted (a submenu the keys opened). */
  first?: boolean;
  /** Close the submenu that is open (a row's `expanded`). */
  closeSub?: () => void;
}

/** A menu's frame: its rows, its highlight, and its keys while it is shown. */
export function useMenuFrame(options: FrameOptions): Frame {
  const keys = useContext(MenuKeysContext);
  const [active, setActive] = useState<string | null>(null);
  const rows = useRef(new Map<string, FrameRow>());
  const typed = useRef<Typed>(NOTHING_TYPED);
  const order = useRef(0);
  const leave = useRef<ReturnType<typeof setTimeout> | null>(null);
  const live = useRef(options);
  live.current = options;
  const activeNow = useRef(active);
  activeNow.current = active;
  const stay = (): void => {
    if (leave.current) clearTimeout(leave.current);
    leave.current = null;
  };
  const ordered = (): [string, FrameRow][] =>
    // By where they were drawn; until both are, by the order they came in (the order they are drawn in).
    [...rows.current.entries()].sort(([, a], [, b]) => (a.top !== null && b.top !== null && a.top !== b.top ? a.top - b.top : a.order - b.order));
  const opened = (): string | null => [...rows.current.entries()].find(([, row]) => row.expanded)?.[0] ?? null;
  useEffect(() => {
    // Its rows registered as they were drawn, before this.
    if (options.first) setActive((was) => was ?? ordered().find(([, row]) => row.enabled)?.[0] ?? null);
    return stay;
  }, []);
  useEffect(() => {
    if (!keys) return;
    return keys.listen((key) => {
      const list = ordered();
      const at = list.findIndex(([id]) => id === activeNow.current);
      const step = menuKey(
        list.map(([, row]) => row),
        at < 0 ? null : at,
        key,
        typed.current,
        Date.now(),
        live.current.back !== undefined,
      );
      if (!step || (step.then === "close" && !live.current.close)) return false;
      typed.current = step.typed;
      const id = step.active === null ? null : (list[step.active]?.[0] ?? null);
      const row = id === null ? undefined : rows.current.get(id);
      if (id !== activeNow.current) {
        activeNow.current = id;
        setActive(id);
        // The keys moved off the opener: its submenu goes.
        const open = opened();
        if (open !== null && open !== id) live.current.closeSub?.();
      }
      if (step.then === "choose") row?.choose?.();
      if (step.then === "open") row?.open?.(true);
      if (step.then === "back") live.current.back?.();
      if (step.then === "close") live.current.close?.();
      return true;
    });
  }, [keys]);
  return useMemo<Frame>(
    () => ({
      active,
      setActive,
      register: (id, row) => {
        const was = rows.current.get(id);
        rows.current.set(id, { ...row, order: was?.order ?? order.current++, top: row.top ?? was?.top ?? null });
      },
      unregister: (id) => {
        rows.current.delete(id);
      },
      opened,
      leaving: (id) => {
        const open = opened();
        if (open === null || open === id || leave.current) return;
        leave.current = setTimeout(() => {
          leave.current = null;
          live.current.closeSub?.();
        }, LEAVE_MS);
      },
      stay,
    }),
    [active],
  );
}

/** What a row needs to be one of its menu's (`useMenuRow`). */
export interface RowHands {
  /** It is the highlighted row. */
  active: boolean;
  onHoverChange: (hovered: boolean) => void;
  onLayout: (bounds: Bounds) => void;
}

/**
 * A row of the menu it is drawn in: registered for the keys, highlighted with the pointer. A row
 * with `open` opens a submenu, after the pointer rests on it a moment. Outside a frame, a row is
 * only itself.
 */
export function useMenuRow(row: {
  label: string;
  enabled: boolean;
  choose?: () => void;
  open?: (keys: boolean) => void;
  /** Its submenu is open. */
  expanded?: boolean;
  /** It is highlighted as the menu opens (a list's chosen option). */
  chosen?: boolean;
}): RowHands {
  const frame = useFrame();
  const id = useId();
  const top = useRef<number | null>(null);
  const wait = useRef<ReturnType<typeof setTimeout> | null>(null);
  const live = useRef(row);
  live.current = row;
  const enabled = row.enabled && (row.choose !== undefined || row.open !== undefined);
  const opens = row.open !== undefined;
  const register = (): void =>
    frame?.register(id, {
      label: row.label,
      enabled,
      opens,
      expanded: row.expanded === true,
      top: top.current,
      order: 0,
      choose: () => live.current.choose?.(),
      open: (keys) => live.current.open?.(keys),
    });
  // Registered on every draw, so the frame has its words and what it does now.
  register();
  useEffect(() => {
    if (row.chosen) frame?.setActive((was) => was ?? id);
    return () => {
      if (wait.current) clearTimeout(wait.current);
      frame?.unregister(id);
    };
  }, [frame === null, id]);
  return {
    active: frame?.active === id,
    onHoverChange: (hovered) => {
      if (!frame) return;
      if (wait.current) clearTimeout(wait.current);
      wait.current = null;
      if (hovered) {
        if (!enabled) return;
        frame.setActive(id);
        if (frame.opened() === id) frame.stay();
        else frame.leaving(id);
        if (opens && frame.opened() !== id) wait.current = setTimeout(() => live.current.open?.(false), OPEN_MS);
      } else if (frame.opened() !== id) {
        frame.setActive((was) => (was === id ? null : was));
      }
    },
    onLayout: (bounds) => {
      top.current = bounds.y;
      register();
    },
  };
}
