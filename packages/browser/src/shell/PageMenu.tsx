/** A page's context menu: Chrome's rows in the shell's words, and the shell's own among them. The system's on macOS. */
// conventions: >300 lines — one menu, drawn twice; split when next touched
import { type Bounds, Text, View } from "@mirinjs/metal";
import { useRef, useState } from "react";
import type { Answer, ShellRequest } from "../bridge/protocol.ts";
import type { Platform } from "../platform.ts";
import { cleanLink } from "../state/clean-link.ts";
import { type ChromeEntry, menuEntries, type SubEntry } from "../state/menus.ts";
import type { NativeRow } from "../state/native-menu.ts";
import { point, type Size } from "../state/place.ts";
import type { ReadingEntry } from "../state/reading-list.ts";
import type { Action, Space, Tab } from "../state/types.ts";
import { RADIUS, TYPE, useTheme } from "../theme.ts";
import { useCopy } from "./clipboard.ts";
import { Icon, type IconName } from "./icons.tsx";
import { MenuFrame, useMenuFrame } from "./menu-hands.tsx";
import { NativeMenu, useNativeMenus } from "./native-menu.tsx";
import { SpaceMark } from "./parts.tsx";
import { Beside, Line, MENU_WIDTH, menuHeight, Outside, Popup, ROW, Row } from "./popup-parts.tsx";

/** What a context menu adds of the shell's own: the page's tab (its clean link, its zoom), a link's Spaces and split. */
export interface MenuContext {
  platform: Platform;
  /** The tab a request came from, by Chrome's id. */
  tabOf: (engineTab: number) => Tab | undefined;
  canZoom: boolean;
  /** The Spaces a link may open in: the person's others. */
  spaces: readonly Space[];
  /** Whether a pane can still be added beside the page. */
  canSplit: boolean;
  /** Chrome's reading list, for a link's Read later. */
  readingList?: readonly ReadingEntry[];
  /** The search engine the person picked, by name (none yet: the first search asks). */
  engine?: string | null;
  /** The chords the shell takes from a page (`passKeys`): Chrome's keys among them aren't shown. */
  taken?: readonly string[];
  dispatch: (action: Action) => void;
}

interface PageMenuProps {
  request: Extract<ShellRequest, { type: "menu" }>;
  answer: (a: Answer) => void;
  context: MenuContext | undefined;
  bounds: Size;
}

type PageMenuModel = ReturnType<typeof usePageMenu>;

/** The menu's rows and what each does, however it is drawn. */
function usePageMenu({ request, answer, context }: PageMenuProps) {
  const copy = useCopy();
  const tab = context?.tabOf(request.tab);
  const web = tab !== undefined && /^https?:/.test(tab.url);
  const spaces = context?.spaces ?? [];
  const entries = menuEntries(request.items, context?.platform ?? "linux", {
    page: web ? tab.url : null,
    zoom: web && context?.canZoom === true,
    link: request.link,
    spaces: spaces.length > 0,
    split: context?.canSplit === true,
    ...(context?.readingList ? { readingList: context.readingList } : {}),
    ...(context?.engine !== undefined ? { engine: context.engine } : {}),
    ...(context?.taken ? { taken: context.taken } : {}),
  });
  const dismiss = (): void => answer({ id: request.id });
  const choose = (id: string): void => {
    // Chrome's language settings are a WebUI page: Toasti's own Settings › Languages instead, Chrome told nothing.
    if (id === "languageSettings") {
      context?.dispatch({ type: "openPage", page: "settings", section: "languages" });
      dismiss();
      return;
    }
    // Searching the selection is the shell's, with the engine the person picked (Chrome does nothing with it).
    if (id === "searchSelection" && request.selection.trim()) {
      context?.dispatch({ type: "go", text: request.selection, newTab: true, search: true });
    }
    answer({ id: request.id, choice: id });
  };
  const copyClean = (url: string): void => {
    copy(cleanLink(url));
    dismiss();
  };
  const readLater = ({ url, kept }: { url: string; kept: boolean }): void => {
    context?.dispatch(kept ? { type: "removeReadLater", url } : { type: "readLater", url, title: url });
    dismiss();
  };
  const openInSpace = (space: Space): void => {
    context?.dispatch({ type: "openInSpace", url: request.link, space: space.id });
    dismiss();
  };
  return { tab, spaces, entries, dismiss, choose, copyClean, readLater, openInSpace };
}

/** The same rows for macOS. Its zoom is a submenu: a system menu has no steps to press and stay open. */
function pageRows({ tab, spaces, entries, dismiss, choose, copyClean, readLater, openInSpace }: PageMenuModel, { context }: PageMenuProps): NativeRow[] {
  const chromeRow = (entry: SubEntry): NativeRow =>
    entry.kind === "line"
      ? entry
      : {
          kind: "item",
          key: entry.id,
          label: entry.label,
          keys: entry.keys,
          enabled: entry.enabled,
          ...(entry.check ? { checked: entry.checked === true } : {}),
          ...(entry.items ? { items: entry.items.map(chromeRow) } : { run: () => choose(entry.id) }),
        };
  return entries.flatMap((entry): NativeRow[] => {
    switch (entry.kind) {
      case "cleanLink":
        return [{ kind: "item", key: entry.kind, label: "Copy clean link", run: () => copyClean(entry.url) }];
      case "readLater":
        return [{ kind: "item", key: entry.kind, label: entry.kept ? "Remove from Read later" : "Read later", run: () => readLater(entry) }];
      case "openInSpace":
        return [{ kind: "item", key: entry.kind, label: "Open in Space", items: spaces.map((space) => ({ kind: "item", key: space.id, label: space.name, run: () => openInSpace(space) })) }];
      case "zoom": {
        if (!tab || !context) return [];
        const step = (label: string, how: "in" | "out"): NativeRow => ({
          kind: "item",
          key: how,
          label,
          run: () => {
            context.dispatch({ type: "zoom", tab: tab.id, how });
            dismiss();
          },
        });
        return [{ kind: "item", key: entry.kind, label: `Zoom (${tab.zoom ?? 100}%)`, items: [step("Zoom in", "in"), step("Zoom out", "out")] }];
      }
      default:
        return [chromeRow(entry)];
    }
  });
}

/** The menu with no frame, no outside and no keys of the shell's, on macOS: the system's. */
export function PageMenu(props: PageMenuProps): React.ReactElement {
  const open = useNativeMenus();
  const [isDrawn, setDrawn] = useState(false);
  const model = usePageMenu(props);
  if (!open) return <DrawnPageMenu {...props} model={model} />;
  // `Requests` left the keys with the page for the system's menu: a drawn one takes them.
  if (isDrawn) {
    return (
      <View focusTrap style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}>
        <DrawnPageMenu {...props} model={model} />
      </View>
    );
  }
  const { x, y } = props.request;
  return <NativeMenu open={open} rows={pageRows(model, props)} x={x} y={y} onDismiss={model.dismiss} onUnsupported={() => setDrawn(true)} />;
}

function DrawnPageMenu({
  request,
  context,
  bounds,
  model: { tab, spaces, entries, dismiss, choose, copyClean, readLater, openInSpace },
}: PageMenuProps & { model: PageMenuModel }) {
  // The submenu open beside its row ("Open in Space ›", or one of Chrome's); `first`: the keys opened it.
  const [sub, setSub] = useState<{ row: string; first: boolean } | null>(null);
  const openers = useRef(new Map<string, Bounds>());
  const frame = useMenuFrame({ close: dismiss, closeSub: () => setSub(null) });
  const opened = sub ? entries.find((entry): entry is ChromeEntry => entry.kind === "chrome" && entry.id === sub.row && entry.items !== undefined) : undefined;
  const opener = sub ? openers.current.get(sub.row) : undefined;
  return (
    <>
      <Outside onPress={dismiss} />
      <MenuFrame value={frame}>
        <Popup anchor={point(request.x, request.y)} width={MENU_WIDTH} height={menuHeight(entries)} bounds={bounds}>
          {entries.map((entry, i) => {
            switch (entry.kind) {
              case "line":
                // biome-ignore lint/suspicious/noArrayIndexKey: a line has no id
                return <Line key={`line-${i}`} />;
              case "cleanLink":
                return (
                  <Row
                    key="cleanLink"
                    label="Copy clean link"
                    icon="link"
                    onPress={() => copyClean(entry.url)}
                  />
                );
              case "readLater":
                return (
                  <Row
                    key="readLater"
                    label={entry.kept ? "Remove from Read later" : "Read later"}
                    icon="clock"
                    onPress={() => readLater(entry)}
                  />
                );
              case "openInSpace":
                return (
                  <Row
                    key="openInSpace"
                    label="Open in Space"
                    icon="stack"
                    open={(keys) => setSub({ row: "openInSpace", first: keys })}
                    expanded={sub?.row === "openInSpace"}
                    onBox={(box) => {
                      openers.current.set("openInSpace", box);
                    }}
                  />
                );
              case "zoom":
                return tab && context ? <ZoomRow key="zoom" tab={tab} dispatch={context.dispatch} /> : null;
              default:
                return <ChromeRow key={entry.id} entry={entry} choose={choose} sub={sub} setSub={setSub} openers={openers.current} />;
            }
          })}
        </Popup>
        {sub?.row === "openInSpace" && context && opener ? (
          <Beside row={opener} label="Open in Space" rows={spaces.length} first={sub.first} bounds={bounds} back={() => setSub(null)} close={dismiss}>
            {spaces.map((space) => (
              <Row
                key={space.id}
                label={space.name}
                lead={<SpaceMark space={space} size={16} />}
                onPress={() => openInSpace(space)}
              />
            ))}
          </Beside>
        ) : null}
        {opened?.items && opener ? (
          <ChromeSubmenu entry={opened} row={opener} first={sub?.first === true} bounds={bounds} back={() => setSub(null)} close={dismiss} choose={choose} />
        ) : null}
      </MenuFrame>
    </>
  );
}

/**
 * One of Chrome's rows: its words, icon (or its check, for a check box or radio row) and keys; a
 * submenu's row opens its rows beside it (`ChromeSubmenu`).
 */
function ChromeRow({
  entry,
  choose,
  sub,
  setSub,
  openers,
}: {
  entry: ChromeEntry;
  choose: (id: string) => void;
  sub: { row: string; first: boolean } | null;
  setSub: (sub: { row: string; first: boolean } | null) => void;
  /** Where each opener was drawn, for its submenu. */
  openers: Map<string, Bounds>;
}): React.ReactElement {
  if (entry.items) {
    return (
      <Row
        label={entry.label}
        icon={entry.icon}
        enabled={entry.enabled}
        open={(keys) => setSub({ row: entry.id, first: keys })}
        expanded={sub?.row === entry.id}
        onBox={(box) => {
          openers.set(entry.id, box);
        }}
      />
    );
  }
  return (
    <Row
      label={entry.label}
      icon={entry.icon}
      keys={entry.keys}
      enabled={entry.enabled}
      {...(entry.check ? { on: entry.checked === true } : {})}
      onPress={() => choose(entry.id)}
    />
  );
}

/** A submenu of Chrome's beside its row: its rows, and their own submenus beside them (four levels at most, as Chrome sends). */
function ChromeSubmenu({
  entry,
  row,
  first,
  bounds,
  back,
  close,
  choose,
}: {
  entry: ChromeEntry;
  row: Bounds;
  first: boolean;
  bounds: Size;
  back: () => void;
  close: () => void;
  choose: (id: string) => void;
}): React.ReactElement {
  const [sub, setSub] = useState<{ row: string; first: boolean } | null>(null);
  const openers = useRef(new Map<string, Bounds>());
  const items = entry.items ?? [];
  const opened = sub ? items.find((item): item is ChromeEntry => item.kind === "chrome" && item.id === sub.row && item.items !== undefined) : undefined;
  const opener = sub ? openers.current.get(sub.row) : undefined;
  return (
    <Beside
      row={row}
      label={entry.label}
      rows={items}
      first={first}
      bounds={bounds}
      back={back}
      close={close}
      closeSub={() => setSub(null)}
      after={opened && opener ? <ChromeSubmenu entry={opened} row={opener} first={sub?.first === true} bounds={bounds} back={() => setSub(null)} close={close} choose={choose} /> : null}
    >
      {items.map((item: SubEntry, i) =>
        item.kind === "line" ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: a line has no id
          <Line key={`line-${i}`} />
        ) : (
          <ChromeRow key={item.id} entry={item} choose={choose} sub={sub} setSub={setSub} openers={openers.current} />
        ),
      )}
    </Beside>
  );
}

/** The page's zoom, in steps, with the menu kept open: Chrome answers the new zoom (`Tab.zoom`). */
function ZoomRow({ tab, dispatch }: { tab: Tab; dispatch: (action: Action) => void }): React.ReactElement {
  const theme = useTheme();
  const percent = tab.zoom ?? 100;
  const step = (how: "in" | "out", label: string, icon: IconName): React.ReactElement => (
    <View
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => dispatch({ type: "zoom", tab: tab.id, how })}
      style={{ width: 26, height: 26, flexShrink: 0, borderRadius: RADIUS.pill, alignItems: "center", justifyContent: "center", hoverBackgroundColor: theme.fieldHover }}
    >
      <Icon name={icon} size={13} color={theme.ink} />
    </View>
  );
  return (
    <View style={{ height: ROW + 4, flexDirection: "row", alignItems: "center", gap: 10, paddingLeft: 10, paddingRight: 4 }}>
      <Icon name="search" size={16} color={theme.mute} />
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: TYPE.row, color: theme.ink }}>Zoom</Text>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", height: 26, borderRadius: RADIUS.pill, backgroundColor: theme.panelHover }}>
        {step("out", "Zoom out", "minus")}
        <View accessibilityLabel={`Zoom ${percent}%`} style={{ width: 44, alignItems: "center" }}>
          <Text style={{ fontSize: TYPE.caption, fontWeight: "semibold", color: percent === 100 ? theme.ink : theme.accentInk }}>{`${percent}%`}</Text>
        </View>
        {step("in", "Zoom in", "plus")}
      </View>
    </View>
  );
}

