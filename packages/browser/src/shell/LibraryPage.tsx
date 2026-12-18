/**
 * The Library (`toasti:library`; the canvas's Library board): Chrome's bookmarks
 * (`state/bookmarks.ts`), with the folders down the left with their counts (All bookmarks,
 * then Chrome's folders and yours), and the folder's bookmarks as a grid of cards or a list,
 * searched across every folder. New folder names one in the folder shown; a bookmark's or
 * folder's ⋯ (or a right click) opens its menu (open, copy, rename, move, remove:
 * `LibraryMenus.tsx`), and a bookmark or folder dragged onto a folder on the left moves there,
 * or, in a folder, between two of its own reorders it (a line marks where it goes). Grid or list
 * is kept in the settings file (`libraryView`). A press opens the bookmark in a new tab, or the folder. Chrome owns the bookmarks: every change
 * is asked of it, and the page shows what it sends back.
 *
 * Read later, last in the folders (with how many are unread), is Chrome's reading list
 * (`state/reading-list.ts`): the unread, then the read, each newest first, as cards or rows; a
 * press opens the page in a new tab and marks it read, and its ⋯ (or a right click) marks it read
 * or unread, copies its link or removes it (`LibraryMenus.tsx`).
 */
import { ScrollView, Text, TextInput, View } from "@mirinjs/metal";
import { useEffect, useRef, useState } from "react";
import type { Bookmark } from "../state/bookmarks.ts";
import { findBookmark } from "../state/bookmarks.ts";
import { canMoveInto } from "../state/library.ts";
import {
  ALL_BOOKMARKS,
  bookmarkCount,
  type FolderEntry,
  folderList,
  READ_LATER,
  reorderIndex,
  type ShownBookmark,
  shownBookmarks,
  siteOf,
  totalBookmarks,
} from "../state/library-page.ts";
import { type ReadingEntry, readingSections, unreadCount } from "../state/reading-list.ts";
import type { Action, BrowserState, LibraryView } from "../state/types.ts";
import { RADIUS, SHADOW, SPACE, TYPE, useTheme } from "../theme.ts";
import type { Box } from "./drag.ts";
import { pastSlop } from "./drag.ts";
import { useFieldKeys } from "./field-keys.ts";
import { faviconsBySite } from "./HistoryPage.tsx";
import { Icon, type IconName } from "./icons.tsx";
import { hostOf } from "./Library.tsx";
import { EmptyNote, PageButton, PageCard, PageHead, PageSearch, SectionLabel } from "./page-parts.tsx";
import { Favicon } from "./parts.tsx";

type Dispatch = (action: Action) => void;
type View_ = LibraryView;

/** The folders' column (the board's 196). */
const FOLDERS_WIDTH = 196;
const GRID_COLUMNS = 3;

/**
 * A bookmark or folder being dragged: the folder on the left it is over, if it may go there; or,
 * in a folder, the one of its own it would go before or after (`index`: Chrome's, for the move).
 */
interface DragNow {
  id: string;
  over: string | null;
  near?: { target: string; after: boolean; index: number };
}

/** Where a line marks a drop between two: on this card's or row's leading or trailing side. */
type Mark = "before" | "after" | null;

export function LibraryPage({ state, dispatch }: { state: BrowserState; dispatch: Dispatch }): React.ReactElement {
  const theme = useTheme();
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState(state.libraryAt?.section === READ_LATER ? READ_LATER : ALL_BOOKMARKS);
  // The Library button's "Read later" shows it, again each time it is asked.
  const asked = state.libraryAt;
  useEffect(() => {
    if (asked?.section !== READ_LATER) return;
    setQuery("");
    setPicked(READ_LATER);
  }, [asked?.n]);
  const view = state.prefs.libraryView;
  const setView = (picked: View_): void => dispatch({ type: "setPrefs", prefs: { libraryView: picked } });
  const [naming, setNaming] = useState(false);
  const [drag, setDrag] = useState<DragNow | null>(null);
  const boxes = useRef(new Map<string, Box>());
  // The cards or rows of the folder shown, for a drop between two of them.
  const itemBoxes = useRef(new Map<string, Box>());
  // The drag as it is now: the press's handler keeps the render it began in, so the drop reads this.
  const dragNow = useRef<DragNow | null>(null);
  const tree = state.bookmarks;
  if (!tree) {
    return (
      <Frame>
        <PageHead title="Library" />
        <EmptyNote title="No bookmarks here yet" note="They show once Chrome has sent them." />
      </Frame>
    );
  }
  const reading = picked === READ_LATER && state.readingList !== undefined;
  // A folder that went (removed, here or elsewhere) leaves All bookmarks shown.
  const folder = picked !== ALL_BOOKMARKS && findBookmark(tree, picked)?.children ? picked : ALL_BOOKMARKS;
  const folders = folderList(tree);
  const shown = shownBookmarks(tree, folder, query);
  const icons = faviconsBySite(state);
  const searching = query.trim() !== "";
  const reorderable = !searching && !reading && folder !== ALL_BOOKMARKS;
  const mark = (id: string): Mark => (drag?.near?.target === id ? (drag.near.after ? "after" : "before") : null);
  const place = (id: string) => (box: Box) => itemBoxes.current.set(id, box);
  const into = folder === ALL_BOOKMARKS ? tree.other : (findBookmark(tree, folder) ?? tree.other);
  const menu = (id: string, x: number, y: number): void => dispatch({ type: "openBookmarkMenu", id, x, y });
  const open = (item: Bookmark): void => {
    if (item.url !== undefined) dispatch({ type: "go", text: item.url, newTab: true });
    else {
      setQuery("");
      setPicked(item.id);
    }
  };
  // A drag onto a folder on the left: where the pointer is, among the folders last painted.
  const dragging = {
    id: drag?.id ?? null,
    move: (id: string, x: number, y: number): void => {
      let over: string | null = null;
      for (const [target, box] of boxes.current) {
        if (x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height) over = target;
      }
      const allowed = over !== null && canMoveInto(tree, id, over) ? over : null;
      // In a folder (not a search, not All bookmarks), between two of its own.
      let near: DragNow["near"];
      if (allowed === null && reorderable) {
        for (const [target, box] of itemBoxes.current) {
          if (x < box.x || x > box.x + box.width || y < box.y || y > box.y + box.height) continue;
          const after = view === "grid" ? x > box.x + box.width / 2 : y > box.y + box.height / 2;
          const index = reorderIndex(tree, folder, id, target, after);
          if (index !== null) near = { target, after, index };
        }
      }
      const was = dragNow.current;
      if (was?.id === id && was.over === allowed && was.near?.target === near?.target && was.near?.after === near?.after) return;
      dragNow.current = { id, over: allowed, ...(near ? { near } : {}) };
      setDrag(dragNow.current);
    },
    drop: (): void => {
      const dropped = dragNow.current;
      if (dropped?.over) dispatch({ type: "moveBookmark", id: dropped.id, parent: dropped.over });
      else if (dropped?.near) dispatch({ type: "moveBookmark", id: dropped.id, parent: folder, index: dropped.near.index });
      dragNow.current = null;
      setDrag(null);
    },
  };
  return (
    <Frame>
      <PageHead title="Library">
        <PageSearch value={query} hint={reading ? "Search Read later" : "Search bookmarks"} width={240} onChange={setQuery} />
        <PageButton label="New folder" icon="plus" onPress={() => setNaming(true)} />
        <ViewSwitch view={view} onPick={setView} />
      </PageHead>
      <View style={{ flex: 1, flexDirection: "row", gap: 28, marginTop: SPACE.xl, minHeight: 0 }}>
        <ScrollView style={{ width: FOLDERS_WIDTH, flexShrink: 0 }}>
          <View style={{ gap: 2, paddingBottom: SPACE.page }}>
            {naming ? <NewFolder into={into} dispatch={dispatch} onDone={() => setNaming(false)} /> : null}
            <FolderRow
              entry={{ id: ALL_BOOKMARKS, title: "All bookmarks", depth: 0, count: totalBookmarks(tree) }}
              icon="bookmark"
              on={folder === ALL_BOOKMARKS && !searching && !reading}
              onPress={() => {
                setQuery("");
                setPicked(ALL_BOOKMARKS);
              }}
            />
            {folders.map((entry) => (
              <FolderRow
                key={entry.id}
                entry={entry}
                icon="folder"
                on={folder === entry.id && !searching && !reading}
                target={drag?.over === entry.id}
                onLayout={(box) => boxes.current.set(entry.id, box)}
                onPress={() => {
                  setQuery("");
                  setPicked(entry.id);
                }}
                onMenu={entry.depth > 0 ? (x, y) => menu(entry.id, x, y) : undefined}
              />
            ))}
            {state.readingList ? (
              <FolderRow
                entry={{ id: READ_LATER, title: "Read later", depth: 0, count: unreadCount(state.readingList) }}
                icon="clock"
                countLabel="unread"
                on={reading}
                onPress={() => {
                  setQuery("");
                  setPicked(READ_LATER);
                }}
              />
            ) : null}
          </View>
        </ScrollView>
        <ScrollView style={{ flex: 1, minWidth: 0 }}>
          <View style={{ paddingBottom: SPACE.page }}>
            {reading ? (
              <ReadingList list={state.readingList ?? []} query={query} view={view} icons={icons} dispatch={dispatch} />
            ) : shown.folders.length + shown.bookmarks.length === 0 ? (
              searching ? (
                <EmptyNote title={`No bookmark matches “${query.trim()}”`} note="Try a word from its title or its address." />
              ) : folder === ALL_BOOKMARKS ? (
                <EmptyNote title="No bookmarks yet" note="Bookmark a page with ❖D, or bring yours from another browser." />
              ) : (
                <EmptyNote title="This folder is empty" note="Drag a bookmark onto it, or move one here from its menu." />
              )
            ) : view === "grid" ? (
              <Grid
                items={[...shown.folders.map((node) => ({ bookmark: node, folders: [] })), ...shown.bookmarks]}
                icons={icons}
                showFolders={searching || folder === ALL_BOOKMARKS}
                drag={dragging}
                mark={mark}
                place={place}
                onOpen={open}
                onMenu={menu}
              />
            ) : (
              <PageCard>
                {[...shown.folders.map((node) => ({ bookmark: node, folders: [] })), ...shown.bookmarks].map((item, index) => (
                  <ListRow
                    key={item.bookmark.id}
                    item={item}
                    first={index === 0}
                    favicon={item.bookmark.url ? icons.get(hostOf(item.bookmark.url)) : undefined}
                    showFolders={searching || folder === ALL_BOOKMARKS}
                    drag={dragging}
                    mark={mark(item.bookmark.id)}
                    onLayout={place(item.bookmark.id)}
                    onOpen={() => open(item.bookmark)}
                    onMenu={(x, y) => menu(item.bookmark.id, x, y)}
                  />
                ))}
              </PageCard>
            )}
          </View>
        </ScrollView>
      </View>
    </Frame>
  );
}

/** The page's ground: the head stays, the folders and the bookmarks scroll on their own. */
function Frame({ children }: { children: React.ReactNode }): React.ReactElement {
  const theme = useTheme();
  return (
    <View style={{ flex: 1, borderRadius: RADIUS.card, overflow: "hidden", backgroundColor: theme.page }}>
      <View style={{ flex: 1, alignItems: "center" }}>
        <View style={{ flex: 1, width: "100%", maxWidth: 1100 + 2 * SPACE.page, paddingTop: 36, paddingHorizontal: SPACE.page }}>{children}</View>
      </View>
    </View>
  );
}

/** Grid or list: two icon buttons in a pill, the one shown raised. */
function ViewSwitch({ view, onPick }: { view: View_; onPick: (view: View_) => void }): React.ReactElement {
  const theme = useTheme();
  const option = (id: View_, icon: IconName, label: string): React.ReactElement => {
    const on = view === id;
    return (
      <View
        accessibilityRole="radio"
        accessibilityLabel={label}
        accessibilityState={{ checked: on }}
        onPress={() => onPick(id)}
        style={{
          width: 30,
          height: 30,
          flexShrink: 0,
          borderRadius: 15,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: on ? (theme.dark ? theme.pageHover : "#FFFFFF") : undefined,
          shadow: on ? SHADOW.lift : undefined,
        }}
      >
        <Icon name={icon} size={16} color={on ? theme.ink : theme.mute} weight={on ? "fill" : "regular"} />
      </View>
    );
  };
  return (
    <View style={{ flexDirection: "row", gap: 2, padding: 3, borderRadius: 18, flexShrink: 0, backgroundColor: theme.pageField }}>
      {option("grid", "squares-four", "Grid")}
      {option("list", "list-bullets", "List")}
    </View>
  );
}

function FolderRow({
  entry,
  icon,
  countLabel,
  on,
  target = false,
  onPress,
  onLayout,
  onMenu,
}: {
  entry: FolderEntry;
  icon: IconName;
  /** What the count counts, for the screen reader ("unread"). */
  countLabel?: string;
  on: boolean;
  /** A bookmark is dragged over it, and may go there. */
  target?: boolean;
  onPress: () => void;
  onLayout?: (box: Box) => void;
  onMenu?: (x: number, y: number) => void;
}): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="tab"
      accessibilityLabel={`${entry.title}, ${entry.count}${countLabel ? ` ${countLabel}` : ""}`}
      accessibilityState={{ selected: on }}
      onPress={onPress}
      onLayout={onLayout}
      onContextMenu={onMenu ? (event) => onMenu(event.x, event.y) : undefined}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        height: 34,
        paddingLeft: SPACE.md + entry.depth * 14,
        paddingRight: SPACE.md,
        borderRadius: 17,
        borderWidth: target ? 2 : 0,
        borderColor: theme.accentInk,
        backgroundColor: on || target ? theme.accentWash : undefined,
        hoverBackgroundColor: on || target ? undefined : theme.pageHover,
      }}
    >
      <Icon name={icon} size={17} color={on ? theme.accentInk : theme.mute} weight={on ? "fill" : "regular"} />
      <View style={{ flex: 1 }}>
        <Text numberOfLines={1} style={{ fontSize: TYPE.row, fontWeight: on ? "semibold" : "medium", color: on ? theme.ink : theme.mute }}>
          {entry.title}
        </Text>
      </View>
      <Text style={{ fontSize: TYPE.caption, fontWeight: "medium", color: theme.mute }}>{String(entry.count)}</Text>
    </View>
  );
}

/** New folder's name, typed where the folders are: Enter makes it in the folder shown. */
function NewFolder({ into, dispatch, onDone }: { into: Bookmark; dispatch: Dispatch; onDone: () => void }): React.ReactElement {
  const theme = useTheme();
  const fieldKeys = useFieldKeys();
  const [text, setText] = useState("");
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10, height: 34, paddingLeft: SPACE.md, paddingRight: 4, borderRadius: 17, backgroundColor: theme.pageField }}>
      <Icon name="folder-plus" size={17} color={theme.accentInk} />
      <View style={{ flex: 1 }}>
        <TextInput
          value={text}
          autoFocus
          placeholder={`New folder in ${into.title}`}
          onChangeText={setText}
          onKeyPress={(key) => {
            if (key === "Escape") onDone();
            else fieldKeys(key);
          }}
          onFocusChange={(focus) => {
            if (!focus.focused && text.trim() === "") onDone();
          }}
          onSubmitEditing={(typed) => {
            const title = typed.trim();
            if (title !== "") dispatch({ type: "addBookmark", parent: into.id, title });
            onDone();
          }}
          style={{
            height: 32,
            fontSize: TYPE.row,
            color: theme.ink,
            placeholderColor: theme.mute,
            backgroundColor: "#00000000",
            borderColor: "#00000000",
            focusBorderColor: "#00000000",
          }}
        />
      </View>
    </View>
  );
}

/** What a card or a row needs to be dragged onto a folder. */
interface Dragging {
  id: string | null;
  move: (id: string, x: number, y: number) => void;
  drop: () => void;
}

/**
 * A press that may become a drag: past the slop it moves the item, and the press that ends it
 * opens nothing.
 */
function useDragPress(id: string, drag: Dragging): {
  onPointer: (event: { phase: string; x: number; y: number }) => void;
  pressed: () => boolean;
} {
  const press = useRef<{ x: number; y: number; dragging: boolean } | null>(null);
  const dragged = useRef(false);
  return {
    onPointer: (event) => {
      if (event.phase === "down") {
        press.current = { x: event.x, y: event.y, dragging: false };
        dragged.current = false;
        return;
      }
      const held = press.current;
      if (!held) return;
      if (event.phase === "move") {
        if (!held.dragging && !pastSlop(held, event.x, event.y)) return;
        held.dragging = true;
        dragged.current = true;
        drag.move(id, event.x, event.y);
        return;
      }
      if (event.phase !== "up") return;
      press.current = null;
      if (held.dragging) drag.drop();
    },
    // A press after a drag was the drag's end, not a press.
    pressed: () => {
      if (!dragged.current) return true;
      dragged.current = false;
      return false;
    },
  };
}

function Grid({
  items,
  icons,
  showFolders,
  drag,
  mark,
  place,
  onOpen,
  onMenu,
}: {
  items: ShownBookmark[];
  icons: Map<string, string>;
  showFolders: boolean;
  drag: Dragging;
  mark: (id: string) => Mark;
  place: (id: string) => (box: Box) => void;
  onOpen: (item: Bookmark) => void;
  onMenu: (id: string, x: number, y: number) => void;
}): React.ReactElement {
  // Inside a scroll view a flexible width follows the content: the cards take a measured third.
  const [width, setWidth] = useState(0);
  const cardWidth = width > 0 ? Math.floor((width - (GRID_COLUMNS - 1) * SPACE.md) / GRID_COLUMNS) : undefined;
  const rows: ShownBookmark[][] = [];
  for (let at = 0; at < items.length; at += GRID_COLUMNS) rows.push(items.slice(at, at + GRID_COLUMNS));
  return (
    <View style={{ gap: SPACE.md }} onLayout={(box) => setWidth((was) => (Math.abs(was - box.width) < 1 ? was : box.width))}>
      {rows.map((row) => (
        <View key={row[0]?.bookmark.id} style={{ flexDirection: "row", gap: SPACE.md }}>
          {row.map((item) => (
            <Card
              key={item.bookmark.id}
              item={item}
              width={cardWidth}
              favicon={item.bookmark.url ? icons.get(hostOf(item.bookmark.url)) : undefined}
              showFolders={showFolders}
              drag={drag}
              mark={mark(item.bookmark.id)}
              onLayout={place(item.bookmark.id)}
              onOpen={() => onOpen(item.bookmark)}
              onMenu={(x, y) => onMenu(item.bookmark.id, x, y)}
            />
          ))}
        </View>
      ))}
    </View>
  );
}

/** A card's or a row's second line: the site, or the folders it is in, or a folder's count. */
function secondLine(item: ShownBookmark, showFolders: boolean): string {
  const { bookmark } = item;
  if (bookmark.url === undefined) {
    const count = bookmarkCount(bookmark);
    return `${count} ${count === 1 ? "bookmark" : "bookmarks"}`;
  }
  const site = siteOf(bookmark.url);
  return showFolders && item.folders.length > 0 ? `${site} · ${item.folders.at(-1)}` : site;
}

function Card({
  item,
  width,
  favicon,
  showFolders,
  drag,
  mark,
  onLayout,
  onOpen,
  onMenu,
}: {
  item: ShownBookmark;
  /** A third of the grid, once measured. */
  width?: number;
  favicon?: string;
  showFolders: boolean;
  drag: Dragging;
  mark: Mark;
  onLayout: (box: Box) => void;
  onOpen: () => void;
  onMenu: (x: number, y: number) => void;
}): React.ReactElement {
  const theme = useTheme();
  const { bookmark } = item;
  const press = useDragPress(bookmark.id, drag);
  const more = useRef<Box | null>(null);
  return (
    <View
      accessibilityRole={bookmark.url ? "link" : "button"}
      accessibilityLabel={bookmark.title || bookmark.url || "Folder"}
      onPress={() => press.pressed() && onOpen()}
      onPointer={press.onPointer}
      onLayout={onLayout}
      onContextMenu={(event) => onMenu(event.x, event.y)}
      style={{
        ...(width !== undefined ? { width, flexShrink: 0 } : { flex: 1, minWidth: 0 }),
        gap: 10,
        padding: 14,
        borderRadius: RADIUS.card,
        borderWidth: 1,
        borderColor: theme.pageLine,
        backgroundColor: theme.card,
        hoverBackgroundColor: theme.pageField,
        opacity: drag.id === bookmark.id ? 0.5 : 1,
      }}
    >
      {mark ? (
        <View
          style={{
            position: "absolute",
            top: 6,
            bottom: 6,
            ...(mark === "before" ? { left: -SPACE.md / 2 - 2 } : { right: -SPACE.md / 2 - 2 }),
            width: 3,
            borderRadius: 2,
            backgroundColor: theme.accentInk,
          }}
        />
      ) : null}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        {bookmark.url !== undefined ? <Favicon favicon={favicon} size={28} /> : <Icon name="folder" size={28} color={theme.mute} />}
        <View style={{ flex: 1 }} />
        <View
          accessibilityRole="button"
          accessibilityLabel={`${bookmark.title}: more`}
          onLayout={(box) => {
            more.current = box;
          }}
          onPress={() => onMenu(more.current ? more.current.x : 0, more.current ? more.current.y + more.current.height : 0)}
          style={{ width: 26, height: 26, flexShrink: 0, borderRadius: 13, alignItems: "center", justifyContent: "center", hoverBackgroundColor: theme.pageHover }}
        >
          <Icon name="more" size={15} color={theme.mute} />
        </View>
      </View>
      <View style={{ gap: 2, minWidth: 0 }}>
        <Text numberOfLines={1} style={{ fontSize: TYPE.body, fontWeight: "semibold", color: theme.ink }}>
          {bookmark.title || bookmark.url || "Folder"}
        </Text>
        <Text numberOfLines={1} style={{ fontSize: TYPE.caption, fontWeight: "medium", color: theme.mute }}>
          {secondLine(item, showFolders)}
        </Text>
      </View>
    </View>
  );
}

function ListRow({
  item,
  first,
  favicon,
  showFolders,
  drag,
  mark,
  onLayout,
  onOpen,
  onMenu,
}: {
  item: ShownBookmark;
  first: boolean;
  favicon?: string;
  showFolders: boolean;
  drag: Dragging;
  mark: Mark;
  onLayout: (box: Box) => void;
  onOpen: () => void;
  onMenu: (x: number, y: number) => void;
}): React.ReactElement {
  const theme = useTheme();
  const { bookmark } = item;
  const press = useDragPress(bookmark.id, drag);
  const [hover, setHover] = useState(false);
  const more = useRef<Box | null>(null);
  return (
    <View
      accessibilityRole={bookmark.url ? "link" : "button"}
      accessibilityLabel={bookmark.title || bookmark.url || "Folder"}
      onPress={() => press.pressed() && onOpen()}
      onPointer={press.onPointer}
      onLayout={onLayout}
      onHoverChange={setHover}
      onContextMenu={(event) => onMenu(event.x, event.y)}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: SPACE.md,
        height: 44,
        paddingLeft: SPACE.lg,
        paddingRight: SPACE.sm,
        borderTopWidth: first ? 0 : 1,
        borderColor: theme.pageLine,
        backgroundColor: hover ? theme.pageField : undefined,
        opacity: drag.id === bookmark.id ? 0.5 : 1,
      }}
    >
      {mark ? (
        <View
          style={{
            position: "absolute",
            left: SPACE.sm,
            right: SPACE.sm,
            ...(mark === "before" ? { top: 0 } : { bottom: 0 }),
            height: 3,
            borderRadius: 2,
            backgroundColor: theme.accentInk,
          }}
        />
      ) : null}
      {bookmark.url !== undefined ? <Favicon favicon={favicon} size={18} /> : <Icon name="folder" size={18} color={theme.mute} />}
      <View style={{ flexShrink: 1 }}>
        <Text numberOfLines={1} style={{ fontSize: TYPE.body, fontWeight: "medium", color: theme.ink }}>
          {bookmark.title || bookmark.url || "Folder"}
        </Text>
      </View>
      <View style={{ flexShrink: 0 }}>
        <Text numberOfLines={1} style={{ fontSize: TYPE.caption, fontWeight: "medium", color: theme.mute }}>
          {secondLine(item, showFolders)}
        </Text>
      </View>
      <View style={{ flex: 1 }} />
      <View
        accessibilityRole="button"
        accessibilityLabel={`${bookmark.title}: more`}
        onLayout={(box) => {
          more.current = box;
        }}
        onPress={() => onMenu(more.current ? more.current.x : 0, more.current ? more.current.y + more.current.height : 0)}
        style={{ width: 30, height: 30, flexShrink: 0, borderRadius: 15, alignItems: "center", justifyContent: "center", opacity: hover ? 1 : 0, hoverBackgroundColor: theme.pageHover }}
      >
        <Icon name="more" size={17} color={theme.mute} />
      </View>
    </View>
  );
}

/** Nothing is dragged in Read later. */
const NO_DRAG: Dragging = { id: null, move: () => {}, drop: () => {} };

/**
 * Read later: the unread, then the read, as the bookmarks are shown (cards or rows). A press opens
 * the page in a new tab and marks it read.
 */
function ReadingList({
  list,
  query,
  view,
  icons,
  dispatch,
}: {
  list: readonly ReadingEntry[];
  query: string;
  view: View_;
  icons: Map<string, string>;
  dispatch: Dispatch;
}): React.ReactElement {
  const { unread, read } = readingSections(list, query);
  if (unread.length + read.length === 0) {
    return query.trim() !== "" ? (
      <EmptyNote title={`Nothing in Read later matches “${query.trim()}”`} note="Try a word from its title or its address." />
    ) : (
      <EmptyNote title="Nothing to read later" note="Keep a page from the command bar, or a link from its menu." />
    );
  }
  // As bookmarks, keyed by address, so the cards and rows are the Library's own.
  const items = (entries: ReadingEntry[]): ShownBookmark[] =>
    entries.map((entry) => ({ bookmark: { id: entry.url, title: entry.title || entry.url, url: entry.url, added: entry.added }, folders: [] }));
  const open = (item: Bookmark): void => {
    if (item.url === undefined) return;
    dispatch({ type: "go", text: item.url, newTab: true });
    if (unread.some((entry) => entry.url === item.url)) dispatch({ type: "markRead", url: item.url, read: true });
  };
  const menu = (url: string, x: number, y: number): void => dispatch({ type: "openReadingMenu", url, x, y });
  const part = (entries: ReadingEntry[]): React.ReactElement =>
    view === "grid" ? (
      <Grid items={items(entries)} icons={icons} showFolders={false} drag={NO_DRAG} mark={() => null} place={() => () => {}} onOpen={open} onMenu={menu} />
    ) : (
      <PageCard>
        {items(entries).map((item, index) => (
          <ListRow
            key={item.bookmark.id}
            item={item}
            first={index === 0}
            favicon={icons.get(hostOf(item.bookmark.id))}
            showFolders={false}
            drag={NO_DRAG}
            mark={null}
            onLayout={() => {}}
            onOpen={() => open(item.bookmark)}
            onMenu={(x, y) => menu(item.bookmark.id, x, y)}
          />
        ))}
      </PageCard>
    );
  return (
    <View>
      {unread.length > 0 ? (
        <View>
          <View style={{ marginTop: -20 }}>
            <SectionLabel text="Unread" />
          </View>
          {part(unread)}
        </View>
      ) : null}
      {read.length > 0 ? (
        <View>
          <View style={unread.length > 0 ? undefined : { marginTop: -20 }}>
            <SectionLabel text="Read" />
          </View>
          {part(read)}
        </View>
      ) : null}
    </View>
  );
}
