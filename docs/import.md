# Import from another browser

"Bring your things along": Toasti reads another browser's files on this
computer and adds what it can hold today. Nothing leaves the computer, and
nothing of the other browser's is written: its SQLite files are copied
(with their write-ahead log) into a private temporary folder, read there
and deleted, because a running browser locks them.

Code: `packages/browser/src/import/` (the readers, pure: files in, one
shape out, `types.ts`), `src/import/find.ts` (which browsers and profiles
are here), `src/import/profile.ts` (reads the one picked), and
`src/state/import.ts` (into Toasti's state, with one undo). Tests:
`test/import.test.ts`, on made-up fixtures (`test/fixtures/import/`).

## Finding them

`findBrowsers` looks only at folder names and whether a file is there;
nothing inside a file is read until the person picks a browser.

| Browser | Linux | macOS | Windows |
| --- | --- | --- | --- |
| Chrome | `~/.config/google-chrome`, Flatpak | `~/Library/Application Support/Google/Chrome` | `%LOCALAPPDATA%\Google\Chrome\User Data` |
| Chromium | `~/.config/chromium`, Flatpak, Snap | `…/Chromium` | `%LOCALAPPDATA%\Chromium\User Data` |
| Brave | `~/.config/BraveSoftware/Brave-Browser`, Flatpak | `…/BraveSoftware/Brave-Browser` | `%LOCALAPPDATA%\BraveSoftware\Brave-Browser\User Data` |
| Vivaldi | `~/.config/vivaldi`, Flatpak | `…/Vivaldi` | `%LOCALAPPDATA%\Vivaldi\User Data` |
| Edge | `~/.config/microsoft-edge`, Flatpak | `…/Microsoft Edge` | `%LOCALAPPDATA%\Microsoft\Edge\User Data` |
| Helium | `~/.config/net.imput.helium` | `…/net.imput.helium` | `%LOCALAPPDATA%\imput\Helium\User Data` (not checked) |
| Firefox | `~/.mozilla/firefox`, `~/.config/mozilla/firefox`, Snap, Flatpak | `…/Firefox/Profiles` | `%APPDATA%\Mozilla\Firefox\Profiles` |
| Zen | `~/.zen`, `~/.config/zen`, Flatpak | `…/zen/Profiles` | `%APPDATA%\zen\Profiles` |
| Arc | never (Arc never ran on Linux) | `…/Arc/StorableSidebar.json`, `…/Arc/User Data` | `%LOCALAPPDATA%\Packages\TheBrowserCompany.Arc_*\LocalCache\Local\Arc` |
| Safari | — | `~/Library/Safari` | — |

A Chromium profile is a `Default` or `Profile N` folder with `Bookmarks`
or `History`; a Firefox profile is a folder with `places.sqlite`.

On Linux, Arc's files arrive as a folder the person copied from a Mac or a
PC (Arc's folder, or the one holding `StorableSidebar.json`), picked in
Toasti's folder chooser (`arcFolder`). The macOS and Windows paths are
written now, behind the platform check, for when Toasti runs there.

## What each reader takes

| | Spaces (icon, colour) | Pinned tabs, folders | Favorites | Bookmarks | History |
| --- | --- | --- | --- | --- | --- |
| Arc (`arc.ts`) | yes | yes (nested folders flattened) | yes (top apps) | from `User Data`, when copied | from `User Data`, when copied |
| Chromium family (`chromium.ts`) | — | no (below) | — | yes | yes, the newest 50,000 pages |
| Firefox (`firefox.ts`) | one Space named "Firefox" | pinned tabs and tab groups | — | yes | yes, the newest 50,000 pages |
| Zen (`firefox.ts`) | workspaces | pinned tabs and folders | Essentials | yes | yes, the newest 50,000 pages |
| Safari (`safari.ts`) | stub | stub | stub | stub | stub |

- **Arc**: `StorableSidebar.json` holds two flat lists, `spaces` and
  `items` (alternating ids and objects). A Space names its `pinned` and
  `unpinned` containers; items hang under them. Taken: each Space's name,
  icon (a symbol's name or an emoji), colour (its theme's mid tone, or the
  first colour in it), pinned tabs (with the name the person gave a tab,
  kept as the pinned tab's own name), folders, and the Favorites. Not
  taken: unpinned tabs (counted only: Arc archives them, Toasti's Today is
  for today), split views, easels and notes (counted in the log), Arc's
  profiles (every Space comes in), and addresses that aren't `http` or
  `https` (bookmarklets, `arc://` pages).
- **Chromium family**: `Bookmarks` (JSON: the bar, Other, Mobile, with
  their folders) and `History` (SQLite, `urls` not hidden: each page's title, visit and typed counts and last visit). Not
  taken: pinned tabs and tab groups, which live only in the binary session
  files (`Sessions/Session_*`, SNSS), undocumented and changing with
  Chromium; saved tab groups sync through Google, not through a file.
  Vivaldi's workspaces and Edge's are in those files too.
- **Firefox**: `places.sqlite` (bookmarks under the menu, the toolbar,
  Other and Mobile, tags left out; history: each page's title, visit count, typed and last visit) and the session
  (`sessionstore-backups/recovery.jsonlz4`, else `sessionstore.jsonlz4`,
  mozLz4: an LZ4 block Toasti unpacks itself): pinned tabs and tab groups,
  as one Space named "Firefox".
- **Zen**: as Firefox, plus `zen-sessions.jsonlz4` (or the session's
  `spaces`): each workspace a Space (its name, icon or emoji, its theme's
  first gradient colour), its pinned tabs (the pinned page, not where the
  tab went since) and folders, and the Essentials as Favorites. Older Zen
  kept these in `places.sqlite` (`zen_workspaces`, `zen_pins`), read when
  the session has none. Zen's file layout changes between releases; a
  field that isn't there is skipped.
- **Safari**: macOS only (`Bookmarks.plist`, `History.db`, tab groups in
  `SafariTabs.db`, behind Full Disk Access). A stub until Toasti runs on
  macOS.

## The sheet

"Bring your things along" (`shell/ImportSheet.tsx`, the revamp's Import
screen): the browsers found, each with its own app icon where the desktop
has one (`import/app-icons.ts`: the icon theme's hicolor folders and
`pixmaps`, Flatpak's exports too), else its name; a row of profiles when
the browser has more than one; what the picked one holds, one line and
switch per kind Toasti keeps (Spaces, pinned tabs and folders, Favorites,
Bookmarks, History), with a line only when there is something; "Nothing leaves this computer.", Not now, and
Import from <browser>. Then it says what came in, with Undo and Done.
On Linux, Arc is a chip of its own that opens the folder chooser for the
Arc folder copied from a Mac or a PC. Tostada peeks over it (Classic hides
Tostada).

It offers only what the engine can keep (`import/kept.ts`): Bookmarks with
`bookmarks` in `hello.features`, History with `historyImport`. Linux and macOS
have both. An engine without one leaves it out of the sheet, which says so.

What came in is said in numbers (`state/import-result.ts`): "Brought 812
bookmarks and 43,210 pages of history from Helium." With `importResults` in
`hello.features` (macOS) the sheet waits for Chromium's own count, "Bringing
bookmarks and history from Helium…", and says what Chromium couldn't keep.
Without it, what was sent counts as brought.

It opens from the command bar ("Import from another browser"), Settings ›
Spaces ("Import…"), and once after first run when another browser is here.
The picked profile is read a moment after it is picked, on the shell's
thread; a very large history copy can hold the sheet for a moment.

## Into Toasti

What Toasti holds: Spaces (name, icon, colour), their pinned tabs and
folders, and Favorites (`state/import.ts`); bookmarks and history go into
Chrome's own (`bridge/commands.ts`, `importLibrary`).

- **Spaces** are added after the person's (before the agents'). A name
  already taken gets the browser's after it: "Work (Arc)", then "Work
  (Arc) 2". The icon is the nearest of Toasti's Phosphor icons by words
  and emoji (`import/map.ts`: Arc's `briefcase` or 💼 is the briefcase,
  🌱 the leaf; a Space with no icon is matched by its name; none matched
  takes its name's guess, or the house: `state/space-icons.ts`). The colour is the palette's nearest by hue; a grey one takes
  the greyest; none takes the first colour no Space wears.
- **Pinned tabs and folders** go into their Space, pinned on their page.
  Folders come in closed. With Spaces off, they all join the Space shown,
  each folder named after its Space ("Work › Docs").
- **Favorites** are added after the person's; one already there (the same
  address) isn't added twice.
- Without Chrome (the stub) the tabs are made at once. With Chrome, Chrome
  opens them behind the shown tab, asleep (`go` with `background` and
  `asleep`: each loads when it is first shown), and each is placed in its
  Space, pin and folder as Chrome reports it (by address, `importHomes`,
  as restored tabs are).
- **One undo** takes the whole import back (its Spaces and their tabs,
  closed in Chrome; what it put in the Space shown; its Favorites), for as
  long as Toasti runs. It is the sheet's Undo and "Undo import" in the
  command bar.
- **Bookmarks** go into Chrome's bookmarks, in a folder "Imported from
  <browser>" in other bookmarks, with their folders (`bookmarkImport`,
  `docs/bridge.md`, "Bookmarks").
- **History** goes into Chrome's history, as Chrome's own importer writes
  it (`historyImport`, `docs/bridge.md`, "History"): each page with its
  title, counts and last visit. Chrome keeps 90 days of history, so pages
  last visited before that stay behind, and the sheet says how many. The
  import's one undo leaves bookmarks and history where they are.
