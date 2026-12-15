/**
 * The Library's menus, over the window as the other menus are (`SpaceOverlays`): a bookmark's or
 * folder's menu on the Library page (open, copy the link, rename, move to a folder, remove), and
 * the "Bookmarked" card ❖D opens, which says which folder the page went to and lets the person
 * pick another, or remove it. Chrome owns the bookmarks: each change is asked of it, and these
 * show what it sends back. A page's menu in Read later (Chrome's reading list) is here too.
 */
import { ScrollView, Text, TextInput, View } from "@mirinjs/metal";
import { useState } from "react";
import type { GlassLook } from "../glass.ts";
import { bookmarksOf, findBookmark, placeOf } from "../state/bookmarks.ts";
import { cleanLink } from "../state/clean-link.ts";
import { bookmarkCount, folderList, moveTargets, siteOf } from "../state/library-page.ts";
import { readingEntry } from "../state/reading-list.ts";
import type { Action, BrowserState, Overlay } from "../state/types.ts";
import { HEIGHT, RADIUS, SPACE, TYPE, useTheme } from "../theme.ts";
import { useCopy } from "./clipboard.ts";
import { useFieldKeys } from "./field-keys.ts";
import { Icon } from "./icons.tsx";
import { Divider, Item, Menu, MENU_WIDTH, place } from "./SpaceOverlays.tsx";

type Dispatch = (action: Action) => void;
type Size = { width: number; height: number };

/** The "Bookmarked" card's width, and how far it keeps from the window's corner. */
const CARD_WIDTH = 320;
const CARD_INSET = 12;
/** A Move to list longer than this scrolls. */
const MOVE_ROWS = 10;

export function LibraryMenus({
  overlay,
  state,
  dispatch,
  look,
  size,
}: {
  overlay: Extract<Overlay, { kind: "bookmarked" | "bookmarkMenu" | "readingMenu" }>;
  state: BrowserState;
  dispatch: Dispatch;
  look: GlassLook;
  size: Size;
}): React.ReactElement | null {
  if (overlay.kind === "readingMenu") return <ReadingMenu overlay={overlay} state={state} dispatch={dispatch} look={look} size={size} />;
  if (overlay.kind === "bookmarked") return <Bookmarked url={overlay.url} state={state} dispatch={dispatch} look={look} size={size} />;
  return <BookmarkMenu overlay={overlay} state={state} dispatch={dispatch} look={look} size={size} />;
}

function BookmarkMenu({
  overlay,
  state,
  dispatch,
  look,
  size,
}: {
  overlay: Extract<Overlay, { kind: "bookmarkMenu" }>;
  state: BrowserState;
  dispatch: Dispatch;
  look: GlassLook;
  size: Size;
}): React.ReactElement | null {
  const theme = useTheme();
  const copy = useCopy();
  const tree = state.bookmarks;
  const node = tree ? findBookmark(tree, overlay.id) : null;
  if (!tree || !node) return null;
  const name = node.title || node.url || "Folder";
  if (overlay.step === "rename") return <RenameBookmark id={node.id} title={node.title} url={node.url} at={place(overlay.x, overlay.y, node.url ? 3 : 2, size)} look={look} dispatch={dispatch} />;
  if (overlay.step === "move") {
    const targets = moveTargets(tree, node.id);
    const rows = Math.min(targets.length, MOVE_ROWS);
    return (
      <Menu look={look} at={place(overlay.x, overlay.y, rows + 1, size)} label={`Move “${name}” to`}>
        <View style={{ height: HEIGHT.menu, justifyContent: "center", paddingHorizontal: 10 }}>
          <Text numberOfLines={1} style={{ fontSize: TYPE.caption, fontWeight: "semibold", color: theme.mute }}>
            Move to
          </Text>
        </View>
        <ScrollView style={{ height: rows * HEIGHT.menu }}>
          {targets.map((folder) => (
            <Item
              key={folder.id}
              label={folder.title}
              lead={
                <View style={{ paddingLeft: folder.depth * 12 }}>
                  <Icon name="folder" size={16} color={useTheme().mute} />
                </View>
              }
              onPress={() => dispatch({ type: "moveBookmark", id: node.id, parent: folder.id })}
            />
          ))}
        </ScrollView>
      </Menu>
    );
  }
  const permanent = node.id === tree.bar.id || node.id === tree.other.id || node.id === tree.mobile.id;
  const count = bookmarkCount(node);
  const items = node.url
    ? [
        <Item key="open" icon="arrow-square-out" label="Open in a new tab" onPress={() => dispatch({ type: "go", text: node.url as string, newTab: true })} />,
        <Item
          key="copy"
          icon="link"
          label="Copy link"
          onPress={() => {
            copy(cleanLink(node.url as string));
            dispatch({ type: "closeOverlay" });
          }}
        />,
      ]
    : [];
  return (
    <Menu look={look} at={place(overlay.x, overlay.y, items.length + 4, size)} label={`${name} menu`}>
      {items}
      <Item icon="edit" label="Rename…" onPress={() => dispatch({ type: "bookmarkMenuStep", step: "rename" })} />
      {permanent ? null : <Item icon="move" label="Move to…" onPress={() => dispatch({ type: "bookmarkMenuStep", step: "move" })} />}
      {permanent ? null : (
        <>
          <Divider />
          <Item
            icon="trash"
            danger
            label={node.url ? "Remove bookmark" : "Remove folder"}
            detail={!node.url && count > 0 ? `${count} inside` : undefined}
            onPress={() => dispatch({ type: "removeBookmark", id: node.id })}
          />
        </>
      )}
    </Menu>
  );
}

/** A page's menu in Read later: open it, mark it read or unread, copy its link, or remove it. */
function ReadingMenu({
  overlay,
  state,
  dispatch,
  look,
  size,
}: {
  overlay: Extract<Overlay, { kind: "readingMenu" }>;
  state: BrowserState;
  dispatch: Dispatch;
  look: GlassLook;
  size: Size;
}): React.ReactElement | null {
  const copy = useCopy();
  const entry = readingEntry(state.readingList, overlay.url);
  if (!entry) return null;
  return (
    <Menu look={look} at={place(overlay.x, overlay.y, 5, size)} label={`${entry.title || entry.url} menu`}>
      <Item
        icon="arrow-square-out"
        label="Open in a new tab"
        onPress={() => {
          dispatch({ type: "go", text: entry.url, newTab: true });
          if (!entry.read) dispatch({ type: "markRead", url: entry.url, read: true });
          dispatch({ type: "closeOverlay" });
        }}
      />
      <Item
        icon={entry.read ? "clock" : "check-circle"}
        label={entry.read ? "Mark as unread" : "Mark as read"}
        onPress={() => dispatch({ type: "markRead", url: entry.url, read: !entry.read })}
      />
      <Item
        icon="link"
        label="Copy link"
        onPress={() => {
          copy(cleanLink(entry.url));
          dispatch({ type: "closeOverlay" });
        }}
      />
      <Divider />
      <Item icon="trash" danger label="Remove from Read later" onPress={() => dispatch({ type: "removeReadLater", url: entry.url })} />
    </Menu>
  );
}

/** A bookmark's name and address, or a folder's name: Enter keeps them. */
function RenameBookmark({
  id,
  title,
  url,
  at,
  look,
  dispatch,
}: {
  id: string;
  title: string;
  url?: string;
  at: { left: number; top: number };
  look: GlassLook;
  dispatch: Dispatch;
}): React.ReactElement {
  const [name, setName] = useState(title);
  const [address, setAddress] = useState(url ?? "");
  const save = (): void => {
    const changedUrl = url !== undefined && address.trim() !== "" && address.trim() !== url ? { url: address.trim() } : {};
    const changedTitle = name.trim() !== title ? { title: name.trim() } : {};
    if (Object.keys({ ...changedUrl, ...changedTitle }).length === 0) return dispatch({ type: "closeOverlay" });
    dispatch({ type: "editBookmark", id, ...changedTitle, ...changedUrl });
  };
  return (
    <Menu look={look} at={at} label={url ? "Edit bookmark" : "Rename folder"} width={MENU_WIDTH + 80}>
      <View style={{ gap: SPACE.xs, padding: SPACE.xs }}>
        <Field value={name} hint={url ? "Name" : "Folder name"} focus onChange={setName} onSubmit={save} />
        {url !== undefined ? <Field value={address} hint="Address" onChange={setAddress} onSubmit={save} /> : null}
      </View>
    </Menu>
  );
}

function Field({ value, hint, focus = false, onChange, onSubmit }: { value: string; hint: string; focus?: boolean; onChange: (text: string) => void; onSubmit: () => void }): React.ReactElement {
  const theme = useTheme();
  const fieldKeys = useFieldKeys();
  return (
    <TextInput
      value={value}
      autoFocus={focus}
      placeholder={hint}
      accessibilityLabel={hint}
      onChangeText={onChange}
      onSubmitEditing={onSubmit}
      onKeyPress={fieldKeys}
      style={{
        height: HEIGHT.row,
        fontSize: TYPE.row,
        color: theme.ink,
        placeholderColor: theme.mute,
        backgroundColor: theme.field,
        paddingLeft: SPACE.sm,
        paddingRight: SPACE.sm,
        borderRadius: RADIUS.control,
        borderColor: theme.line,
        focusBorderColor: theme.focus,
      }}
    />
  );
}

/**
 * ❖D's card, in the page's top corner away from the sidebar: "Bookmarked", the page, the folder
 * it went to (a press lists the others to move it to), Remove and Done. While Chrome hasn't sent
 * the bookmark back yet it says "Bookmarking…".
 */
function Bookmarked({ url, state, dispatch, look, size }: { url: string; state: BrowserState; dispatch: Dispatch; look: GlassLook; size: Size }): React.ReactElement | null {
  const theme = useTheme();
  const [picking, setPicking] = useState(false);
  const tree = state.bookmarks;
  if (!tree) return null;
  const marks = bookmarksOf(tree, url);
  const bookmark = marks[0];
  const parent = bookmark ? placeOf(tree, bookmark.id)?.parent : undefined;
  const left = state.prefs.sidebarSide === "right" ? CARD_INSET : Math.max(CARD_INSET, size.width - CARD_WIDTH - CARD_INSET);
  const folders = folderList(tree);
  return (
    <Menu look={look} at={{ left, top: CARD_INSET }} label="Bookmarked" width={CARD_WIDTH}>
      <View style={{ padding: 10, gap: SPACE.md }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm }}>
          <Icon name="bookmark" size={18} color={theme.accentInk} weight="fill" />
          <Text style={{ fontSize: TYPE.body, fontWeight: "semibold", color: theme.ink }}>{bookmark ? "Bookmarked" : "Bookmarking…"}</Text>
        </View>
        <View style={{ gap: 2 }}>
          <Text numberOfLines={1} style={{ fontSize: TYPE.row, fontWeight: "medium", color: theme.ink }}>
            {bookmark?.title || url}
          </Text>
          <Text numberOfLines={1} style={{ fontSize: TYPE.caption, color: theme.mute }}>
            {siteOf(url)}
          </Text>
        </View>
        {bookmark && parent ? (
          <View style={{ gap: SPACE.xs }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm }}>
              <Text style={{ fontSize: TYPE.row, color: theme.mute }}>In</Text>
              <View
                accessibilityRole="button"
                accessibilityLabel={`Folder: ${parent.title}`}
                accessibilityState={{ expanded: picking }}
                onPress={() => setPicking(!picking)}
                style={{
                  flex: 1,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: SPACE.sm,
                  height: 32,
                  paddingHorizontal: SPACE.md,
                  borderRadius: 16,
                  backgroundColor: theme.panelHover,
                }}
              >
                <Icon name="folder" size={16} color={theme.mute} />
                <View style={{ flex: 1 }}>
                  <Text numberOfLines={1} style={{ fontSize: TYPE.row, fontWeight: "semibold", color: theme.ink }}>
                    {parent.title}
                  </Text>
                </View>
                <Icon name={picking ? "up" : "down"} size={13} color={theme.mute} weight="bold" />
              </View>
            </View>
            {picking ? (
              <ScrollView style={{ height: Math.min(folders.length, 7) * HEIGHT.menu }}>
                {folders.map((folder) => (
                  <Item
                    key={folder.id}
                    label={folder.title}
                    checked={folder.id === parent.id}
                    lead={
                      <View style={{ paddingLeft: folder.depth * 12 }}>
                        <Icon name="folder" size={16} color={theme.mute} />
                      </View>
                    }
                    onPress={() => {
                      if (folder.id !== parent.id) dispatch({ type: "moveBookmark", id: bookmark.id, parent: folder.id });
                      setPicking(false);
                    }}
                  />
                ))}
              </ScrollView>
            ) : null}
          </View>
        ) : null}
        <View style={{ flexDirection: "row", gap: SPACE.sm, justifyContent: "flex-end" }}>
          {marks.length > 0 ? (
            <CardButton
              label="Remove"
              danger
              onPress={() => {
                for (const mark of marks) dispatch({ type: "removeBookmark", id: mark.id });
                dispatch({ type: "closeOverlay" });
              }}
            />
          ) : null}
          <CardButton label="Done" primary onPress={() => dispatch({ type: "closeOverlay" })} />
        </View>
      </View>
    </Menu>
  );
}

function CardButton({ label, primary = false, danger = false, onPress }: { label: string; primary?: boolean; danger?: boolean; onPress: () => void }): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={{
        height: 32,
        paddingHorizontal: 14,
        borderRadius: 16,
        justifyContent: "center",
        backgroundColor: primary ? theme.accent : theme.panelHover,
      }}
    >
      <Text style={{ fontSize: TYPE.row, fontWeight: "semibold", color: primary ? "#FFFFFF" : danger ? theme.danger : theme.ink }}>{label}</Text>
    </View>
  );
}
