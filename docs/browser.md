# The browser's UI

What `packages/browser/` draws and which file does it. Paths are under
`packages/browser/src/`; `scripts/` and `assets/` are in `packages/browser/`, and
`docs/` and `chromium/` at the root.
Change a feature and its lines here together.

The UI is the Metal one (React on `@mirinjs/metal`), with a Bun host and a
Worker (decision 3: it lives here). It started as the M2 shell from the plan's
mockups on stub data.

## Running it

- `bun packages/browser/src/main.tsx [--dark | --light] [--chrome [url]]`
  (`bun install` there first).
- `--chrome` runs real pages in `chrome` through the bridge (Linux).
- Light or dark follows the desktop unless `--dark` or `--light` keeps one. The
  command bar's "Theme: …" switches it.

## Window and sidebar

- Window controls come from the platform (`useWindowChrome`), never drawn by us.
- They follow the sidebar's first row where the platform can place them (Dashi's
  dashi-chrome-v1 v6: `shell/lights.ts`, `shell/window-lights.ts`), and the
  sidebar moves to them where it can't.
- A peek stays out while the pointer is on them (`shell/peek-hold.ts`).
- The theme, the glass and the sidebar's pinning, side (left or right) and width
  (its edge drags: `shell/SidebarGrip.tsx`) are kept in a settings file
  (`docs/settings.md`).
- What the sidebar cuts shows whole in a card beside it while the pointer rests
  there (`shell/HoverCard.tsx`).
- The Library button at the sidebar's foot opens Bookmarks, History and
  Downloads, ringed while a download runs.
- What plays in other tabs shows as a row at the sidebar's foot that opens into a
  card, or a pill with the sidebar hidden, from Chrome's media sessions
  (`shell/NowPlaying.tsx`, `docs/bridge.md`, "Now playing").
- A sleeping tab's row is dimmed, with a moon.
- Zen mode shows only the page, the address coming back as a pill at the window's
  top edge, and Escape leaves it (`shell/Zen.tsx`).
- The native Mac menu bar lives in `shell/mac-menu.ts`.

## Address

- The page's address is edited in the command bar: the sidebar's address pill or
  ❖L opens it on the address, all selected.
- The pill's copy-link button copies it without trackers, through the host's
  clipboard (`shell/clipboard.ts`, `state/clean-link.ts`).
- A web page's address opens the site controls from its sliders, and shows a zoom
  badge (`shell/SiteControls.tsx`).

## Look

- The sidebar's colour and glass are a theme, any colour or a gradient of up to
  three, its words kept readable on any backdrop (`themes.ts`, `gradient.ts`,
  `glass.ts`, `docs/research-glass.md`).
- They are customized in one panel (`shell/GlassPanel.tsx`) from the Space menu at
  the bottom, the command bar or Settings. Settings sets the browser defaults.
- Toasti's own pages use white in Light and true black in Dark.
- New profiles use neutral Pepper.
- A Space can override the accent and sidebar glass independently
  (`state/space-appearance.ts`, `shell/SpaceColours.tsx`).
- Space icons use `SPACE_PALETTE` (`palette.ts`). Keep yellow out of both palettes.
- Space and folder icons share the searchable grid in `shell/IconGrid.tsx`.
- Use bare Phosphor icons, regular at rest and filled when selected
  (`shell/icons.tsx`, vendored by `scripts/phosphor.ts`), and pills and circles for
  controls.
- Pages show their own favicons (Chrome's, written to files `<Image>` draws:
  `favicon-files.ts`; the stub's are the canvas's marks, `shell/marks.ts`), or the
  globe.
- Mac controls and body text use the system UI family, with Bricolage Grotesque for
  display headings. Other platforms keep Bricolage throughout. The font ships with
  its OFL in `assets/fonts/` and is registered at startup (`main.tsx`).

## Spaces

- Spaces hold tabs, pinned tabs and folders, with an icon and a colour
  (`state/spaces.ts`, `docs/settings.md`, "Spaces"; icons in
  `state/space-icons.ts`).
- They are switched, made, edited and moved between from the Spaces track, the tab
  menu, the command bar and ⌃1–9, ⌃⇧N, ⌃⇧M.
- The track is one pill of icons (`shell/SpacesRow.tsx`). It, what it opens and the
  command bar wear the Space's colour (`shell/launcher.ts`).
- All Spaces and the New Space sheet with its icon grid are
  `shell/SpaceOverlays.tsx` and `shell/SpaceSheet.tsx`.

## Toasti's own pages

Tabs the shell owns, drawn by Metal in the page's place and never sent to Chrome
(`state/internal.ts`). Their shared parts are in `shell/page-parts.tsx`.

| Page | Opens with | What it is | Files |
| --- | --- | --- | --- |
| `toasti:newtab` | ❖T, the + row | the new tab page, with the command bar over it | `shell/NewTabPage.tsx` |
| `toasti:settings` | ❖, | Settings | `shell/SettingsPage.tsx` |
| `toasti:history` | ❖Y | History | `shell/HistoryPage.tsx` |
| `toasti:downloads` | ❖J | Downloads | `shell/DownloadsPage.tsx` |
| `toasti:about` | | About | `shell/AboutPage.tsx` |
| `toasti:library` | ❖⇧O | Chrome's bookmarks and reading list | `shell/LibraryPage.tsx`, `shell/LibraryMenus.tsx`, `state/library-page.ts` |
| `toasti:extensions` | | Chrome's extensions | `shell/ExtensionsPage.tsx`, `shell/ExtensionMenus.tsx`, `state/extensions-page.ts` |

- **Library** shows bookmarks by folder, as cards or rows (kept), reordered by drag
  inside a folder. ❖D's "Bookmarked" card sends you there. Chrome's reading list is
  its "Read later" (also in the Library button's menu, a link's menu and the command
  bar).
- **Extensions** are cards with their switch, site access, pin (the pinned ones'
  buttons show in the sidebar) and developer mode's "Load unpacked…" and
  "Install from a file…".

## Under the address

- **Pinned extensions** are a row of bare icons (`shell/ExtensionRow.tsx`). A press runs
  one on the shown page, and its icon stays lit while its popup is open (macOS). A right
  click opens its menu: its options, where it may run, unpin, and the Extensions page. A
  drag moves it (`shell/order-drag.ts`). Past what a line holds, a `+N` opens the rest.
  With none pinned there is no row.
- **Favorites** are squircle tiles (`shell/Favorites.tsx`, `shell/Squircle.tsx`), four to
  a row and two rows at most; the last tile is then a `+N` that opens the rest under them.
  Each keeps a tab of its own wherever it goes (`state/favorites.ts`).

## First run and import

- With no settings file, first run asks for a search engine (none pre-picked) and
  light or dark (`shell/Welcome.tsx`, `docs/settings.md`).
- Spaces, pinned tabs, folders and Favorites come in from Arc, the Chromium family,
  Firefox and Zen through "Bring your things along" (`import/`, `state/import.ts`,
  `shell/ImportSheet.tsx`, `docs/import.md`). Their bookmarks and history go into
  Chrome's own, and the sheet says how much of them came in (`state/import-result.ts`).

## What comes from Chrome

- Bookmarks and extensions reach the shell whole after each change
  (`state/bookmarks.ts`, `state/extensions.ts`, `state/library.ts`;
  `docs/bridge.md`, "Bookmarks" and "Extensions"). The stub has its own,
  `state/stub-bookmarks.ts`. On macOS bookmarks and history come over the engine's
  pipe (`bridge/mac-library.ts`), and so do extensions ("Extensions on the Mac").
- Adding an extension (the Web Store, a `.crx`) asks in the request dialog
  (`shell/ExtensionSheet.tsx`, `chromium/ui-bridge/dashi_extension_prompt.cc`).
- Settings › Sites (with Forget and each rule's chip), Languages (order and spell
  check) and Downloads' "ask where to save" (`state/chrome-settings.ts`;
  `docs/bridge.md`, "Settings from Chrome"). The stub's own is
  `state/stub-chrome-settings.ts`. The site controls' "All site settings" opens
  Sites.
- Printers, print previews as images and printing, with no sheet yet but a debug
  hook (`state/print.ts`, `bridge/print.ts`; `docs/bridge.md`, "Printing").
- Date, time and colour fields open Toasti's own pickers, drawn under the field
  (`shell/Pickers.tsx`, `shell/ColourPicker.tsx`).
- Chrome's file dialogs (a file field, Save link as…, asking where to save) open the
  shell's own chooser (`shell/FolderPicker.tsx`; `docs/bridge.md`, "Files"). On macOS a
  file field opens the system's panel, and a folder is confirmed before the page reads it.

## Extensions on the Mac

Toasti's tabs there belong to no Chrome window (`Browser`), which Chrome's extension code
often insists on: its install question had no window to be a sheet on, and finishing an
install opened a Chromium window. So the engine has one window of its own for extensions
(`chromium/mac-native/chrome/browser/toasti/extension_window_mac.cc`), and
`chromium/patches/mac/0007-extensions.patch` sends Chrome's questions, tabs, windows and
sign-in pages to it.

- The shell asks before one is added, asks for more or is removed
  (`extension_prompts_mac.cc`, `shell/ExtensionSheet.tsx`). One added is pinned, and a
  card says so (`shell/ExtensionAdded.tsx`).
- Its popup is a bubble beside its button in the sidebar (`extension_popup_mac.cc`,
  `shell/ExtensionPopup.tsx`; `docs/bridge.md`, "The popup on macOS"). A sidebar that is
  peeking out stays out while the popup is open.
- `chrome.tabs` and `chrome.windows` see every open tab, in the order they were opened, in
  one window. A window an extension opens is a tab, and so are its options and sign-in pages;
  a tab it moves to a window of its own is shown, and stays where it is.
- An extension reaches its Mac app (1Password's, for one) through the file that app left for
  Chrome, when Toasti has none of its own (`chromium/patches/mac/0009-native-apps.patch`). The
  app may still ask who is calling: 1Password answers Toasti once it is added in 1Password ›
  Settings › Browser, and until it is connected its button opens its welcome page, not a popup.
  It looks for the app that started the engine, so Toasti's main process registers itself with
  macOS, out of the Dock (`src/mac-process.ts`).
- Their context menu items show in a page's menu and hear their clicks.
- Not there yet: keyboard shortcuts (`chrome.commands`), side panels, a menu inside a popup,
  `action.openPopup()`, badges, private windows, and `identity.getAuthToken` (it needs a
  Google account in the browser, which Toasti has none of).

## Passkeys on the Mac

A page that asks for a passkey or a security key gets one sheet over it, whose steps are
Chrome's (`shell/PasskeySheet.tsx`; `docs/bridge.md`, "Passkeys"): the code a phone scans,
a security key's touch and PIN, the account to use. Escape or Cancel ends it. Passkeys on this
Mac itself (iCloud Keychain, Touch ID) aren't offered yet: both need Apple's leave.

## Split view and Glance

`docs/bridge.md`, "Split view and Glance".

- Two to four pages show side by side in split view, each Chrome's window in its own
  embed, laid out by the shell (`state/split.ts`, `state/panes.ts`). It is drawn with
  the pane with the keys ringed, its toolbar, handles and one sidebar row
  (`shell/Split.tsx`).
- A link opens in a Glance, a card over the dimmed page with its buttons and keys
  (`shell/Glance.tsx`).

## Menus and popups

- The page's, a link's and an image's menus are Chrome's own model's rows, in
  Toasti's words and icons where it has them: spelling first, Undo, a video's checks,
  a frame's and a PDF's rows, submenus, the keys that work, searching with the
  person's engine (`state/menus.ts`).
- Each is placed from the embed it came from and ended when that page goes, one popup
  at a time with the shell's own (`state/popups.ts`).
- Every popup, the shell's too, is placed by one function that flips, slides and
  scrolls to stay in the window (`state/place.ts`, `shell/placed.tsx`).
- Every menu and list, the shell's too, takes the keys and the pointer through one
  controller, its submenus beside their rows (`state/menu-keys.ts`,
  `shell/menu-hands.tsx`).
- A row chooses on a release over it, the right button held from the press that opened
  the menu. A right press outside a menu closes it and opens the next one there, page
  or shell, in one press, through mirin's `pressOnRelease` and `passRightPress`
  (`shell/presses.ts`).
- The menus of a tab, the sidebar's empty places and the address
  (`shell/SpaceOverlays.tsx`) are right clicks, like the page's. On macOS they are
  the system's menus (`docs/bridge.md`, "macOS").
