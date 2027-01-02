# The bridge: Chrome and the Metal shell

Toasti keeps Chrome's browser layer (decision 2) and draws its UI in Metal
(`packages/browser`). The bridge connects the two. Chrome's window is the
page area's `<Embed>` (the embed protocol, mirin's `docs/metal.md`), and
it shows only the page. The bridge tells the shell about Chrome's tabs and
carries the shell's commands to Chrome.

The wire protocol below is the Linux bridge. The [macOS preview](mac-perf.md)
uses a private DevTools pipe to implement the same shell-facing engine
interface with a subset of these features.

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

Chrome's infobars (the strip across the top of the page: "You are using an
unsupported command-line flag", missing Google API keys, "Reload to apply",
…) are Views over the page, so none show with the bridge on
(`chromium/patches/toasti/0010-…`, in `BrowserView`). Each one Chrome adds
is logged in chrome.log as `dashi: hid Chrome's infobar <id>: <text>`, with
"(with buttons)" when it asks something. Upstream calls those message boxes
some features wait on: the ones that turn out to matter come to the shell
as requests.

Toasti's Chrome reads its own system folders, not Chromium's:
`/etc/toasti/policies`, `/etc/toasti/native-messaging-hosts` and
`/usr/share/toasti/extensions` (`toasti_paths.cc`, called right after
Chrome registers its paths: `chromium/patches/toasti/0007-…`). Dashi's
policy for Helium in `/etc/chromium/policies` had force-installed Dashi's
extension into Toasti's profile and started its native host.

With the bridge, Chrome's new tab (`chrome://newtab`) loads
`about:blank#toasti-newtab` (the `NewTabPageLocation` pref, set at profile
start unless a policy sets it), so its WebUI page and the requests it makes
to Google never load. The tab still reads `chrome://newtab/` (a rewritten
URL keeps the one asked for), and the shell shows Toasti's new tab page for
either (`isEngineNewTab`). The shell also turns off `Prewarm`, Chrome's
warm-up of `google.com/search/warmup.html` at start: it searches with the
engine the person picked.

No AI comes with the browser. The build runs Chromium's defaults, not its
experiments (`disable_fieldtrial_testing_config` in `chromium/args/`): a
build that isn't Chrome-branded otherwise applies
`fieldtrial_testing_config.json`, and a fresh profile then held 596 MB,
with Gemini's Contextual Tasks, voice typing and the 237 MB speech models
(SODA). Patch `0009` drops four AI components from the component updater
(the omnibox's on-device suggestion model, Gemini's actor safety lists,
Google's dictation connector and Reading Mode's speech engine). The shell
turns off `Glic` and `ApiGlicPrivate` (Gemini and its component
extension). The component updater still runs for the rest: CRLSets,
Widevine and the security lists.

Before a site that only has plain HTTP, Chrome asks in a Views dialog over a blank page
(`HttpsFirstDialogUi`), which the shell never shows: the site seemed not to load. The shell
turns that feature off (`DISABLED_FEATURES` in `bridge/engine.ts`), so Chrome shows its
full-page warning instead, in the page, with "Continue to site".

The DevTools pipe agents drive Chrome over (`--remote-debugging-pipe`) also turns on Blink's
`AutomationControlled`, so every page, the person's too, saw `navigator.webdriver` true and took
Toasti for a bot (Reddit's "Prove your humanity"). The shell turns that off
(`--disable-blink-features=AutomationControlled`, `DISABLED_BLINK_FEATURES`). The pipe stays.
`DocumentPictureInPictureAPI` is off too: a page's Picture-in-Picture window would be a second
Chrome window that no Metal host shows. A video's own Picture-in-Picture has no switch on desktop
(Chrome sets `picture_in_picture_enabled` only on Android), so it still opens one: Chrome's side.

Printing is off (the `PrintingEnabled` pref, set at profile start unless a
policy sets it) until Metal draws a print sheet. Chrome's print preview is
WebUI the shell can't show: `window.print()` blocked the page behind it,
and every CDP call to the tab timed out. Now `window.print()` returns at
once, and Ctrl+P and the Print command are disabled.

The shell starts Chrome with core dumps off (`ulimit -c 0`, then exec:
`bridge/chrome-command.ts`). With systemd-coredump, a crashed renderer took
8–20 s to dump its core, and Chrome didn't hear of the crash until it was
done: the tab stayed loading instead of showing "This page crashed".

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

## Widevine on Linux

The Dev and Perf builds enable Chromium's Widevine integration on Linux
x64 and arm64. Toasti ships no content decryption module (CDM).
[Google requires a separate agreement for Widevine use](https://developers.google.com/widevine/drm/overview).
Enabling the integration lets Chromium's component updater check with
Google for the CDM. Whether Google offers a compatible module to this
build still needs testing.

On Linux, the updater checks the library and manifest and records the
chosen install directory in `WidevineCdm/latest-component-updated-widevine-cdm`
under the user data directory. Chromium reads that hint at startup.
After installation, fully quit Toasti and run the following from the repo
with the rebuilt engine (set `CHROMIUM_OUT` for Perf).

```sh
bin/toasti "file://$PWD/tools/check-widevine.html"
```

The local page tests Widevine access and `createMediaKeys()` separately
for MP4 and WebM. It can distinguish a rejected configuration from a CDM
that fails to initialize. It requests no media license. Check playback and
resolution separately with each streaming service.

## Version 1

- **Transport.** A Unix `SOCK_STREAM` socket. The shell listens on it, at
  `<run>/bridge.sock` next to the page's `<run>/page.sock`, and Chrome
  connects at startup.
- **Framing.** One JSON object per line, UTF-8, and at most 16 MiB a line.
- **Framing on macOS.** The pipe takes less than 1 MiB a line, and either side
  ends the connection over a longer one. With `pieces` in `hello.features`, a longer
  message goes as several lines, either way: `+` and a part of its JSON, for each but
  the last, then `-` and the rest. A piece never ends inside a character, and nothing
  goes between two of them. A message is at most 64 MiB in all; a longer one is logged and
  not sent (`pipeLines` in `bridge/mac-native.ts`, `Channel` in
  `chromium/mac-native`).
- **Unknown input.** A side skips a line it doesn't know and keeps going.

### Chrome to the shell

| `type` | Fields | When |
| --- | --- | --- |
| `hello` | `version` (1), `features` (optional) | First, on connecting. `features` lists the commands beyond version 1's this Chrome takes (`clearData`, `downloadFolder`, `mute`, `media`, `zoom`, `site`, `sleep`, `duplicate`, `pickers`, `panes`, `bookmarks`, `historyImport`, `importResults`, `extensions`, `devtools`, `readingList`, `files`, and on macOS `pieces`); the shell only offers what they back (Settings shows Privacy only with `clearData`). A Chrome from before sends none. |
| `tabs` | `tabs`: every normal window's tabs, in each window's order; `windows`: each window's `{id, role, socket, focused}` (see "Split view and Glance") | On connecting, and after any change (a window activated too), coalesced to one message per task. |
| `findResult` | `tab`, `matches`, `active` (1-based, 0 for none), `final` | After each `find`, as Chrome counts (it counts in steps on a long page; `final` is the last). |
| `menu`, `select`, `dialog`, `auth`, `permission` | `id`, `tab`, and each its own (see "Popups and dialogs") | When a page asks for a context menu, a `<select>`'s options, a JavaScript dialog, a login or a permission. |
| `dismiss` | `id` | Chrome put request `id` away itself (the page went on, the tab closed); the shell stops showing it. |
| `downloads` | `downloads`: the profile's downloads, newest first (at most 100) | On connecting, and when one starts, changes or goes, at most four times a second. |
| `historyResults` | `request`, `entries`: `{url, title, time}`, `end` | The answer to `history`. |
| `historyChanged` | | After `historyDelete`, `historyClear` or `historyImport`: lists of history are stale. |
| `historyImported` | `request`, `added` | The answer to a `historyImport` with a `request`: how many of its pages are in history now (see "History"). |
| `downloadFolder` | `path`, `managed` | Where downloads are saved (`DownloadPrefs::DownloadPath`), and whether a policy sets it. On connecting, and whenever `download.default_directory` changes. |
| `media` | `tab`, `state`, `title`, `artist`, `album`, `artwork`, `actions`, `video`, `pip` | A tab's media session (see "Now playing"), when it changes, coalesced per task and only when it says something new. |
| `exclusiveAccess` | `kind`: `fullscreen`, `fullscreenPointerLock`, `pointerLock`, `keyboardLock`, `browserFullscreen` or `none`; `origin` (empty for the browser's fullscreen or an opaque origin) | What has the window to itself, in place of Chrome's "Press Esc to exit full screen" bubble (see "Fullscreen"). `none` when it ends. |
| `site`, `siteData` | `tab`, and each its own (see "Site controls") | The answer to `site`, and again after `sitePermission` or `clearSite`. |
| `show` | `what`: `history`, `downloads`, `find`, `findNext`, `findPrevious`, `address`, `newTab`, `settings` or `clearBrowsingData` | A Chrome command for something the shell draws (Ctrl+H, Ctrl+J, Ctrl+F, Ctrl+L, Ctrl+T while the page has the keys, or a menu): Chrome does nothing more (`ShellTakesCommand`, patch `0006`), so its WebUI pages and Views bars stay unused. |

Each tab has these fields:

- `id`: its `SessionID`.
- `window`: its window's `SessionID`.
- `title`: the page's title, or empty before it has one.
- `url`: the visible URL.
- `loading`.
- `back` and `forward`: whether it can go back or forward.
- `active`: whether it is the main window's active tab, the one the page
  area shows (a pane's or a glance's tab never is).
- `favicon`: the page's favicon as a `data:image/png;base64,…` URL, at the
  page's device scale (16 px times the scale, with a 2× request on macOS).
  An empty string clears the previous image and the shell draws its globe.
- `progress`: how far the page has loaded, 0 to 1 (Chrome's
  `GetLoadProgress`), meaningful while `loading`. Chrome sends the tabs
  again as it changes, coalesced like any change.

- `crashed`: why the page's renderer is gone: `"crashed"`, `"oom"` (out of
  memory) or `"killed"`; empty while it runs. Chrome sends the tabs again
  when a renderer goes (`PrimaryMainFrameRenderProcessGone`). The shell
  covers the page with its own "This page crashed" (or "ran out of
  memory") and a Reload button, which sends `reload`; Chrome's sad tab
  stays under it, unseen.

- `target`: the page's DevTools target id, as CDP's `Target` domain names
  it (`DevToolsAgentHost::GetOrCreateFor(contents)->GetId()`), kept for the
  tab's life. The shell knows a tab an agent opened over DevTools by it
  (`state/agent-spaces.ts`).

- `audible`: whether it plays sound now (`WebContents::IsCurrentlyAudible`),
  and `muted`: whether its sound is muted (`IsAudioMuted`). Chrome sends
  the tabs again when either changes (`OnAudioStateChanged`,
  `DidUpdateAudioMutingState`). The shell draws the canvas's speaker in the
  tab's row (a press mutes or unmutes it, `mute`), a speaker on the tile of
  a Space where a tab plays, and "Mute this tab" and "Mute all tabs" (or
  "Unmute all tabs") in the command bar.

- `zoom`: the page's zoom in percent (`zoom::ZoomController::GetZoomPercent`), 100 at
  its default. Chrome sends the tabs again when it changes (`ZoomObserver`). The shell
  keeps it only when it isn't 100, and the address shows it as a badge (`zoomBadge` in
  `state/site.ts`).
- `security`: the connection, as Chrome's lock would show it
  (`chrome_security_state::GetSecurityLevel`): `"secure"`, `"insecure"` (http, mixed
  content, a certificate Chrome warns about), `"dangerous"` (Safe Browsing, a certificate
  error clicked through) or `"local"` (anything that isn't http or https: files,
  `about:`, `view-source:`). Sent again on `DidChangeVisibleSecurityState`.
- `sleep`: empty while the tab runs, `"frozen"` when Chrome has frozen it, `"discarded"`
  when it sleeps (see "Memory Saver"). Sent again on each lifecycle change
  (`LifecycleUnitObserver`).

- `inspects`: on macOS, the tab whose developer tools this one is; missing on any other.

A shell takes `favicon`, `progress`, `crashed`, `target`, `audible`, `muted`, `zoom`, `security`
and `sleep` as optional: a Chrome from before them sends none (no favicon, progress 0 while
loading, else 1, no target, no speaker, 100%, no lock, awake).

Each message lists every live tab. When the Mac engine advertises
`faviconDeltas` in `hello.features`, it includes the PNG only when the
image changes. An omitted `favicon` reuses the image for that tab id
on this connection. The shell drops it when the tab disappears or the
connection ends. Without that feature, an omitted icon means no image.

### The shell to Chrome

| `type` | Fields | Does |
| --- | --- | --- |
| `go` | `url`, and `tab` or `background` (optional), `asleep` (optional) | Loads `url` in `tab` as a typed navigation, or in a new tab when `tab` is missing: in front, or behind the shown one with `background: true` (`kNewBackgroundTab`). With `asleep` too, the tab is added unloaded, as session restore adds the tabs it doesn't show (`chrome::AddRestoredTab`, no page state, so Chrome makes one from the address): it reports `sleep: "discarded"` and loads when it is first shown. An import opens its tabs so. `javascript:` URLs are refused. |
| `back`, `forward`, `reload`, `stop` | `tab` | What the toolbar's buttons do. |
| `activate` | `tab` | Shows `tab`. |
| `mute` | `tab`, `muted` | Mutes `tab`'s sound, or unmutes it, as the speaker on Chrome's own tab does (`SetTabAudioMuted`, `TabMutedReason::kAudioIndicator`). Sent only to a Chrome whose `hello` lists `mute`. |
| `media` | `tab`, `action`: `play`, `pause`, `previousTrack` or `nextTrack` | What the now-playing card's buttons do, as a click on Chrome's own media controls (`MediaSession::Resume` and `Suspend` with `SuspendType::kUI`, `PreviousTrack`, `NextTrack`). Sent only to a Chrome whose `hello` lists `media`, and the previous and next buttons only when the page offers them. |
| `exitFullscreen` | `tab` | Leaves fullscreen and pointer or keyboard lock in `tab`'s window, as Esc in the page does (`ExclusiveAccessManager::ExitExclusiveAccess`). The shell sends it for Escape when it has the keys. |
| `devtools` | `tab` | Opens DevTools for `tab`, docked beside its page (see "Developer tools"). A Chrome from before skips it. |
| `close` | `tab` | Closes `tab`. The main window's last tab isn't closed: it loads `about:blank`, because closing the window would close Chrome and the page the shell shows. A pane's or a glance's window closes with its tab. |
| `pane`, `unpane`, `glance` | `tab`; `activate` (`unpane`); `url` (`glance`, where `tab` is optional) | Split view and Glance (see there). Sent only to a Chrome whose `hello` lists `panes`. |
| `colorScheme` | `scheme`: `"light"` or `"dark"` | The scheme every page prefers (`prefers-color-scheme`) and Chrome's own controls take: `ui::NativeTheme::SetPreferredColorSchemeOverride`, which takes over from `--force-dark-mode`. The shell sends it when it knows its light or dark and on each change. |
| `quit` | | Quits Chrome as the person would (`chrome::AttemptExit`), so its session keeps the windows and tabs to restore. The shell sends it when it closes (`Engine.stop`): from its window, on SIGINT or SIGTERM, and on a bug that would end it (an uncaught error or unhandled rejection, `src/fatal.ts`; otherwise mirin's window would stay on screen, frozen). It kills Chrome only if it hasn't gone after 4 s. A signal instead makes Chrome close its windows one by one and save an empty session. Chrome sends no more `tabs` once it is quitting. |
| `clearData` | `what`: any of `"history"`, `"cookies"`, `"cache"`; `since`: `"hour"`, `"day"`, `"week"` or `"all"` | Clears that browsing data from `since` on (Settings › Privacy, which asks first): `content::BrowsingDataRemover` with `browsing_data::TimePeriod` (last hour, 24 hours, 7 days, all time), history as `chrome_browsing_data_remover::DATA_TYPE_HISTORY`, cookies as `DATA_TYPE_COOKIES` (and site data), cache as `DATA_TYPE_CACHE`. "Cookies" clears site data with them (storage, as Chrome's own dialog does), for web origins only (`ORIGIN_TYPE_UNPROTECTED_WEB`). Sent only to a Chrome whose `hello` lists `clearData` (`dashi_library.cc`, `Library::ClearData`); clearing history also sends `historyChanged` when done. |
| `find` | `tab`, `text`, `forward` (default true), `caseSensitive` (default false) | Finds `text` in `tab` (`FindTabHelper::StartFinding`). The same text again goes to the next match, or the previous with `forward: false`. Empty text is refused. |
| `stopFind` | `tab`, `activate` (default false) | Stops finding and clears the highlights, keeping the active match as the selection, or clicking it with `activate`. |
| `answer` | `id`, and what the person chose (see "Popups and dialogs") | Answers request `id`. With nothing but `id` it is dismissed: a menu closes, a dialog is cancelled, a login is cancelled, a permission is left asking. |
| `download` | `download` (its `id`), `action`: `open`, `show`, `cancel`, `pause`, `resume`, `retry`, `keep`, `discard` or `remove` | What Chrome's own download UI does (`DownloadCommands` on a `DownloadItemModel`); `remove` forgets it and keeps the file. |
| `history` | `request`, `text`, `max` (1–500, default 100), `before` (ms) | Finds `text` in history (all of it when empty), newest first, before `before`; answered by `historyResults`. |
| `historyDelete` | `urls` | Forgets every visit to each page. |
| `historyClear` | `from`, `to` (ms since the epoch; 0 leaves that end open) | Forgets the visits between them, as Chrome's "Clear browsing data" does for history. |
| `zoom` | `tab`, `how`: `in`, `out`, `reset` or `set`; `percent` (25–500, with `set`) | Zooms `tab`'s page as Chrome's own zoom buttons do (`zoom::PageZoom::Zoom`), or to `percent`. Chrome keeps the zoom per site, as it always does. Sent only to a Chrome whose `hello` lists `zoom`. |
| `sleep` | `tab` | Puts `tab` to sleep (`TabLifecycleUnitExternal::DiscardTab`, reason `EXTERNAL`). Chrome won't discard the tab it shows; `tabs` says when it sleeps. Showing it wakes it (a reload). Sent only to a Chrome whose `hello` lists `sleep`. |
| `duplicate` | `tab` | Opens a copy of `tab` (with its history) next to it, in front (`chrome::DuplicateTabAt`). The shell lists the copy beside its original, in its folder (`duplicating`, `state/engine-tabs.ts`). Sent only to a Chrome whose `hello` lists `duplicate`. |
| `site`, `sitePermission`, `clearSite` | `tab`, and each its own (see "Site controls") | Asks about `tab`'s site, sets what it may do, or clears its data. Sent only to a Chrome whose `hello` lists `site`. `sitePermission` with `pattern` in place of `tab` changes one of the site's rules from Settings › Sites, only with `sitePatterns` (see "Settings from Chrome"). |
| `downloadFolder` | `path` (absolute, no `..`) | Saves downloads, and saved pages and images, in `path` from now on (`DownloadPrefs::SetDownloadPath` and `SetSaveFilePath`, as Chrome's own setting does). Ignored when a policy manages the folder; Chrome answers with `downloadFolder` either way. Sent only to a Chrome whose `hello` lists `downloadFolder`. |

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

## Developer tools

`devtools {tab}` opens DevTools for `tab` (`DevToolsWindow::OpenDevToolsWindow`), or shows it
if it is open. It is **docked**, beside the page in the tab's own Chrome window, so it shows in
that window's embed with the page (tried 2026-12-14: on a 1388 px window the page kept 833 px
and DevTools the rest, drawn). A DevTools window of its own would be a window no embed shows, so
under the shell DevTools stays docked (patch `0021`, in `DevToolsWindow::SetIsDocked`): its
"Undock into separate window" does nothing (tried: asked from DevTools' own page, it stayed
docked, the page's width unchanged).
The command bar has "Open developer tools" for a page Chrome shows, and the page's menu has
Inspect, which inspects the element clicked (`DevToolsWindow::InspectElement` at the menu's
place). Chrome's own keys (Ctrl+Shift+I, F12) work while the page has the keyboard.

### On macOS

There DevTools is a tab of its own, right after its page and in its folder:
Chrome's DevTools window needs a `Browser`, and Toasti's Mac tabs have none.
`toasti/devtools_mac.cc` hosts the same frontend through `DevToolsUIBindings`,
and patch `0011` makes Chromium call Toasti's tabs pages, without which the
tools join but show nothing. A tools tab carries `inspects`, its page's tab.

- `devtools` opens a page's tools or shows the ones it has; for a tools tab it
  closes them and goes back to the page. Inspect does the first, at the
  element clicked. One tab of tools for each page.
- `reload` on a tools tab reloads its page, and `go` opens a new tab.
- They close with their page, never go to Cleaned up, and don't come back
  after a restart or a crash.
- ⌥⌘I, View > Open Developer Tools and the command bar all send `devtools`.
  Mirin's menus take no Option, so the menu row can't show its keys.

The page is hidden while its tools show, so its timers slow down and the
highlight over an element can't be seen. To pick an element, start picking in
the tools, show the page's tab and click: the tools come forward by themselves.

## Popups and dialogs

Chrome draws none of its own popups or dialogs: each one is a request to
the shell, which draws it in Metal over the page (`shell/Requests.tsx`)
and answers it by `id`. `chrome/browser/dashi/dashi_shell_ui.cc` holds
the Chrome side (`ShellUi`, made when the shell says hello); its hooks are
one line each in Chrome's own files (`0004` and `0005` in
`chromium/patches/toasti/`). Places are the page's coordinates, DIPs from
its top left. Requests for a tab that isn't shown wait until it is. The
request in front is a `focusTrap` of its own (as is an agent's consent
sheet): as it appears it takes the keyboard from the page, so Escape
reaches the shell, not the page behind it. The page keeps the keyboard
through other redraws of the shell (mirin #93).

| Request | Fields | Answer |
| --- | --- | --- |
| `menu` | `x`, `y` (the pointer), `items`: rows `{id, label, enabled}` (with Chrome's model also `check`, `checked`, `keys`, `items`, `extension`: "Context menu rows") or `{separator: true}`; what was clicked: `link` (the link's address as the page wrote it), `image` (the image's, empty for a `data:` one), `selection` (the selected text, at most 1000 characters), each empty for none | `choice`: an item's `id` |
| `select` | `x`, `y`, `width`, `height` (the field), `selected`, `multiple`, `items`: `{label, kind: "option" \| "group" \| "separator", enabled, checked}` | `indices`: the chosen options' indices |
| `dialog` | `kind`: `"alert"`, `"confirm"`, `"prompt"` or `"beforeunload"`; `title`, `message`, `default` (a prompt's text), `reload` (beforeunload on a reload) | `accept` (OK, Leave) and `text` |
| `auth` | `authority`, `explanation`, `proxy` | `username` and `password` (signs in); neither cancels |
| `permission` | `origin`, `kinds` (`camera`, `microphone`, `location`, `notifications`, `clipboard`), `quiet` | `decision`: `"allow"`, `"allowOnce"`, `"block"` or `"dismiss"` |
| `picker` | `kind`: `date`, `time`, `datetime-local`, `month`, `week` or `color`; `value`, `min`, `max` (as HTML writes them, empty for none), `step` (HTML's, in its unit: ms for dates and times, months, weeks; 0 for a colour), `x`, `y`, `width`, `height` (the field) | `value`: what to put in the field (see "Pickers") |

- **Context menu.** Chrome's own menu (`RenderViewContextMenu`, as its
  Views menu builds it, after reading what the clipboard can paste) gives
  the rows, their order, words, checks, submenus and shortcuts, and runs
  the chosen command on the frame that was clicked
  (`dashi_context_menu.cc`; the rows are in "Context menu rows" below).
  `ChromeWebContentsViewDelegateViews::ShowContextMenu` hands the params to
  `ShowContextMenuInShell` instead of Views. Toasti's own rows are added
  where they go: after Open link in new tab, for a web link, Open in
  Glance (`openLinkInGlance`) and Open in split (`openLinkInSplit`), each a
  new glance or pane window (`Panes::Glance`, `Panes::PaneLink`); after
  Save page as…, Find on Page… (`find`, the shell's find bar). Toasti does
  three of Chrome's its own way: Save page as… (`savePage`) saves the page
  whole, as MHTML named after its title, in the folder for saved pages
  (`DownloadPrefs::SaveFilePath`), shown in `downloads`, or with "Ask where
  to save each file" on, Chrome's own Save Page As (`WebContents::
  OnSavePage`), which asks with a `file` request suggesting the same MHTML
  file (the engine passes `--save-page-as-mhtml`); Save image
  (`saveImage`) of a web image goes to the downloads folder without
  asking; and searching the selection (`searchSelection`) is the shell's,
  with Toasti's engine, its row worded "Search for “…”" without an engine's
  name. Every row that makes a request sends what Chrome's
  own menu sends (`CreateReferrer` and `GetOpenURLParamsWithExtraHeaders`
  in `render_view_context_menu*.cc`, and Toasti's Glance, split and Save
  image the same): it comes from the clicked frame, that frame the
  initiator, with the frame's address as referrer only as far as the
  frame's referrer policy allows, and none for a `rel=noreferrer` link
  (Blink gives it the policy `never`). A download's request goes out
  before the chooser asks, so a cancelled Save link as… has sent it too.
  The shell's own (a `glance` command, Open in Space, a typed address)
  sends no referrer. `packages/browser/test/engine/referrer.test.ts` reads
  the headers at two origins for each, on a real Chrome, and
  `test/engine/menus.test.ts` checks the rows.
  The shell draws it in its own words, with an icon per id, where it has
  them, and Chrome's for the rest: spelling suggestions and Add to
  dictionary first, a video's checks, a frame's and a PDF's rows, check
  marks in the icon's place, submenus beside their rows
  (`state/menus.ts`, `shell/PageMenu.tsx`; on macOS a menu of the system's,
  see "macOS"). A row's keys are Chrome's in
  the platform's notation (❖Z, ⌥←), shown for the rows whose keys were
  seen to work under a focused page (editing, Back, Forward, Reload, View
  source) and not for a chord the shell takes (❖S). Searching the
  selection is worded and run with the engine the person picked ("Search
  DuckDuckGo for “…”", a new tab, searched even when it looks like an
  address). Picture in picture and Emoji are left out (no surface for
  them under Toasti), and Language settings opens Toasti's Settings ›
  Languages instead of Chrome's WebUI page. On the page's own menu it adds
  Copy clean link (the tab's address without trackers) and a zoom row
  (`zoom`, the menu kept open). On a web link's menu it adds Open in Space
  › (the person's other Spaces in the menu's place; `openInSpace {url,
  space}` sends `go` with `background` and places the tab Chrome reports
  in that Space, as an import's are, `importHomes`) and Copy clean link
  (the link's address without trackers), and drops Open in split while
  the split is full.
- **`<select>`.** `use_external_popup_menu = true` (`chromium/args/`)
  makes Blink hand the popup to the browser, and `0004` adds
  `content::SetDashiPopupMenuHandler`, which `WebContentsViewAura` calls
  instead of drawing; the handler keeps the `PopupMenuClient` and answers
  it with `DidAcceptIndices` or `DidCancel`. On macOS it stays Chromium's
  own `NSMenu` (see "macOS").
- **Dialogs.** Tab-modal dialogs (alert, confirm, prompt) come from
  `JavaScriptTabModalDialogViewViews::CreateNewDialog`; beforeunload is
  app-modal and comes through `AppModalDialogManager::SetNativeDialogFactory`.
  Escape cancels one.
- **Logins.** `LoginHandler::Create` makes a `ShellLogin` instead of the
  Views one, for HTTP and proxy auth.
- **Permissions.** Consent is critical-only: camera, microphone, location
  and clipboard read are asked as a sheet; notifications alone are asked
  quietly, a chip at the page's bottom right that tells the site nothing
  until it is answered; every other kind is dismissed without asking (the
  site sees a dismissal, as if the person closed a prompt).
  `PermissionRequestManager`'s view factory makes the shell's prompt.

When the bridge goes, Chrome dismisses every request it had out, so
nothing waits on a shell that isn't there.

### Context menu rows

Chrome's own menu model (`RenderViewContextMenu`) fills the rows, in its
order and words, with what it would show minus what Toasti doesn't offer
(Print, Google's extras, Cast, QR codes, reading mode, incognito, a new
window, other profiles, and Chrome's split view and reading list, which
the shell has its own of). The fields, all optional on top of
`{id, label, enabled}`:

- `id`: today's ids where Chrome's command is one the shell words itself
  (`openLinkInNewTab`, `openLinkInGlance`, `openLinkInSplit`, `copyLink`,
  `saveLinkAs`, `openImageInNewTab`, `saveImage`, `copyImage`,
  `copyImageAddress`, `cut`, `copy`, `paste`, `selectAll`, `back`,
  `forward`, `reload`, `savePage`, `find`, `viewSource`, `inspect`), and
  new ones: `undo`, `redo`, `pasteAsPlainText`, and `searchSelection`
  (searching the selection: the shell does it with Toasti's engine and
  `selection`, and Chrome does nothing with the answer). Any other of
  Chrome's rows is `chrome:<n>`, shown with its `label`; the answer runs
  it on the frame the menu came from.
- `check`: `"box"` or `"radio"` for a row with a check mark or a radio dot,
  and `checked` whether it shows (Loop, Show all controls, a writing
  direction).
- `keys`: the row's shortcut in Chrome's words (`Ctrl+Z`).
- `items`: a submenu's rows (the row itself runs nothing), at most four
  levels deep.
- `extension`: the id of the extension that added the row
  (`chrome.contextMenus`). Not sent yet: an extension's rows come as
  `chrome:<n>` with their label (several of one extension already as a
  submenu under its name, Chrome's grouping), and run in the extension.
  Sending it needs, in `ShellMenuModel::RowsOf`, a command in the
  extensions' range (`IDC_EXTENSIONS_CONTEXT_CUSTOM_FIRST` to `_LAST`)
  looked up in `extension_items_.extension_item_map()` (the
  `RenderViewContextMenu` member, protected, so the subclass reads it),
  whose `MenuItem::Id::extension_key.extension_id` is the field; and an
  engine test that loads an unpacked extension with a `contextMenus` item
  and checks the field and that the answer fires its `onClicked`. The
  shell then shows the extension's icon by its rows from `extensions`.

**On macOS** the same model fills the rows, but Toasti's tabs there have no
Chrome window (`Browser`), and some of Chrome's commands crash without one.
So the list is the other way round: only commands known to run without it
are sent (`IsOffered` in `dashi_context_menu.cc`), and Reload and Save page
ask the tab itself. Inspect opens the tools in a tab ("Developer tools").
Not there: Find, Glance and split. Save image, Save
link as and Save page ask where with a `file` request. `keys` keep the same
words (`Ctrl+Z`, which the shell writes ⌘Z), only on rows whose keys work
in a page there. `WebContentsDelegate::HandleContextMenu` hands the click to
`page_menu_mac.cc`, which keeps one menu at a time and dismisses it when its
document goes, another tab shows or the tab closes. An extension's popup has
no menu. `test/mac-page-menu-native.test.ts` right-clicks each kind of place.

`menuUpdate {id, items}` replaces a showing menu's rows when Chrome changes
them (spelling suggestions arrive after the menu: "Checking spelling…"
first); `engine.onMenuUpdate` hands it over. A shell that ignores it keeps
the first rows, whose answers still run. The shell replaces the showing
menu's rows (`updateMenu` in `state/popups.ts`), keeping the row the
keys or the pointer are on.

A page's popup (a context menu, a `<select>`, a date, time or colour
picker) belongs to the document it was asked from, as Chrome's own do.
Chrome sends `dismiss` for it when that document stops being its frame's
current one (a navigation, the page put in the back/forward cache), when
the renderer is lost or the frame deleted, and when the tab hides or
closes (`DocumentWatch` in `dashi_shell_ui.cc`). An answer that crosses
the `dismiss` does nothing: a menu's command doesn't run, a `<select>` is
cancelled, a picker's value isn't taken. A `<select>` replaces a menu
still open, which is dismissed first. While a menu shows, Chrome ignores
another menu from the page (`WebContentsImpl::ShowContextMenu`, as with
its own menus), so a page that stalls and then sends several leaves one;
the next opens once the shell answers or dismisses it.

## Downloads

`chrome/browser/dashi/dashi_library.cc` watches the profile's downloads
(`AllDownloadItemNotifier`) and sends them all as `downloads` on each change.
Each has `id` (its GUID), `url`, `name`, `path`, `received`, `total` (0 when
unknown), `speed` (bytes a second), `state` (`progress`, `complete`,
`cancelled` or `interrupted`), `paused`, `canResume`, `danger` (empty,
`warn` or `malicious`), `removed` (the file was moved or deleted) and
`started` (ms since the epoch). Files land in the downloads folder
without asking: Chrome's default (`~/Downloads`, or the desktop's XDG one)
until the person picks another in Settings › Downloads, whose "Change…"
opens the shell's own folder picker (`shell/FolderPicker.tsx`: Metal
draws every chooser) and sends `downloadFolder`. The folder is Chrome's
pref, kept in its profile, not in the shell's settings file.

The shell's Downloads page (`toasti:downloads`: ❖J, the Library button,
or "Downloads" in the command bar; `shell/DownloadsPage.tsx`) lists them,
in progress first and the rest by day, with open (the row), show in
folder, pause or resume, cancel, Try again, remove and "Clear the list",
a search, and "Open folder" (the host's `openPath`). A new download also shows as a card
at the page's bottom right while it runs, and a few seconds after. A file
Chrome warns about waits for Keep or Delete; a malicious one can only be
deleted.

## History

The shell asks; Chrome answers from its `HistoryService`. Typed text finds
each page once; the history view's list (empty text) has each page once a
day, as Chrome's own history page does. The command bar asks as the person
types and lists the pages that match after the open tabs, leaving out the
open ones. ❖Y (or "History", or the Library button) opens the History
page (`toasti:history`, `shell/HistoryPage.tsx`): history by day, searched,
filtered by the Space each page was seen in (the shell's own record,
`state/visits.ts`: Chrome's history knows no Spaces), with "Copy clean
link" and "Remove from history" on a row's hover, a page opened in a new
tab on a press, and Clear… for the last hour, the last day or all time.

An import's history goes into Chrome's (`historyImport {from, entries}`,
each entry `{url, title, visits, typed, last}`, `last` in ms since the
epoch; http and https only, at most 50,000 pages, the newest): Chrome
writes it with `HistoryService::AddPagesWithDetails`, as its own importer
does, marked as imported (`SOURCE_FIREFOX_IMPORTED` from Firefox and Zen,
`SOURCE_OS_MIGRATION_IMPORTED` otherwise), and says `historyChanged`. The
pages keep their last visit and counts, not every visit: the other
browser's files are read once, and the page list is what Chrome's
importer takes too. "History" in the import sheet turns it off.

Chrome drops what it would forget anyway: a page last visited over 90 days
ago. It also stops at a write that fails, and says nothing of either. So a
`historyImport` with a `request` is answered by `historyImported`, whose
`added` counts the pages found in history afterwards. A Chrome whose
`hello` lists `importResults` answers so, and with `added` in
`bookmarkAdded`; the import sheet then waits for both and says what stayed
behind (`state/import-result.ts`). The macOS engine lists it. The code is
shared (`dashi_history.cc`), but the Linux bridge doesn't list it yet.

On macOS the shell sends an import's history in parts of at most 512 KiB,
each after the answer to the one before, so tabs and input go between them
(`bridge/mac-library.ts`). The sheet gets one sum. Quitting sends the parts
that are left, and Chromium writes them before it goes. An answer to
`history` holds at most 4 MiB of addresses and titles; `end` is false when
that cut it short.

## Bookmarks

Chrome's bookmark model is the store; the shell keeps no bookmarks of its
own (`dashi_bookmarks.cc`, `state/bookmarks.ts`, `state/library.ts`).
Chrome sends the whole tree after every change, whoever made it (the
shell, an extension, sync), coalesced to one message a task and held while
an import runs. On macOS the tree goes over the pipe in `pieces` when it is
long, and a newer tree replaces one that hasn't gone yet:

| Message | Fields | |
| --- | --- | --- |
| `bookmarks` | `bar`, `other`, `mobile` | Chrome's three folders, each `{id, title, added, children}`; a bookmark is `{id, title, added, url}`. Ids are Chrome's, as strings; `added` is ms since the epoch. |
| `bookmarkAdded` | `request`, `id`, `added` | The bookmark or folder a `bookmarkAdd` or `bookmarkImport` with `request` made, and how many bookmarks it brought. On macOS a refused one is answered too, with an empty `id` and `added` 0. |

| Command | Fields | |
| --- | --- | --- |
| `bookmarkAdd` | `parent`, `title`, `url` (optional), `index` (optional), `request` (optional) | A bookmark, or a folder without `url`, at `index` in `parent` (its end without). |
| `bookmarkEdit` | `id`, `title` and/or `url` | Renames it, or points it elsewhere. |
| `bookmarkMove` | `id`, `parent`, `index` (optional) | Refused into itself or a folder inside it, and for Chrome's three folders. `index` counts `parent`'s children before the move, as `BookmarkModel::Move` does (within one folder, a later index lands one earlier); the Library's drag between two sends it. |
| `bookmarkRemove` | `id` | A bookmark, or a folder with all it holds; Chrome's three folders stay. |
| `bookmarkImport` | `items`, `title` (optional), `parent` (optional), `request` (optional) | An import's tree (`{title, url}` or `{title, children}`), in a new folder `title` in `parent` (other bookmarks without), as one extensive change. |

The shell keeps the tree as `state.bookmarks` (from `engineBookmarks`). Its
actions are `addBookmark`, `editBookmark`, `moveBookmark`,
`removeBookmark` and `bookmarkPage` (❖D: the shown page into other
bookmarks, and the "Bookmarked" card that says which folder it went to
and moves it to another; on a page already bookmarked, only the card;
with `remove`, every bookmark of it removed); the command bar offers
"Bookmark this page", or "Edit bookmark…" and "Remove bookmark". The
Library page (`toasti:library`, `shell/LibraryPage.tsx`) shows the
folders with their counts and a folder's bookmarks as a grid or a list,
makes folders, and renames, moves (its menu, or a drag onto a folder on
the left) and removes bookmarks and folders, and shows Chrome's reading
list as "Read later" (below, "Reading list"). The Library's search is
`searchBookmarks` (every word, in the title or the address, newest
first, with the folders each is in). An import puts the other browser's
bookmarks in a folder "Imported from …" in other bookmarks; "Bookmarks"
in the import sheet turns it off.

## Reading list

Chrome's own reading list (`ReadingListModel`, the one its side panel shows) is the shell's
"Read later" (`chromium/ui-bridge/dashi_reading_list.cc`, built by patch `0022`). Chrome sends it
whole once it is loaded and after every change, whoever made it (the shell, sync), coalesced to
one message per task; the shell's changes only ask (`state/reading-list.ts`,
`bridge/library-commands.ts`).

| Message | Fields |
| --- | --- |
| `readingList` (Chrome) | `entries`, newest first: `{url, title, read, added, updated}` (ms since the epoch; `updated` changes when it is read, renamed, …) |
| `readingListAdd` (shell) | `url`, `title`: kept unread; a page already on the list stays as it is |
| `readingListRemove` (shell) | `url` |
| `readingListRead` (shell) | `url`, `read`: marked read, or unread again |

Only http and https pages are kept, as Chrome's own list does; Chrome refuses anything else.
In the shell: `state.readingList`; actions `readLater {url, title}`, `removeReadLater {url}`,
`markRead {url, read}` (and `engineReadingList`, Chrome's list); helpers `readingOrder` (unread
first, each newest first), `unreadCount`, `readingEntry`, `readingListItems` (the command bar's
"Read later" or "Remove from Read later" for the shown page), `readingSections` (the Library's
unread and read, searched). The stub keeps a list of its own (`stubReadingList`) and changes it
as Chrome would.

Where it shows: the Library's "Read later", last in its folders with the unread count
(`shell/LibraryPage.tsx`; `openPage {page: "library", section: "readLater"}` opens on it,
`state.libraryAt`), the unread and then the read as cards or rows; a press opens the page in a
new tab and marks it read, and its menu (`openReadingMenu {url, x, y}`, overlay `readingMenu`,
`shell/LibraryMenus.tsx`) opens it, marks it read or unread, copies its link or removes it. The
Library button's menu has "Read later"; the command bar keeps or removes the shown page; a web
link's menu has "Read later" (or "Remove from Read later") after "Save link as…" (the
`readLater` menu entry, `state/menus.ts`; the link's address is its title, as the menu request
carries no link text).

## Extensions

Chrome's extension system runs extensions as it always does; the shell
lists them and changes them (`dashi_extensions.cc`, `state/extensions.ts`,
`state/library.ts`). Chrome sends the list after every change (installed,
loaded, removed, turned on or off, site access, developer mode):

| Message | Fields | |
| --- | --- | --- |
| `extensions` | `developerMode`, `extensions` | Each extension the settings page would list: `id`, `name`, `description`, `version`, `icon` (the file of its 48 px icon, or the next larger), `enabled`, `unpacked`, `path`, `canDisable`, `canRemove` (policy may forbid), `siteAccess` (`none`, `onClick`, `onSpecificSites`, `onAllSites`), `sites` (match patterns granted), `siteAccessChangeable`, `newPermissions` (off until the person agrees to what an update asks), `fromWebStore`, `action {title}` when it has a button, and `optionsPage` (its `chrome-extension://` address) while it is on and has one. |
| `extensionLoaded` | `path`, `id`, `error` | What "Load unpacked" of `path` made: the extension's `id`, or the `error` Chrome gave. |

| Command | Fields | |
| --- | --- | --- |
| `extensionEnable` | `id`, `enabled` | Turns it on or off, when policy allows. |
| `extensionRemove` | `id` | Uninstalls it, without Chrome's dialog (the shell asks first). |
| `extensionReload` | `id` | Reloads an unpacked one from its folder. |
| `extensionSiteAccess` | `id`, and `access`, or `site` and `granted` | Where it runs: on a click, on the sites granted, or on all sites (`ScriptingPermissionsModifier`); or grants or withdraws one http(s) site. |
| `extensionDeveloperMode` | `on` | Chrome's developer mode (the `extensions.ui.developer_mode` pref). |
| `extensionLoadUnpacked` | `path` (absolute) | Loads a folder, in developer mode only, with no prompt. |
| `extensionAction` | `id`, `tab` | Its button, clicked on `tab` (`ExtensionActionRunner`): it runs, with its site access granted for the page; a popup opens in a Glance on `tab` (on macOS as a bubble, "The popup on macOS"). |

The shell keeps them as `state.extensions` (`engineExtensions`,
`extensionLoaded`), and its actions are `enableExtension`,
`removeExtension`, `reloadExtension`, `extensionSiteAccess`,
`extensionSite`, `developerMode`, `loadUnpacked` and `runExtension`.
The Extensions page (`toasti:extensions`, `shell/ExtensionsPage.tsx`,
`shell/ExtensionMenus.tsx`) draws them as cards: the switch, the site
access as a menu (when clicked, the sites granted, all sites), a pin
that puts the extension's button in the sidebar
(`prefs.pinnedExtensions`, `docs/settings.md`), and ⋯ for its details
(the sites granted, each withdrawn), reload (unpacked) and remove (asked
first); developer mode, and "Load unpacked…" through Toasti's own
folder picker. "Get extensions" opens the Chrome Web Store in a new tab
when Chrome's `hello` lists `extensionInstall` (Chrome then asks before
one is added, below); a card whose update asks for more says so, and its
switch asks.

**The popup.** An extension's popup is a page
(`chrome-extension://<id>/popup.html`). Chrome would show it in a Views
bubble the shell never draws, so the bridge opens it in a Glance instead
(the shell's card over the page, `glanceRect`): it has its own Chrome
window like any page, closes with the Glance, and the page it acts on
stays behind it. A bubble sized to the popup's own content, as macOS has,
is the next step on Linux.

**The popup on macOS.** The engine draws the popup as a layer of its own,
as large as its page asks (25×25 to 800×600 points, and never larger than
the page area), and the shell shows it on a second embed socket
(`Engine.popupSocket`, `bridge/mac-popup.ts`) over the page area, level
with its button in the sidebar, or in the area's corner when its button
isn't shown (`shell/ExtensionPopup.tsx`):

| Message | Fields | |
| --- | --- | --- |
| `popup` | `tab`, `extension`, `context`, `width`, `height`, `scale` | It opened, or its page grew or shrank: its Core Animation context and its size in pixels (`scale` to a point). |
| `popupClosed` | `tab` | It closed itself (`window.close()`, Escape, a crash, its extension turned off), or the shell or another tab closed it. |

| Command | Fields | |
| --- | --- | --- |
| `popupClose` | | A press outside it (on another extension's button, `extensionAction` opens that one's instead), or the shell opening something of its own. |
| `input` | `popup: true` | Input for the popup and not the page under it. |
| `place` | `x`, `y`, `popup: true` | Where the popup's corner is on the desktop. |

**What opens in a window of its own.** A `<select>`'s list and the calendar
and colour panels of a field are Chromium's windows, placed from where it
thinks the page is. The page has no window in Chromium's process, so the
shell says it: Mirin's embed sends its place (kind 28, asked for by
`bridge/mac-surface.ts`), and the command `place` (`x`, `y`, in points from
the primary display's top left) sets the widget's screen rectangle, and with
it `event.screenX` and the display a page is told of. A list also needs a
window to open from, so `chromium/patches/mac/0012-page-select.patch` gives
it an invisible one over its field while it shows.
`test/mac-popup-place-native.test.ts` reads both places from the window
server. It needs an unlocked screen.

**Menus.** The shell's menus and a page's are the system's on macOS
(`desktop.popupMenu`, `shell/native-menu.tsx`): a menu whose children are
rows alone (`shell/menu-parts.tsx`) is handed to AppKit, with Move to, Move to
folder and Split with as its submenus. One with a field or a list in it, such
as Rename, is drawn as on the other platforms, as is every menu with a host
that can't show one. A page's menu takes late rows (`menuUpdate`) while open.

**Installing.** Chrome asks the person before an extension is added
from the Chrome Web Store or a `.crx`, before an extension gets more
than it had (`chrome.permissions.request`), and before one an update
turned off for asking more is turned back on. It asks in a Views dialog
(`ExtensionInstallPrompt::GetDefaultShowDialogCallback`); under the shell
that callback is the bridge's (`dashi_extension_install.cc`, patch
`0018`; on macOS `extension_prompts_mac.cc`, patch `mac/0007`, with the
same words from `dashi_extension_prompt.cc`), and the shell asks in its
request dialog, as for a permission:

| Message | Fields | |
| --- | --- | --- |
| `request {type: "extensionInstall"}` | `id`, `tab` (the Web Store's page, or the tab shown), `kind` (`install`, `reEnable`, `permissions`, `external`, `remote`, `repair`; on macOS also `remove`, when an extension or the Web Store asks to uninstall one, with the asking extension's name in `by`), `extension` (its id), `name`, `version`, `icon` (a `data:image/png` URL, Chrome's default when it has none), `webStore`, `permissions` (`{text, details}` in Chrome's words, empty when it asks for nothing special) | Answered with `answer {id, accept: true}` (added) or `accept: false`; dismissed (Escape, the shell going away, the tab closing) is a no. An administrator's or a parent's approval isn't asked: Chrome is told no. |
| `extensionInstalled` | `id`, `name` | In place of Chrome's "Added" bubble. |
| `extensionInstallFailed` | `message` | In place of Chrome's error infobar ("Package is invalid: …", "Apps, extensions and user scripts cannot be added from this website"). |
| `extensionUpdated` | `id`, `name`, `from`, `to` (versions) | Chrome updated an extension, or one was installed again over itself. |

| Command | Fields | |
| --- | --- | --- |
| `extensionInstallFile` | `path` (absolute, a `.crx`) | Installs it as a `.crx` dropped on `chrome://extensions` does: developer mode only, and the person is asked first. Sent only to a Chrome whose `hello` lists `extensionInstall`. |

**Updates.** Chrome updates installed extensions by itself, without
asking: every few hours it checks where each came from (the Web Store's
update URL) and installs a newer version quietly. Each one reaches the
shell as `extensionUpdated`. An update that asks for more permissions
isn't turned on: Chrome turns the extension off until the person agrees,
and the list says so (`newPermissions: true`); `extensionEnable` on it
then asks in the request dialog (`kind: "reEnable"`, Chrome's
`ExtensionEnableFlow`) instead of turning it on unasked. Unpacked
extensions are never updated. The list also says `fromWebStore`.

The shell keeps `extensionInstalled`, `extensionInstallFailed` and
`extensionUpdated` as `state.extensions.news` (newest first, at most 20:
`{kind: "installed" | "failed" | "updated", …}`). One the person added is
pinned to the sidebar, and a card says so, or why it wasn't added
(`shell/ExtensionAdded.tsx`). The action
`installExtensionFile {path}` sends `extensionInstallFile`: developer
mode's "Install from a file…" on the Extensions page picks the `.crx` in
the shell's chooser (see "Files") and sends it, and Chrome asks first.

## Keys with the page focused

A press on the page gives it the keyboard, and mirin's embed sends it
every key, modifier keys alone included. The shell's own shortcuts skip it:
the page's `<Embed passKeys>` (`shell/pass-keys.ts`, `passKeys`) is read off
`keyAction` itself, every chord it acts on where each shortcut has
something to do, so a shortcut the shell gains skips the page with it
(❖⇧O, the Library, was left off a list kept by hand, and Chrome took it for
its bookmarks without telling the shell). Today that is ❖L, ❖T, ❖W, ❖F,
❖G, ❖⇧G, ❖⇧T, ❖⇧O, ❖J, ❖D, ❖\, ❖⌥←/→, ❖, (Settings), ❖1–9, the Spaces' keys,
Ctrl+Tab, ⌃⇧N and ⌃⇧M (and ❖S, ❖Y where ❖ is Super; where Ctrl is the
shortcut key, the page keeps Ctrl+S and Ctrl+Y, `PAGE_KEEPS`, and Settings ›
Shortcuts says so). Escape and ❖↩ skip it only while the shell does
something with them (`livePassKeys`): Escape closes Find, leaves Zen, puts
away a Glance or the peeking sidebar; ❖↩ keeps a Glance. Otherwise Escape
is the page's. F7 goes to the shell too, which drops it
(`DROPPED_KEYS`): Chrome would ask "Turn on caret browsing?" in a Views
dialog that holds the keyboard and can't be answered, and the page took no
more typing until a restart. The shell sends them only to a host whose
protocol line says `embedKeys` (mirin #91); an older host gives the page
every key. Chrome's own shortcuts that reach it anyway (Ctrl+H on Dashi,
say) come back as `show`: history, downloads, find, the address, a new tab
(Toasti's new tab page), and Settings or "Clear browsing data" (Toasti's
Settings). Text an input method commits types each character. A composition
(a dead key, a compose sequence, an IME's pre-edit) shows in the page,
underlined, as Chrome draws it on Wayland: Chrome's input method for the
`dashi` platform (`ozone-dashi/host/dashi_input_method.cc`) tells the host
when the focused field takes text and where its caret is (the embed
protocol's `textInput`), and while it does the host's input method composes
through the embed (`compose`, `commit`; mirin #92), which Chrome hands to
the field (`SetCompositionText`, `InsertText`). A password field takes no
input method. The page's cursor goes to the host as the
embed protocol's `cursor` message (`ozone-dashi`, `DashiWindow::SetCursor`).

## Fullscreen

A page's fullscreen (`requestFullscreen`, a video's button) gives the page
the whole Metal window: the shell drops its sidebar, gutters and window
controls, and the page's window grows to fill it. Esc in the page leaves, as
in Chrome, and so does Escape when the shell has the keys (`exitFullscreen`).
Showing anything else leaves too: Chrome does that itself when its active tab
changes, and the shell sends `exitFullscreen` when it shows one of its own
pages (❖T's new tab page, Settings), which Chrome doesn't know about.
For four seconds the shell shows the page's host and how to leave over the
page's top edge (`shell/Fullscreen.tsx`), drawn by Metal.

Chrome's own bubble for that is a Views popup the shell never presents, and
its presentation watchdog then ended fullscreen 1.5 s after it began
(`ExclusiveAccessBubbleViews::ArmPresentationWatchdog`): pages saw nothing
happen. Patch `0008` hands the bubble's updates to the bridge instead
(`dashi::ShowExclusiveAccessInShell`), which sends `exclusiveAccess`.
The Metal window itself doesn't go fullscreen: Metal has no call for that
yet.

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

**Restored tabs start no sound.** Chrome shows and loads the tab that was
in front when it quit, whichever Space the shell then shows, and a site
Chrome thinks the person plays often (YouTube is on its preloaded media
engagement list) autoplays: a restored YouTube radio played from a Space
nobody was looking at. Now a page that session restore brings back plays
sound only once the person uses it (a click or a key in the page, such as
Play): `chrome/browser/dashi/restored_tabs.cc` marks the tabs a restore
inserts (made at profile start, before the startup browser), and the
autoplay policy their pages get is `kUserGestureRequired` instead of
Chrome's (`dashi::AutoplayPolicyFor`, hooked into
`GetAutoplayPolicyForWebContents` by patch `0012`). Muted video still
autoplays, silently. The tab's first page the person goes to (not the page
redirecting itself) gets Chrome's policy again, so a tab the person opens
or navigates behaves as in Chrome. chrome.log says `dashi: a restored tab
plays sound only once the person uses it (<host>)` and, when it's lifted,
`dashi: a restored tab may play sound: …`. Tabs the person reopens (❖⇧T)
aren't held.

**The shown Space and Chrome's front tab agree.** The first tabs a Chrome
reports (at start, and after Restart) don't move the shell: it stays in the
Space it saved, each Space shows its most recently seen tab, and it asks
Chrome to show the shown Space's tab (`activate`), or, when that Space has
none of Chrome's tabs, opens Chrome's new tab there (`go` with
`about:blank#toasti-newtab`, shown as Toasti's new tab page), so Chrome
doesn't keep another Space's tab in front (`engineStart`,
`state/engine-tabs.ts`). Until Chrome does, its reports don't move the
shell.

Switching Spaces asks Chrome to show the other Space's tab; the previous
one keeps playing in the background, as background tabs do in every
browser, and its Space's tile shows the speaker. Switching to an empty
Space leaves Chrome's front tab as it was (under the empty Space's panel):
it keeps playing too, and Chrome's reports of it no longer take the person
back to its Space.

## Site controls

What the page's site may do, the connection it came over, and the data it
keeps: what Chrome's Page Info bubble shows, asked of Chrome
(`chromium/ui-bridge/dashi_site.cc`) and drawn by the shell. A tab's site
is its page's registrable domain (`example.co.uk` for
`www.example.co.uk`), as Chrome's "Cookies and site data" counts it.

- **`site`** (`tab`) asks. Chrome answers with `site`: `tab`, `url`,
  `origin`, `site`, `connection` and `permissions`, then, once it has
  counted (a moment later), with `siteData`: `tab`, `site`, `data`:
  `{cookies, bytes, entries}` (Chrome's `BrowsingDataModel` from disk:
  cookies, the bytes all its storage takes, and how many origins or
  partitions hold any). The shell drops a `siteData` for a site the tab
  has left.
- **`connection`**: `level` (as the tab's `security`), `reasons` (any of
  `http`, `certificateError`, `mixedContent`,
  `contentWithCertificateErrors`, `safeBrowsing`), `protocol` (`TLS 1.3`,
  empty over http) and, over https, `certificate`: `subject`, `issuer`,
  `validFrom`, `validTo` (ms since the epoch).
- **`permissions`**: one `{kind, setting, site, managed, options}` for each
  setting Chrome's own Page Info lists on Linux: `location`, `camera`,
  `cameraPanTiltZoom`, `microphone`, `sensors`, `notifications`,
  `javascript`, `images`, `popups`, `windowManagement`, `ads`,
  `backgroundSync`, `sound`, `automaticDownloads`, `midi`, `clipboard`,
  `usb`, `hid`, `serial`, `fileEditing`, `localFonts`, `bluetooth`,
  `bluetoothScanning`, `handTracking`, `vr`, `ar`, `idleDetection`,
  `federatedIdentity`, `autoPictureInPicture`, `capturedSurfaceControl`,
  `automaticFullscreen`, `keyboardLock`, `pointerLock`,
  `webAppInstallation`, `localNetwork`, `loopbackNetwork`. `setting` is
  `ask`, `allow` or `block` (`HostContentSettingsMap::GetContentSetting`);
  `site` says whether it is the site's own (true) or the default for every
  site; `managed`, whether a policy or an extension sets it (the shell
  shows it but can't change it); `options`, which settings the kind takes
  (`sound` has no `ask`).
- **`sitePermission`** (`tab`, `kind`, `setting`: `ask`, `allow`, `block`
  or `default`) sets one for the site
  (`SetNarrowestContentSetting`); `default` removes the site's own. A
  setting the kind doesn't take is ignored. Anything but `block` also lifts
  Chrome's embargo (a kind it stopped asking about after being dismissed
  three times). Chrome answers with `site` again. With `pattern` (a
  rule's, as `sites` lists it, at most 512 characters) in place of `tab`,
  it changes that rule for the whole site from Settings › Sites: the
  person's own rules with that pattern change (a new one is made, for
  every embedder, only when there is none and the setting isn't
  `default`), and Chrome answers with `sites` instead. A Chrome that takes
  it lists `sitePatterns` in its `hello`; one message holds exactly one of
  `tab` and `pattern`.
- **`clearSite`** (`tab`) clears the site's cookies and data, every origin
  and partition that belongs to it (`BrowsingDataModel::RemoveBrowsingData`),
  then answers with `site` and `siteData` again.

The shell keeps the answers per tab (`state/site.ts`, `bridge/site.ts`'s
`useSites`) and draws them as the site controls (`shell/SiteControls.tsx`):
the sliders at the start of a web page's address open a popover under it,
which asks `site` as it opens (and again if the page goes elsewhere under
it). It shows the site and its connection, four quick actions (copy a clean
link, find, duplicate, view source), the zoom with Reset, the main five
permissions (location, camera, microphone, notifications, sound) and any
other the site has its own rule for, each on a chip that lays out the
settings its kind takes (and "Default" for a site's own rule; a managed one
is locked), and the cookies and data with Clear. Each part shows only when
the Chrome's `hello` lists its feature (`zoom`, `site`, `duplicate`). The
address shows a zoom other than 100 % as a badge, which opens them too.
"All site settings" at their foot opens Settings › Sites (with a Chrome
that lists `sites`).

## Pickers

Date, time, month, week, `datetime-local` and colour fields ask the shell
for their picker, as a `picker` request, instead of opening Blink's own
popup (a second window no Metal host would show). The renderer asks
through a mojo interface of ours, `blink.mojom.DashiPicker`
(`third_party/blink/public/mojom/choosers/dashi_picker.mojom`, patch
`0014`): `chrome_client_impl.cc` opens Blink's `DashiDateTimeChooser` or
`DashiColorChooser` (`html/forms/dashi_picker.cc`) in place of its own
when the `DashiShellPickers` feature is on, which the shell turns on
(`ENABLED_FEATURES` in `bridge/engine.ts`); a Chrome run without it keeps
Blink's popups. The browser side binds it through
`content::SetDashiPickerBinder` to `ShellPicker` in `dashi_shell_ui.cc`,
which shows the request and replies with the answer.

- The field's place is in the page's DIPs, as the other requests' are.
- `value` in the answer is written into the field as the person would
  pick it (`DidChooseValue`, so `input` and `change` fire): `2026-12-25`,
  `14:30`, `2026-12-25T14:30`, `2026-12`, `2026-W52`, or `#d14b3c` for a
  colour. An answer with no `value` (Escape, a click outside) leaves the
  field as it was. A value the field doesn't take is ignored by Blink.
- The shell draws each picker in Metal under the field, or above it when
  only that fits (`shell/Pickers.tsx`, `shell/ColourPicker.tsx`, the
  arithmetic in `state/pickers.ts`), as a request in front like a menu:
  a month of days for `date` (a day answers at once), with ISO week
  numbers and whole weeks for `week`, with hours and minutes under it for
  `datetime-local` (Done answers); the year's months for `month`; hours
  and minutes for `time` (minutes by the field's step when it is whole
  minutes). Days and months outside `min` and `max` can't be picked.
  Today (This week, This month, Now), Clear (an empty value) and Done sit
  at the foot. The picker takes the keyboard: the arrows move the day (↑ ↓
  a week), Page Up and Down a month (with ⇧ a year), Return answers,
  Escape and a press outside dismiss it. The colour picker has the area
  (saturation and brightness) and the hue strip, both dragged, drawn as SVG
  files (`shell/colour-images.ts`), the colour as HEX or RGB, typed, nine of
  Toasti's colours, and Done; no eyedropper, since the host can't read a
  pixel off the screen. For tests, `TOASTI_PICKER_ANSWER=<value>` (or
  `cancel`) makes the shell answer every picker at once, and the trace
  shows both.

## Files

Chrome's file dialogs ask the shell: an `<input type=file>` (one file,
several, or a folder), Save link as…, and a download that asks where to
save. `ShellUi` sets `ui::SelectFileDialog`'s factory to ours
(`dashi_file_chooser.cc`) while the shell is attached, so every
`SelectFileDialog::Create` makes a `ShellFileDialog`, which sends a
request and hears the answer; neither the desktop's dialog (GTK, the
portal) nor Chrome's Views one opens. Patch `0023` builds it.

| Message | Fields | Meaning |
|---|---|---|
| `request {type: "file"}` | `id`, `tab` (the tab shown in the asking window; 0 for none, and the shell shows it over whatever is shown), `kind` (`open`, `openMulti`, `folder`, `save`), `title` (Chrome's; empty for none), `path` (where it opens, or the name or whole path a save suggests; empty for none), `accept` (`{extensions, description?}`: the file types it takes, extensions without a dot; empty for any), `allFiles` (whether any file may be picked anyway) | Answered with `answer {id, paths}`: absolute paths, no `..`, one unless `openMulti`. An answer with no `paths`, or an empty list, cancels; so does a dismissal. A save named without an extension takes Chrome's default one when it gives one (a download gives none, and keeps the name as typed). Cancelling an `<input type=file>` keeps the files it had, as Chrome does. |

The shell draws it with the chooser Settings › Downloads and Load
unpacked use (`shell/FolderPicker.tsx`, listing with `state/folders.ts`):
the folder's folders, then its files of the accepted types (an "All files"
pill shows the rest when `allFiles`), Up and Home, and Open, Save (with a
name field, the suggested name filled in) or Use this folder. It opens on
`path`'s folder, or home. A save with more than one type (Save Page As:
"HTML only", "Single file", "Complete") takes the type from the extension
typed (`.html` the first type that takes it, `.mhtml` one file); the type
Chrome offered stays when it takes the extension too, or none does. For tests the FIFO's `{"answer": {"id", "paths"}}`
answers it (`shell/trace-actions.ts`).

On macOS the request is the same, sent by `chrome/browser/toasti/files_mac.cc`,
and the answer comes from the system's own panel, which the Metal host opens
(`bridge/mac-files.ts`). macOS lets Toasti read what is picked there without
asking about Documents or Desktop. What differs:

- The panel shows every file. `accept` is not applied yet, since the host's
  panel takes no file types, and a page has to check what it gets anyway.
- One panel is open at a time. A page asking for another gets a cancel.
- After a folder, the shell asks whether the page may read all of it.
  Chromium's own question needs a Chrome window, so the engine lists the
  folder without it.
- A panel stays open when its page goes away. What is picked then goes nowhere.

## Passkeys

Signing in with a passkey or a security key, and making one, is a dialog of
Chrome's with many steps: the ways there are, a code for a phone, a key to
touch, its PIN, the account. On macOS Toasti's tabs have no Chrome window to
hold it, so a page that asked waited forever. There
`AuthenticatorRequestDialogViewController::Create` gives the shell's instead
(`passkeys_mac.cc`, patch `mac/0008`). It makes Chrome's own view of each step
without showing it, reads what that says (`passkey_step_mac.cc`), and the
shell draws it (`shell/PasskeySheet.tsx`). Chrome still runs the request and
decides every step.

| Message | Fields | |
| --- | --- | --- |
| `request {type: "passkey"}` | `id`, `tab`, `step`, `title`, `text`, `error`, `hint`, `notes`, `busy` (Chrome waits for the phone or the key), and what the step has: `accept` (`{label, enabled}`), `cancel` and `other` (labels; `other` goes to every way there is), `choices` (`{index, name, detail}`: ways or accounts), `account` (`{name, detail}`: the one it is about), `pin` (`{min, isNew}`), `phone` and `key` (`{title, text}`: what to do with each), `code` (`{size, cells}`: a QR code's squares, row after row, `1` dark) | The next step comes with the same `id`, in its place. `dismiss` when the request ends. |

| Command | Fields | |
| --- | --- | --- |
| `answer` | `id`, `step`, and `accept: true` (with `pin` when the step asks for one), `pick` (a choice's `index`) or `other: true` | Goes on. One for a step that has passed does nothing. |
| `answer` | `id` | Calls it off: the page hears `NotAllowedError`. |

The code is a secret between the Mac and the phone, so it is sent as squares
and never written down as an image.

A phone is found over Bluetooth. Chrome leaves phones out unless the app that
started it says why it wants Bluetooth (`NSBluetoothAlwaysUsageDescription`,
`scripts/package-mac-app`), and macOS asks the person the first time. Chrome
asks macOS which app that is, and macOS has none to name: the Metal host takes
Toasti's place in the Dock from the Bun process that started both. So the patch
finds the app by where that process runs from (`process_info_mac.mm`). Started
from a terminal, the terminal is that app, so `bun dev` shows security keys
only. Only a packaged Toasti shows whether this works: open one, ask for a
passkey on any page, and its sheet has a code to scan.

Not there: passkeys kept in this Mac's iCloud Keychain, which need Apple's
`com.apple.developer.web-browser.public-key-credential` entitlement (an iPhone's
work through the code), and passkeys kept in Toasti behind Touch ID, which need
a keychain access group and its provisioning profile.

## Memory Saver

Toasti sets Chromium's browser-wide Memory Saver default to enabled in
`PostProfileInit`, only for the initial regular profile with the bridge.
A managed setting or an explicit user value wins. The default balanced
mode in Chromium 158 checks for discard after four hours in the background,
excluding time asleep. Chromium decides which tabs are eligible and reloads
a discarded tab on activation. This is separate from muting restored tabs.

A tab that sleeps keeps its id and its DevTools target: the shell turns on
Chrome's `WebContentsDiscard` (`ENABLED_FEATURES`), with which discarding
frees the page's memory but keeps its `WebContents`, as Chrome on Android
does. Without it a discarded tab would come back as a new tab at the end
of the list. The command bar's "Put the other tab to sleep" sends `sleep`
for the tabs of the Space that aren't shown, playing or asleep.

## When Chrome stops

Chrome quitting cleanly (exit code 0, e.g. Ctrl+Shift+Q) closes the shell.
Any other exit (a crash, a signal) leaves the window up: the page area
says "Toasti's engine stopped" and offers Restart, which starts Chrome
again on the same sockets with `--restore-last-session` (`Engine.restart`).
The page's embed reconnects by itself (mirin's embed reconnects whenever
its producer goes away), and the new Chrome connects to the bridge again.
Tab ids are `SessionID`s, new in every Chrome process, so the shell's
tabs are replaced by the restored ones.

### Software compositing

The default stays GBM and dmabufs. Without a readable and writable render
node the dashi platform requests software compositing. Chromium can also
fall back after GPU failures. To request it explicitly run
`bin/toasti -- --disable-gpu`. A virtual device that opens successfully
but cannot share its GPU buffers with Metal may need this switch.

Software viz uses the same embed socket, input, resize and acknowledgement
path. `DashiCanvas` alternates two read-only-to-the-host shared buffers,
copying forward unchanged pixels before viz repaints the damaged area.
The embed fourcc `SHM1` identifies tightly packed premultiplied BGRA bytes.
This needs a mirin Metal host that understands `SHM1`. The host still needs
a renderer of its own. Disabling GPU compositing in Chromium does not
disable the desktop's GPU.

Run `tools/check-software-embed` against a built Dev chrome or set
`CHROMIUM_OUT` to a different output directory. It acts as the host for
a local page, checks alternating colors, preserved background pixels, fd
reuse and resize, both forced and with a missing render node.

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

## Split view and Glance

Two to four pages show at once (a split), or a link opens in a card over
the page (a Glance). Both use one mechanism: **each page the shell shows
is its own Chrome window, and each window is its own `<Embed>`**.

- **Why windows.** The dashi Ozone platform gives every window its own
  socket and compositor (`DashiWindowManager::SocketPathFor`: the first
  window's is `--dashi-embed-socket`, the n-th widget's that path with
  `-<n>` after it), and mirin already draws any number of `embed` nodes in
  one Metal window, each kept by its `id` (`embed/linux.rs`). A window's
  size is its embed's: the host's `configure` resizes it, so the rectangle
  is the shell's to set and Chrome never needs it. Chrome's own split view
  (two `WebContents` in one window, laid out by Views) would need its Views
  layout patched, couldn't place panes freely, and stops at two.
- **Roles.** The window the shell has always shown is the **main** window:
  it holds every tab that isn't shown elsewhere, and its active tab is the
  first pane. A **pane** window holds one tab, shown beside it; a
  **glance** window holds one tab, shown over the page. The bridge makes
  pane and glance windows itself, as normal windows with Chrome's Views UI
  hidden like the main one, and remembers their role; it doesn't adopt them
  (see "One window"). A pane or glance window closes when its tab leaves or
  closes, and isn't kept in Chrome's session: after a restart its tab is
  back in the main window.
- **What the shell hears.** `tabs` carries `windows`: `{id, role, socket,
  focused}` for each window, so the shell knows which embed shows which
  tab (each window's `active` tab) and where to connect.
- **The keyboard.** Whichever pane's embed the person last pressed has the
  keys (mirin's embed focus), and mirin tells that window's producer
  `focus`, which activates the window in Chrome (`DashiWindow::SetActive`).
  Chrome's last active window is the `focused` one in `windows`
  (`BrowserCollectionObserver::OnBrowserActivated` sends the tabs again),
  so the address and the command bar can follow the pane with the keys.
  New pane and glance windows show inactive: the keys stay where the
  person is until they press. ❖⌥→ and ❖⌥← (Ctrl+Alt+→ and ← on Linux and
  Windows) move the keys to the next or previous page shown (the page
  area's, its panes, then a Glance, round), and the command bar offers
  "Focus “…”" for each other page (`focusPane {tab | by}`,
  `state/panes.ts`: `pagesOf`, `keyedPage`, `paneToFocus`). The shell
  sets `paneFocus {tab, n}`, and the page area calls `focus()` on that
  page's `<Embed>` ref (mirin's `EmbedHandle`, a host that says
  `embedFocus`, mirin #105): mirin tells the other embeds they lost the
  keys and this one's producer `focus`, as a press does, and Chrome then
  reports that window `focused`. Chrome gets no command of its own.
- **Where new tabs go.** A tab the shell opens (`go` without `tab`) opens
  in the main window even when a pane has the keys.
- **Commands.**
  - `pane` (`tab`) moves `tab` into a new pane window (Chrome's
    `DetachTabAtForInsertion` into a new `Browser`), or turns a glance into a
    pane.
  - `unpane` (`tab`, `activate`) moves `tab` back into the main window, at
    the end, and shows it there with `activate`; its pane or glance window
    closes.
  - `glance` (`url`, `tab`) opens `url` in a new glance window, with `tab`
    as its opener (referrer and `window.opener`'s site, as a link click).
  - Closing a pane or a glance is `close` on its tab, or `unpane` to keep
    it as a tab. Swapping panes and their rectangles are the shell's alone
    (below): nothing in Chrome changes.
- **⌥-click.** Chrome opens a link in its split view on Ctrl+⌥-click
  (`kNavigationPolicySplitView`, `WindowOpenDisposition::kNewSplitView`):
  it adds the tab beside the active one and makes a split of the two
  (`TabStripModel::AddToNewSplit`). The bridge watches for splits
  (`TabStripModelObserver::OnSplitTabChanged`, `kAdded`), undoes each
  (`RemoveSplit`), and moves the new tab into a glance window. Patch `0015`
  makes ⌥-click alone ask for that disposition too (Blink's
  `NavigationPolicyFromEventModifiers`, behind the feature
  `DashiAltClickGlance` the shell turns on), where Chrome would download
  the link. Toasti's link menu offers Open in Glance and Open in split.
- **A Glance's way out.** Closed: `close`. Kept as a tab: `unpane` with
  `activate`. Made a split pane: `pane` (the window just changes role, and
  the shell moves its embed from over the page to beside it).

A tab whose window is a pane or a glance carries `pane` (`{role, socket,
focused}`), and `state/panes.ts` reads a Space's panes and Glance from its
tabs.

**The layout is the shell's** (`state/split.ts`). Each Space with panes
keeps a `split`: a tree of rows and columns whose leaves are its pages,
`MAIN` (the page area's tab, whichever the main window shows) and each
pane's tab id, each part a share of its row or column. Chrome knows none
of it.

- **New panes.** As Chrome reports panes (`engineTabs`, `refitSplits`),
  pages that went are taken out (a row or column of one closes up), and
  each new page splits the roomiest one, across a wide one and under a
  tall one: two side by side, a third under the second (the mockup's
  "one wide pane beside two stacked ones"), a fourth under the first.
- **Rectangles.** `layoutRects(layout, width, height, gap)` gives each
  page's rectangle in the page area (whole pixels), and `layoutHandles`
  the handles between parts, each `{x, y, width, height, path, index, dir,
  span}`; the page area (`shell/Page.tsx`) places each page's embed there,
  with rounded corners and 8 px gaps. `shell/Split.tsx` draws the rest (the
  `Split` and `SplitLight` boards): the page with the keys has a ring in the
  accent and a small toolbar at its top right (swap with the next pane,
  give it the whole page or back to the split, close it); each handle is a
  bar in its gap that resizes by drag, and by the arrows along it once Tab
  has reached it (⇧ for a bigger step; a screen reader's increment and
  decrement too).
- **Actions.** `resizeSplit {path, index, by}` moves a handle (`by` is a
  share: a drag's pixels over the handle's `span`; no part below 12%; the
  command bar stays open through a drag). `swapPages {a, b}` exchanges any
  two pages' places. `wholePage {page}` gives one page the whole page area
  (the others' embeds are put away, their windows kept), and `{page: null}`
  brings the split back; moving the keys to another page (`focusPane`)
  brings that one into view. The command bar offers "Swap with the next
  pane", "Give this pane the whole page" or "Back to the split", and
  "Unsplit", for the page with the keys; with `TOASTI_TRACE=1`, "Debug:
  widen the first pane".
- **The session.** The session file keeps each Space's split with its
  panes named by address (`splits` in `session.json`). Chrome keeps no pane
  windows across a restart, so at start the shell matches them to the
  restored tabs of that Space (`restoredSplits`), sends `pane` for each, and
  holds the layout (`splitsWaiting`) until Chrome shows them all as panes;
  one whose tab is gone is dropped.
- **The Glance.** Its card is the shell's too: `glanceRect(width,
  height)`, centred, at most 800 wide, with room for a column of buttons
  beside it and its keys under it (the mockup's "Glance"). `shell/Glance.tsx`
  draws the rest: the page under it dimmed (a press there closes the
  Glance), the buttons beside the card (close, open as a tab in the
  accent, open in split while a pane can still be added) and the keys
  under it. Escape closes it and ❖↩ (Ctrl+↩ on Linux and Windows) keeps it
  as a tab (`keyAction`); while a Glance shows, both skip every page
  (`glancePassKeys`), so they work whichever page has the keyboard. The
  link menu has "Open in Glance" and "Open in split" (`dashi_shell_ui.cc`,
  `ContextMenu`), and ⌥-click opens a Glance.

**The sidebar and the address.** A split is one row in the sidebar, at
the shown tab's place: the page with the keys shows its title, the others
their favicons (a press gives one the keys); panes and a Glance have no
rows of their own. Showing a pane's tab (the command bar, ❖1–9) gives it
the keys instead. The address, the page's buttons and an address typed in
the command bar follow the page with the keys (`keyedTab`): `go`, `back`,
`forward`, `reload` and `stop` name its tab.

**Ways in.** "Split view with…" (❖\, the command bar) lists the Space's
other tabs and puts the one picked beside the page; the tab menu has
"Split with ›" (the Space's tabs, the shown page first: picking it puts the
right-clicked tab beside the page, picking another shows the right-clicked
tab with that one beside it; on the shown page while there is room for one
more), "Open in split" on another tab while a split is up, "Split these N"
for 2 to 4 selected tabs, "Remove from split" on a pane and "Unsplit" on the
shown tab;
a tab dragged from the sidebar onto the page opens in split view (the
page's right half says so while it is over it). With a Glance the command
bar has "Close Glance", "Keep Glance as a tab" and "Show Glance beside the
page"; with `TOASTI_TRACE=1`, "Debug: glance at this page".

**Tried on real pages** (2026-12-14, a throwaway profile, `TOASTI_TRACE=1`
with `TOASTI_ACTIONS`, `shell/trace-actions.ts`, whose `{"sim":{…}}` lines
are mirin's simulated input: `{"kind":"down","x":700,"y":400}` and
`{"kind":"up"}` press the page, `{"kind":"key","keystroke":"ctrl-shift-o"}`
types a key where the keyboard is, and the shell logs `key heard …` with
what it did): splitting, resizing,
swapping, a page given the whole page and back, the keys moving between
pages (Chrome reports each window `focused` in turn), a restart bringing
the split back, and an extension's popup as a Glance all work. "Show
Glance beside the page" (`pane` on a glance's tab) changes only the
window's role in `Panes::Pane`, which no tab strip hears of, so the bridge
sends the tabs after every `pane` itself.

**On the stub** (`bin/toasti --stub`, no Chrome), the shell does what
Chrome would with its own tabs (`stubPanes`, `stubFocus`), so the split and
the Glance can be seen and tried without Chrome.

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

## Now playing

Each tab's `content::MediaSession` is watched (`MediaSessionObserver`, in
the bridge's `TabWatcher`), and Chrome sends `media` for the tab when it
changes:

- `state`: `none` (no session, or it ended), `playing` or `paused`.
- `title`, `artist`, `album`: the page's Media Session metadata. Without
  it Chrome gives the page's title as `title`. The shell shows the site
  when `artist` is empty.
- `artwork`: the session's artwork, picked at about 128 px (at least 48)
  by `MediaImageManager`, scaled to fit 128 px and sent as a
  `data:image/png;base64,…` URL, like a favicon, which the shell writes to a
  file its `<Image>` draws (`favicon-files.ts`). Empty when there's none.
- `actions`: what the page takes, among `play`, `pause`,
  `previousTrack`, `nextTrack`, `seekBackward`, `seekForward` and
  `enterPictureInPicture`. Chrome lists play and pause for any media.
- `video`: whether it plays video. `pip`: whether it is in Picture in
  Picture.

The shell (`state/now-playing.ts`, `shell/NowPlaying.tsx`) shows a row at
the bottom of the sidebar for any tab that plays and isn't the one in front,
in any Space: the most recent, with "N more" listing the others (two rows,
then they scroll). The row opens into a card with the artwork, the title
(two lines), the site, play/pause, previous and next when the page offers
them, mute, and "Go to tab"; the card folds back to its row before the tabs
would keep less than three rows. A paused source stays 10 minutes; a closed
tab goes at once. With the sidebar hidden, a pill shows for 6 s when
something starts playing or its title changes, once the sidebar has slid
away; a peek puts it away. A tab that plays without a session (`audible`
alone) shows with the mute button instead of play/pause.

The card offers no Picture in Picture: Chrome's PiP window isn't drawn
under Toasti yet (Document PiP is off, `docs/decisions.md`), and the
disabled button it had is gone until it is (the design picks of 2026-12-11).

## Settings from Chrome

What Settings keeps in Chrome's own prefs, sent whole by Chrome and changed
by commands. The shell holds it in `state/chrome-settings.ts` (from
`bridge/chrome-settings.ts`'s `useChromeSettings`) and hands it to the
Settings page as `chrome` in its context; each part is offered only when
the Chrome's `hello` lists its feature (`sites`, `sitePatterns`,
`languages`, `downloadAsk`).

- **Sites** (`sites`, `dashi_site.cc`). `sites` asks; Chrome answers with
  `sites`: one `{site, cookies, bytes, entries, permissions}` for each
  site (registrable domain) that keeps data (`BrowsingDataModel` from
  disk, counted as in "Site controls") or has rules of its own.
  `permissions` lists those rules, `{kind, setting, pattern, options}` (the
  kinds, settings and `options` as in "Site controls"; `pattern` is the
  rule's, such as `https://example.com:443`): only the person's own, not a policy's, an
  extension's or Chrome's defaults. `forgetSite` (`site`) does what
  Chrome's "Delete data and permissions" does: the site's own rules go
  back to the default, its embargoes end, its cookies and data are
  deleted; Chrome then answers with `sites` again. A `site` must be a
  bare host (as in `https://<site>/`).
- **Languages** (`dashi_languages.cc`). Chrome sends `languages` at start
  and on each change: `languages` (the order pages are asked for, as
  `navigator.languages` and `Accept-Language` give them), `forced` (a
  policy's, first and fixed), `spellCheck` (on or off),
  `spellCheckManaged`, `spellCheckLanguages` (the dictionaries in use),
  and, in the first message only, `available`: every language Chrome
  offers, `{code, name, native, spellCheck}` (`spellCheck`: it has a
  dictionary). `languages` (`languages`: codes, in order, at most 64, none
  twice) sets the order; codes Chrome doesn't offer are dropped, and
  dictionaries of languages no longer listed are turned off.
  `spellCheck` (`on`, and optionally `languages`) turns spell check on or
  off and picks its dictionaries (among the listed languages that have
  one); a policy's value stays.
- **Downloads.** `downloadFolder` also carries `ask` (Chrome asks where to
  save each file) and `askManaged`; `downloadAsk` (`on`) sets it, unless a
  policy does. It asks in the shell's own chooser (see "Files").

Settings draws them (`state/settings-page.ts`): **Sites** lists each site,
the ones keeping most first, with what it keeps in words (cookies, size,
each permission of its own and its setting), a search, and Forget…, which
asks once more ("Yes, forget") before `forgetSite`; the list is asked for
each time the section shows. With a Chrome that lists `sitePatterns`, each
of a site's rules is a row of its own under the site (its icon, its name,
"Every page of …" for a `[*.]` pattern), with the site controls' chip
(`shell/SiteControls.tsx`'s `PermissionChip` and `PermissionChoices`, the
Settings control `permission`): its choices are the rule's `options` and
Default, and a choice sends `sitePermission` with the rule's `pattern`.
Without it the site's line names them, read-only, and they change from
that site's controls.
**Languages** lists the order with up, down and remove (a policy's shown as
Managed, the last one kept), "Add…" with a search over `available`, spell
check's switch and one switch per dictionary; **Downloads** has "Ask where to
save each file". A policy's value shows as Managed. The stub stands in with
its own (`state/stub-chrome-settings.ts`).

## Printing

The engine half of the print sheet (`chromium/ui-bridge/dashi_print.cc`,
`state/print.ts`, `bridge/print.ts`'s `usePrint`). There is no sheet yet,
and Chrome's own print preview is WebUI the shell can't show, so printing
is off: `chrome_browser_main_extra_parts_dashi.cc` sets
`printing.enabled` to false in each profile (unless a policy manages it).
What a person sees today, on the dashi platform: Ctrl+P (❖P) does
nothing, with no preview and no message, since `IDC_PRINT` is disabled;
a page's `window.print()` returns at once and the page carries on; the
page menu has no Print. Only the debug hook below prints. Each command
goes only to a Chrome whose `hello` lists `print`. Sizes are in microns.

- **`printers`** asks; Chrome answers `printers`: `printers`, one
  `{name, displayName, description, default}` each (CUPS', from Chrome's
  print backend), and `default` (a name, or empty). With CUPS missing or no
  printers set up, the list is empty. "Save as PDF" is always there, as the
  printer `pdf`, and isn't listed.
- **`printerOptions`** (`printer`) asks what it can do; Chrome answers
  `printerOptions`: `printer` and `options`: `copiesMax`, `collate`
  `{capable, default}`, `color` `{changeable, default}`, `duplex`
  `{modes, default}` (`simplex`, `long`, `short`), `papers` (`{name,
  vendor, width, height, printable: {left, top, width, height}}`), `paper`
  (the default's `vendor`), `dpis` and `dpi` (`{x, y}`); or `error`
  instead of `options` when Chrome can't ask it. `pdf`'s papers are A4,
  Letter, Legal, A3, A5 and Tabloid, the locale's first.
- **`printPreview`** (`tab`, `request`, `paper: {width, height}`
  portrait, and optionally `landscape`, `margins`: `default` (about 1 cm),
  `none` or `{top, right, bottom, left}`, `scale` (10–200 %),
  `backgrounds`, `headerFooter`, `pages` (`1-3, 5`), `color`, `width`: a
  page's width in pixels, 50–1200, 300 by default) lays the tab out as
  DevTools' `Page.printToPDF` does, then rasterizes the PDF in Chrome's
  sandboxed printing service. Chrome answers `printPreview`: `tab`,
  `request`, `pageCount` and `pages`, a PNG data URL each (the first 200),
  about `width` pixels wide; or `error` (Chrome's words: "Page range
  exceeds page count"). Chrome lays out one page at a time: a request made
  meanwhile waits, and only the newest is answered.
- **`print`** (`tab`, `request`, `printer`, and optionally `copies`,
  `collate`, `color`, `duplex`, `paper` (a `vendor`), `dpi`; for `pdf`,
  `path`: absolute, ending in `.pdf`) prints that tab's last preview, as
  it was laid out, with what the printer takes of the rest (its defaults
  otherwise), as print preview's own Print button does
  (`PrintForPrintPreview`); `pdf` writes the PDF to `path`. Chrome answers
  `printed`: `tab`, `request`, `printer`, and `error` when it didn't
  (`noPreview`, `unavailable`, `writeFailed`, or Chrome's words). On Linux,
  Chrome hands the job to the printer through GTK's print backend.
- **The debug hook.** With `TOASTI_TRACE=1` and `TOASTI_DEBUG_PRINT` set to
  a printer's name or an absolute `.pdf` path, the command bar offers
  "Debug: print this page to …": the shown page on that printer's default
  paper, laid out, then printed or saved; the trace shows each step
  (lines over 4000 bytes, such as previews, are cut).

## Not yet

- **Other popups.** Autofill, and Chrome's own bubbles
  (save password, translate), aren't asked of the shell yet.
- **The NTP and the omnibox.** Chrome's location bar is hidden;
  its suggestions will come over the bridge later.
- **Chrome's Views UI.** Hiding its parts is the first step. The real swap gives
  Chrome a `BrowserWindow` with no Views chrome at all.
