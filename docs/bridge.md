# The bridge: Chrome and the Metal shell

Toasti keeps Chrome's browser layer (decision 2) and draws its UI in Metal
(`packages/browser`). The bridge connects the two. Chrome's window is the
page area's `<Embed>` (the embed protocol, mirin's `docs/metal.md`), and
it shows only the page. The bridge tells the shell about Chrome's tabs and
carries the shell's commands to Chrome.

## Chrome's own UI

With the bridge on, a normal window doesn't show Chrome's tab strip,
toolbar, location bar or bookmark bar (`chromium/patches/toasti/0002-…`, in
`WindowFeatureController`). The window still *can* have them, so new tabs
open in it rather than in a new window. Other Chromium browsers that draw
their own UI work the same way: they decide which window features exist
instead of hiding them afterwards. Vivaldi does this, and Chrome's own
app windows have none of these features.

Fullscreen was tried first. It hides the same parts, but Chrome entered it
and left it again at once (normal, fullscreen, normal), and F11 would bring
the parts back.

Bubbles that Chrome anchors to a hidden part can't show. The "restore
pages?" bubble, which anchors to the app menu, crashed Chrome after an
unclean exit, so the shell starts Chrome with `--hide-crash-restore-bubble`.
Offering to restore pages is now the shell's job.

- **Chrome's side:** `chromium/ui-bridge/`, copied to `chrome/browser/dashi/`
  by `scripts/sync-chromium`. It starts from one `AddParts` line and some
  build sources (`chromium/patches/toasti/0001-…`). It runs only with
  `--dashi-bridge-socket`.
- **Tests:** the messages build on their own
  (`chromium/ui-bridge/BUILD.gn`, `:bridge_messages`), and
  `dashi_bridge_unittests` tests them
  (`scripts/build-chromium dev dashi_bridge_unittests`, then
  `chromium/src/out/Dev/dashi_bridge_unittests`).
- **The shell's side:** `packages/browser/src/bridge/`. The shell starts
  Chrome with `bun src/main.tsx --chrome [url]`.

## Version 1

- **Transport.** A Unix `SOCK_STREAM` socket. The shell listens on it, at
  `<run>/bridge.sock` next to the page's `<run>/page.sock`, and Chrome
  connects at startup.
- **Framing.** One JSON object per line, UTF-8, and at most 1 MiB a line.
- **Unknown input.** A side skips a line it doesn't know and keeps going.

### Chrome to the shell

| `type` | Fields | When |
| --- | --- | --- |
| `hello` | `version` (1), `features` (optional) | First, on connecting. `features` lists the commands beyond version 1's this Chrome takes (`clearData`); the shell only offers what they back (Settings shows Privacy only with `clearData`). A Chrome from before sends none. |
| `tabs` | `tabs`: every normal window's tabs, in each window's order | On connecting, and after any change, coalesced to one message per task. |
| `findResult` | `tab`, `matches`, `active` (1-based, 0 for none), `final` | After each `find`, as Chrome counts (it counts in steps on a long page; `final` is the last). |

Each tab has these fields:

- `id`: its `SessionID`.
- `window`: its window's `SessionID`.
- `title`: the page's title, or empty before it has one.
- `url`: the visible URL.
- `loading`.
- `back` and `forward`: whether it can go back or forward.
- `active`: whether it is its window's active tab, the one the page area
  shows.
- `favicon`: the page's favicon as a `data:image/png;base64,…` URL, at the
  page's device scale (16 px times the scale), or empty when the page has
  none (the shell draws its globe). Chrome encodes each image once.
- `progress`: how far the page has loaded, 0 to 1 (Chrome's
  `GetLoadProgress`), meaningful while `loading`. Chrome sends the tabs
  again as it changes, coalesced like any change.

- `crashed`: why the page's renderer is gone: `"crashed"`, `"oom"` (out of
  memory) or `"killed"`; empty while it runs. Chrome sends the tabs again
  when a renderer goes (`PrimaryMainFrameRenderProcessGone`). The shell
  covers the page with its own "This page crashed" (or "ran out of
  memory") and a Reload button, which sends `reload`; Chrome's sad tab
  stays under it, unseen.

A shell takes `favicon`, `progress` and `crashed` as optional: a Chrome from before
them sends neither (no favicon, and progress 0 while loading, else 1).

The message always lists every tab, not just the changes. That costs
little for tens of tabs and can't drift.

### The shell to Chrome

| `type` | Fields | Does |
| --- | --- | --- |
| `go` | `url`, and `tab` (optional) | Loads `url` in `tab` as a typed navigation, or in a new foreground tab when `tab` is missing. `javascript:` URLs are refused. |
| `back`, `forward`, `reload`, `stop` | `tab` | What the toolbar's buttons do. |
| `activate` | `tab` | Shows `tab`. |
| `close` | `tab` | Closes `tab`. A window's last tab isn't closed: it loads `about:blank`, because closing the window would close Chrome and the page the shell shows. |
| `colorScheme` | `scheme`: `"light"` or `"dark"` | The scheme every page prefers (`prefers-color-scheme`) and Chrome's own controls take: `ui::NativeTheme::SetPreferredColorSchemeOverride`, which takes over from `--force-dark-mode`. The shell sends it when it knows its light or dark and on each change. |
| `quit` | | Quits Chrome as the person would (`chrome::AttemptExit`), so its session keeps the windows and tabs to restore. The shell sends it when it closes (`Engine.stop`), and kills Chrome only if it hasn't gone after 4 s. A signal instead makes Chrome close its windows one by one and save an empty session. Chrome sends no more `tabs` once it is quitting. |
| `clearData` | `what`: any of `"history"`, `"cookies"`, `"cache"`; `since`: `"hour"`, `"day"`, `"week"` or `"all"` | Clears that browsing data from `since` on (Settings › Privacy, which asks first): `content::BrowsingDataRemover` with `browsing_data::TimePeriod` (last hour, 24 hours, 7 days, all time), history as `chrome_browsing_data_remover::DATA_TYPE_HISTORY`, cookies as `DATA_TYPE_COOKIES` (and site data), cache as `DATA_TYPE_CACHE`. Sent only to a Chrome whose `hello` lists `clearData`. **Chrome side not built yet** (engine's; the shell side is in `bridge/protocol.ts` and `state/settings-page.ts`). |
| `find` | `tab`, `text`, `forward` (default true), `caseSensitive` (default false) | Finds `text` in `tab` (`FindTabHelper::StartFinding`). The same text again goes to the next match, or the previous with `forward: false`. Empty text is refused. |
| `stopFind` | `tab`, `activate` (default false) | Stops finding and clears the highlights, keeping the active match as the selection, or clicking it with `activate`. |

A Chrome from before a command takes it as unknown and drops it (it logs a
warning), so a newer shell works with an older build. That's why Chrome also
starts in the shell's scheme: `--force-dark-mode` when the shell starts dark
(`bridge/engine.ts`; following the desktop, `bridge/appearance.ts` reads
xdg-desktop-portal's `color-scheme` before Chrome starts).

The shell turns typed text into a URL itself (`state/address.ts`), so Chrome
only ever receives URLs.

## Find in page

❖F opens the shell's find bar, a small bar over the page's top right edge
in the raised surfaces' frost (`shell/FindBar.tsx`, `state/find.ts`).
Typing sends `find` as it goes, Enter and ❖G send it again forward, ❖⇧G
backward, and the bar shows `findResult` as "3 of 12" or "No matches".
Escape or the close button sends `stopFind`. The bar belongs to the tab
it was opened on: showing another tab closes it and stops finding there.

## Session restore

With the bridge, Chrome continues where it left off: before the startup
browser is made, `ChromeBrowserMainExtraPartsDashi::PostProfileInit` sets
the profile's startup pref to `SessionStartupPref::LAST` (unless a policy
manages it), so every start restores the last session's tabs, and the
first `tabs` message lists them. The shell has no settings page for it.

Tab ids are `SessionID`s, new in every Chrome process, so the shell can't
key its Spaces by them across runs. It keeps each tab's address and Space
in `session.json` (`docs/settings.md`, "The session") and puts each
restored tab in the Space of the first kept tab with the same address, in
order, with its pin and folder (`state/session.ts`). Chrome's per-tab session "extra data" was
tried as a stable key and dropped: Chrome leaves it out whenever it
rebuilds its session file.

## When Chrome stops

Chrome quitting cleanly (exit code 0, e.g. Ctrl+Shift+Q) closes the shell.
Any other exit (a crash, a signal) leaves the window up: the page area
says "Toasti's engine stopped" and offers Restart, which starts Chrome
again on the same sockets with `--restore-last-session` (`Engine.restart`).
The page's embed reconnects by itself (mirin's embed reconnects whenever
its producer goes away), and the new Chrome connects to the bridge again.
Tab ids are `SessionID`s, new in every Chrome process, so the shell's
tabs are replaced by the restored ones.

## One window

The shell shows one Chrome window's tabs, so Chrome doesn't make others:

- **Popups and new windows open as tabs.** `window.open` with features,
  shift-click and other `kNewPopup` and `kNewWindow` navigations open a new
  foreground tab instead (`chromium/patches/toasti/0003-…`, at the top of
  `chrome::Navigate`).
- **Other normal windows are adopted.** A normal window that opens anyway
  (Ctrl+N, a second window from session restore) gives its tabs to the
  first normal window of the same profile, and closes as its last tab
  leaves (`DashiBridge::AdoptStrayTabs`). An incognito window isn't
  adopted: its tabs can't join a normal profile's window, and the shell
  doesn't show it yet.

## Spaces

Spaces belong to the shell (`docs/settings.md`, "Spaces"). Chrome knows
windows and tabs, so a tab stays in the Space where it first appeared (the
one being shown), keeps its place, pin and folder there, and Chrome's
active tab decides the current Space (`state/engine-tabs.ts`). Moving tabs
between Spaces, pinning, folders and reordering are the shell's alone;
Chrome is only asked to activate the tab the page area should show after
one (`bridge/commands.ts`, `showAfter`). Cleaning up a tab, or deleting
its Space, closes it in Chrome; opening it again from Cleaned up is a
`go` in its Space. A restored tab's Space, pin and folder come back from
the session (above).

## Not yet

- **Popups.** Menus, `<select>` and permission bubbles are separate windows
  in Chromium, and the shell doesn't show them yet. The fix is to announce
  each window's role and place over the embed protocol, then give each
  popup an embed.
- **Shortcuts while the page has the keyboard.** The embed sends every key
  to Chrome, so ❖L (and ❖S, the sidebar) reaches Chrome rather than the shell. Fixing it needs a
  mirin change: the embed should let the shell's shortcuts through.
  Chrome's own Ctrl+T and Ctrl+W already work through the bridge.
- **The NTP and the omnibox.** Chrome's location bar is hidden;
  its suggestions will come over the bridge later.
- **Chrome's Views UI.** Hiding its parts is the first step. The real swap gives
  Chrome a `BrowserWindow` with no Views chrome at all.
