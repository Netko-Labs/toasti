/**
 * The sidebar, as the plan's "Browsing" mockup draws it: the window
 * controls' place and the page's buttons, the address, the pins, the
 * Space's tabs, and the Spaces. The window controls are the platform's
 * (`useWindowChrome`): the sidebar keeps their place clear when they sit in
 * it (Dashi, macOS) and draws nothing of its own for them. Its empty places
 * move the window, as a title bar's would.
 *
 * It stands beside the page (pinned), or, hidden, floats out over the page
 * from the window's left edge (`floating`): inset, rounded, on its own
 * pane of the sidebar's glass (`look`, the tint over it), until the pointer leaves it and its inset (the shell's wrapper hears that). The button left of Back (and ❖S) hides it and
 * pins it back. Either way it fills the shell's sliding layer (`slide.ts`).
 */
import { Text, TextInput, useWindowChrome, View, type ViewStyle } from "@mirinjs/metal";
import { useState } from "react";
import type { GlassLook } from "../glass.ts";
import { type Platform, shortcutLabel } from "../platform.ts";
import { showAddress } from "../state/address.ts";
import { activeTab, currentSpace } from "../state/reduce.ts";
import type { Action, BrowserState, Space, Tab } from "../state/types.ts";
import { type Theme, useTheme } from "../theme.ts";
import { Icon } from "./icons.tsx";
import { Favicon, GlassTint, IconButton } from "./parts.tsx";

export const SIDEBAR_WIDTH = 250;
const PAD_X = 10;
/** The floating sidebar's inset from the window's edges. */
export const FLOAT_INSET = 8;

type Dispatch = (action: Action) => void;

export function Sidebar({
  state,
  dispatch,
  platform,
  look,
  floating = false,
}: {
  state: BrowserState;
  dispatch: Dispatch;
  platform: Platform;
  /** The sidebar's glass (`glassLook`): the floating sidebar wears it on its own pane. */
  look: GlassLook;
  floating?: boolean;
}): React.ReactElement {
  const theme = useTheme();
  const space = currentSpace(state);
  const base: ViewStyle = { width: SIDEBAR_WIDTH, paddingTop: 12, paddingBottom: 12, paddingHorizontal: PAD_X, gap: 10 };
  const float: ViewStyle = {
    position: "absolute",
    left: FLOAT_INSET,
    top: FLOAT_INSET,
    bottom: FLOAT_INSET,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.line,
    backgroundColor: theme.toolbar,
    shadow: "xl",
  };
  return (
    // The sidebar is the window's title bar: its empty places move the window
    // (double-click zooms it), and its buttons, tabs and fields keep their clicks.
    <View
      dragRegion
      accessibilityLabel={floating ? "Sidebar" : undefined}
      material={floating ? look.material : undefined}
      materialTint={floating ? look.materialTint : undefined}
      style={floating ? { ...base, ...float } : { ...base, flex: 1 }}
    >
      {floating ? <GlassTint color={look.tint} radius={11} /> : null}
      <TopRow tab={activeTab(state)} dispatch={dispatch} left={floating ? FLOAT_INSET : 0} pinned={!floating} />
      <Address state={state} dispatch={dispatch} />
      <Pins state={state} dispatch={dispatch} />
      <View style={{ flex: 1, gap: 2, overflow: "scroll" }}>
        <View style={{ paddingLeft: 6, paddingTop: 4, paddingBottom: 2 }}>
          <Text style={{ fontSize: 12, color: useTheme().mute }}>Today</Text>
        </View>
        {space.tabs.map((tab) => (
          <TabRow key={tab.id} tab={tab} active={tab.id === space.active} dispatch={dispatch} />
        ))}
        <NewTab dispatch={dispatch} platform={platform} />
      </View>
      <Spaces state={state} dispatch={dispatch} />
    </View>
  );
}

function TopRow({
  tab,
  dispatch,
  left,
  pinned,
}: {
  tab: Tab | null;
  dispatch: Dispatch;
  /** Where the sidebar starts in the window. */
  left: number;
  pinned: boolean;
}): React.ReactElement {
  const chrome = useWindowChrome();
  // Window pixels the controls take, less where the sidebar starts and its own padding.
  const controls = chrome.titleBar === "unified" && chrome.controls ? chrome.controls : null;
  const reserve = controls ? Math.max(0, controls.x + controls.width - left - PAD_X + 8) : 0;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", height: 28, paddingLeft: 2 }}>
      <View style={{ width: reserve }} />
      <View style={{ flexDirection: "row", gap: 2, marginLeft: "auto" }}>
        <IconButton
          icon="sidebar"
          label={pinned ? "Hide sidebar" : "Pin sidebar"}
          on={!pinned}
          onPress={() => dispatch({ type: "toggleSidebar" })}
        />
        <IconButton icon="back" label="Back" enabled={tab?.canGoBack ?? false} onPress={() => dispatch({ type: "back" })} />
        <IconButton
          icon="forward"
          label="Forward"
          enabled={tab?.canGoForward ?? false}
          onPress={() => dispatch({ type: "forward" })}
        />
        {tab?.loading ? (
          <IconButton icon="close" label="Stop" onPress={() => dispatch({ type: "stop" })} />
        ) : (
          <IconButton icon="reload" label="Reload" enabled={tab !== null} onPress={() => dispatch({ type: "reload" })} />
        )}
      </View>
    </View>
  );
}

function Address({ state, dispatch }: { state: BrowserState; dispatch: Dispatch }): React.ReactElement {
  const theme = useTheme();
  const tab = activeTab(state);
  const [typed, setTyped] = useState("");
  if (state.editingAddress) {
    return (
      <TextInput
        value={typed}
        autoFocus
        placeholder="Search or type an address"
        onChangeText={setTyped}
        onSubmitEditing={(text) => dispatch({ type: "go", text, newTab: false })}
        onFocusChange={(event) => {
          if (!event.focused) dispatch({ type: "editAddress", editing: false });
        }}
        style={{
          height: 34,
          fontSize: 13,
          color: theme.ink,
          placeholderColor: theme.mute,
          backgroundColor: theme.active,
          borderRadius: 9,
          paddingLeft: 10,
          paddingRight: 10,
          borderColor: theme.line,
          focusBorderColor: theme.accent,
        }}
      />
    );
  }
  const shown = tab ? showAddress(tab.url) : null;
  return (
    <View
      accessibilityRole="button"
      accessibilityLabel={tab ? `Address: ${tab.url}` : "Search or type an address"}
      onPress={() => {
        setTyped(tab?.url ?? "");
        dispatch({ type: "editAddress", editing: true });
      }}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        height: 34,
        paddingHorizontal: 10,
        borderRadius: 9,
        backgroundColor: theme.field,
        hoverBackgroundColor: theme.fieldHover,
      }}
    >
      <Icon name={shown?.secure ? "lock" : "search"} size={13} color={theme.mute} />
      {shown ? (
        <View style={{ flex: 1, flexDirection: "row", overflow: "hidden" }}>
          <Text numberOfLines={1} style={{ fontSize: 13, color: theme.ink }}>
            {shown.host}
          </Text>
          <Text numberOfLines={1} style={{ fontSize: 13, color: theme.mute }}>
            {shown.rest}
          </Text>
        </View>
      ) : (
        <Text style={{ fontSize: 13, color: theme.mute }}>Search or type an address</Text>
      )}
    </View>
  );
}

function Pins({ state, dispatch }: { state: BrowserState; dispatch: Dispatch }): React.ReactElement {
  const theme = useTheme();
  return (
    <View style={{ flexDirection: "row", gap: 6 }}>
      {state.pins.map((pin) => (
        <View
          key={pin.id}
          accessibilityRole="button"
          accessibilityLabel={pin.title}
          onPress={() => dispatch({ type: "openPin", pin: pin.id })}
          style={{
            flex: 1,
            height: 40,
            borderRadius: 9,
            backgroundColor: theme.field,
            hoverBackgroundColor: theme.fieldHover,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Favicon color={pin.color} letter={pin.letter} />
        </View>
      ))}
    </View>
  );
}

function TabRow({ tab, active, dispatch }: { tab: Tab; active: boolean; dispatch: Dispatch }): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="tab"
      accessibilityLabel={tab.title}
      accessibilityState={{ selected: active }}
      onPress={() => dispatch({ type: "activate", tab: tab.id })}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        height: 32,
        paddingLeft: 8,
        paddingRight: 4,
        borderRadius: 8,
        backgroundColor: active ? theme.active : undefined,
        hoverBackgroundColor: active ? undefined : theme.fieldHover,
        shadow: active && !theme.dark ? "xs" : undefined,
      }}
    >
      <Favicon color={tab.color} letter={tab.letter} />
      <View style={{ flex: 1 }}>
        <Text numberOfLines={1} style={{ fontSize: 13, color: theme.ink }}>
          {tab.title}
        </Text>
      </View>
      {active ? (
        <IconButton icon="close" label={`Close ${tab.title}`} size={22} onPress={() => dispatch({ type: "close", tab: tab.id })} />
      ) : null}
    </View>
  );
}

function NewTab({ dispatch, platform }: { dispatch: Dispatch; platform: Platform }): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="button"
      accessibilityLabel="New tab"
      onPress={() => dispatch({ type: "openCommand", newTab: true })}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        height: 32,
        paddingHorizontal: 8,
        borderRadius: 8,
        hoverBackgroundColor: theme.fieldHover,
      }}
    >
      <Icon name="plus" size={14} color={theme.mute} />
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 13, color: theme.mute }}>New tab</Text>
      </View>
      <Text style={{ fontSize: 12, color: theme.mute }}>{shortcutLabel(platform, "T")}</Text>
    </View>
  );
}

function spaceColor(theme: Theme, space: Space): string {
  return theme[space.color];
}

function Spaces({ state, dispatch }: { state: BrowserState; dispatch: Dispatch }): React.ReactElement {
  const theme = useTheme();
  return (
    <View style={{ flexDirection: "row", gap: 6, alignItems: "center", padding: 4 }}>
      {state.spaces.map((space) => {
        const on = space.id === state.space;
        return (
          <View
            key={space.id}
            accessibilityRole="tab"
            accessibilityLabel={`Space ${space.name}`}
            accessibilityState={{ selected: on }}
            onPress={() => dispatch({ type: "switchSpace", space: space.id })}
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 6,
              paddingVertical: 5,
              paddingHorizontal: 10,
              borderRadius: 20,
              backgroundColor: on ? theme.active : undefined,
              hoverBackgroundColor: on ? undefined : theme.fieldHover,
              shadow: on && !theme.dark ? "xs" : undefined,
            }}
          >
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: spaceColor(theme, space) }} />
            <Text style={{ fontSize: 12, fontWeight: "semibold", color: on ? theme.ink : theme.mute }}>{space.name}</Text>
          </View>
        );
      })}
      <View style={{ marginLeft: "auto" }}>
        <IconButton
          icon="palette"
          label="Customize sidebar"
          on={state.customize}
          onPress={() => dispatch({ type: "customize", open: !state.customize })}
        />
      </View>
    </View>
  );
}
