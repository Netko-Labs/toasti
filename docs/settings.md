# Settings

What Toasti keeps between runs, and the sidebar's glass it keeps there.

## The file

One JSON file, read once at start and written a moment (400 ms) after the
last change, whole, through a temporary file renamed over it
(`packages/browser/src/settings.ts`). Nothing else is kept yet.

| Platform | Path |
| --- | --- |
| Linux | `$XDG_CONFIG_HOME/toasti/settings.json` (`~/.config/toasti/settings.json` when it is unset or not absolute) |
| macOS | `~/Library/Application Support/Toasti/settings.json` |
| Windows | `%APPDATA%\Toasti\settings.json` |

`TOASTI_SETTINGS` names another file (a clean run, tests).

```json
{
  "version": 1,
  "theme": "system",
  "glass": { "on": true, "tint": "auto", "opacity": null, "blur": "regular" },
  "sidebar": "pinned",
  "classic": false,
  "search": "duckduckgo",
  "restore": true,
  "cleanup": "off",
  "contrast": "system",
  "sidebarSide": "left",
  "accent": "sky",
  "trueBlack": true,
  "tabRows": "roomy",
  "motion": "full",
  "pinnedExtensions": ["ghbmnnjooekpmoecnnnilnnbdlolhkhi"],
  "bookmarkFolder": "7",
  "libraryView": "list",
  "spaces": {
    "current": "work",
    "spaces": [
      { "id": "home", "name": "Home", "color": "basil", "icon": "house", "cleanup": "off", "folders": [] },
      {
        "id": "work", "name": "Work", "color": "#2F6FD0", "icon": "briefcase", "cleanup": "1w",
        "folders": [{ "id": "f12", "name": "Reading", "open": true }]
      }
    ],
    "favorites": [{ "id": "p3", "title": "Broth Notes", "url": "https://brothnotes.org" }],
    "cleaned": [
      { "id": "ce7-1765400000000", "title": "Prices", "url": "https://pantry.example/", "space": "work", "at": 1765400000000 }
    ]
  }
}
```

- `theme`: `system` (follows the desktop), `light` or `dark`. `--light` and
  `--dark` keep one for that run only: the file keeps its theme until the
  person picks one in the command bar.
- `glass`: the sidebar's glass (below). `opacity` is a percent, 35 to 95, or
  `null` for the tint's own default.
- `sidebar`: `pinned` or `hidden` (a sidebar floating out when Toasti quits
  is kept as hidden).
- `sidebarSide`: the side of the window the sidebar sits on, pinned or
  floating out: `left` (the default) or `right`. Set in Settings ›
  Appearance › Sidebar or with "Move sidebar to the right" ("… to the
  left") in the command bar. The window's controls go with it where the
  platform can place them (`shell/window-lights.ts`).
- `spaces`: the Spaces (below, "Spaces").
- `classic`: Tostada off everywhere (the new tab page, first run).
- `search`: the search engine typed words go to: `startpage`,
  `duckduckgo`, `ecosia`, `google` or `brave` (`state/search.ts`), or
  `null`, none picked yet: the first search asks which, then keeps it.
- `restore`: continue where you left off (Chrome's session restore). Off,
  the shell forgets Chrome's last session (the profile's
  `Default/Sessions`) before Chrome starts, so it opens fresh
  (`startup.ts`).
- `cleanup`: how a new Space cleans up its tabs (`off`, `12h`, `1d`,
  `1w`) until its sheet says otherwise.
- `contrast`: high contrast in Dark (`DARK_HIGH_CONTRAST` in `theme.ts`:
  a Sky active row with black words, white lines): `system` follows
  the desktop, `high` keeps it on, `standard` off. The desktop's is the
  XDG portal's `org.freedesktop.appearance` `contrast`, asked once as the
  shell starts (`desktop-contrast.ts`; mirin doesn't report it); with no
  portal it counts as standard. Light has no high-contrast colours yet,
  so it changes nothing there.

- `accent`: the accent, a palette colour's id (`sky`, the default,
  `peppermint`, `avocado`, `basil`, `marmalade`, `jam`, `fig`, `crust`,
  `pepper`; `palette.ts`): its Light colour fills buttons and switches
  (white on it), and its Light or Dark twin is the ink of links, the
  selected icon and the focus ring, by the ink each surface takes
  (`themeFor` in `theme.ts`).
- `trueBlack`: Toasti's own pages (new tab, Settings) are true black in
  Dark (`true`, the default); `false` gives them Collie night's ground
  (`#15191E`, cards `#1E232A`). Light is Flour either way.
- `tabRows`: the sidebar's tab rows, `roomy` (34 px, the default) or
  `snug` (28 px).
- `motion`: `full` (the sidebar slides in and out where the host eases
  moves) or `reduced` (it comes and goes at once). Toasti doesn't read the
  desktop's reduced-motion setting yet.
- `bookmarkFolder`: the folder ❖D puts new bookmarks in (Chrome's id);
  `null`, or a folder that has gone, is Other bookmarks.
- `libraryView`: the Library's bookmarks as cards (`grid`, the default) or
  rows (`list`), as it was last switched.
- `pinnedExtensions`: the extensions pinned on the Extensions page
  (Chrome's ids), whose buttons the site controls show, in the order they
  were pinned. Chrome's own pinning (its toolbar's) isn't used: Toasti
  draws no toolbar.

These are set in Settings (`toasti:settings`, ❖,, or "Settings" in the
command bar), a page of Toasti's own drawn in the page area
(`state/settings-page.ts`, `shell/SettingsPage.tsx`, the canvas's Settings
and SettingsLight boards). A row is there only if it works, and a section
that would be empty is left out:

- **Appearance**: the theme as thumbnails (Auto, Light, Dark), the accent's
  nine swatches, true black pages, high contrast, Classic; the sidebar's
  side, its glass tint (the chips set the tint and turn the frost on;
  "Customize…" opens the glass panel for opacity and blur), compact mode
  (the sidebar hidden, peeking at the edge: the same as ❖S); tab rows and
  motion.
- **Tabs**: continue where you left off, and (with a Chrome whose `hello`
  lists `sleep`) "Sleep now" for every tab of Chrome's that isn't shown,
  playing or asleep.
- **Search**: the engines, none pre-picked.
- **Spaces**: yours, with Edit, New Space, and how new ones clean up.
- **Privacy**: clearing browsing data by range (with `clearData`).
- **Shortcuts**: every key the shell takes, in the platform's notation.
- **Downloads**: the folder (with `downloadFolder`).
- **Import**: "Import…" and the last import's undo.
- **Bookmarks** (once Chrome has sent them): where new bookmarks go (❖D;
  `bookmarkFolder`), and the Library.
- **Extensions** (once Chrome has sent them): the Extensions page, and
  Chrome's developer mode.
- **Agents**: the agents allowed in, with their scopes and Revoke, while
  agents run.
- **System**: where the settings file is, and "Reset…" (asks first), which
  puts the prefs above, the theme, the glass and the sidebar back to their
  defaults and keeps the search engine, the Spaces and the agents.
- **About**: the version, Chromium's, the licences.

Not there yet: Passwords (no password manager), Sites (the bridge answers
for one tab's site, not a list of every site's permissions), Languages
(nothing over the bridge sets Chrome's languages or spelling) and split
view (it has nothing to set).

## First run

With no settings file at start, first run's sheet is over the window
(`shell/Welcome.tsx`): welcome, a search engine (the five shuffled, none
picked; Continue waits for a choice), light or dark, and done. "Skip
setup" goes to the end from any step; with no engine picked, the first
search asks for one (decided 2026-12-11). Nothing is written until first
run is over, so quitting in the middle shows it again; once it is over
the file is written even if nothing changed. Once it is over, if
another browser is on this computer, the import sheet is offered once
("Bring your things along", `docs/import.md`); it isn't a step, so
skipping it leaves first run done. The default-browser ask isn't built.

A missing, unreadable or broken file gives the defaults; a field that is
wrong gives its default and the rest is kept. Unknown fields are dropped on
the next write.

## Spaces

A Space holds tabs, its own pinned tabs and one-level folders, with an
icon and a colour (the owner's picks,
https://claude.ai/artifact/BwJNfbXbchrUGRr8pudnDj, and Toasti's own look,
`docs/decisions.md`, 2026-12-14; `state/spaces.ts`). Its colour shows
only on its own icon, never as a tile: filled and in its colour on the
Space showing in the track at the sidebar's foot, quiet on the rest.
The track names a Space and its key (⌃1–9) on hover; those that don't
fit go behind a `+N` that opens All Spaces (its long press and right
click open it too); the agents' come after a thin line. New Space and
Edit Space pick the icon from a grid with a search (by Phosphor's names
and tags, and everyday words: "trip" finds the plane), and until one is
picked the name suggests it. Spaces can't be reordered yet.
The Favorites (the tiles under the address) are shared by every Space,
and every Space shares one cookie jar (one Chrome profile). A Space shows
in one window at a time (Toasti has one window).

An open Favorite appears once in the sidebar, as its tile. Right-click the
tile to manage or close the tab. Closing keeps the Favorite. Removing the
Favorite puts the open tab back in its original section. Only the first
tab at the exact saved address uses the tile in each Space. Other copies
and different pages on that site keep their rows.

A pinned tab keeps the page it was pinned on as its own. Its menu (right
click) renames it ("Rename…": an empty name gives it the page's title
back), and once it has gone to another page, "Back to the pinned page"
loads its own page again and "Pin this page instead" makes the page it
shows its own. A folder's menu renames or deletes it. A tab's menu (or the
selection's) has "Move to folder ›", listing the Space's folders but the one
the tabs are in: they go in last, unpinned, and the folder opens
(`moveToFolder`). A Favorite shows a
speaker while a tab on its site plays, in any Space; a press on the
speaker mutes or unmutes that tab.

`spaces` in the settings file keeps them (`state/saved.ts`):

- `current`: the Space shown at the last save.
- `spaces`: yours, in the row's order (agents' Spaces aren't kept: they
  come from the agents). `color` is a palette colour's id (`sky`,
  `peppermint`, `avocado`, `basil`, `marmalade`, `jam`, `fig`, `crust`,
  `pepper`; `palette.ts`) or a custom `#RRGGBB`, drawn moved toward black
  or white until its icon keeps 3:1. Colours saved under Dashi's old names
  (`kombu`, `mizu`, `kabocha`, …) load as the nearest of these. `icon` is
  the name of one of the Space icons Phosphor gives (`house`,
  `briefcase`, `airplane-tilt`, …; `state/space-icons.ts`). A Space saved
  with a letter (null) or an old line icon (`home`, `bag`, `book`,
  `code`, `plane`, `star`, `cart`, `leaf`) loads with the nearest
  Phosphor icon, or the one its name suggests, or the house. `cleanup` is `off` (the default), `12h`, `1d` or `1w`.
- `favorites`: the shared Favorites.
- `cleaned`: the Cleaned up list, newest first (200 at most), without
  Chrome's favicons (they are large).

Only a run with Chrome (`--chrome`) writes `spaces`: the stub's demo
Spaces and Favorites are never kept, and a stub run leaves the file's as
they were (it shows them, with the stub's tabs in the Spaces it knows).
The tabs themselves, and which Space, pin and folder each is in, are the
session's (below). A field that is wrong is dropped and the rest kept; no
valid Space keeps the stub's (or, with Chrome, empty) Spaces.

**Cleaning up.** Off by default. A Space set to clean up closes tabs
left unseen that long (12 hours, a day, a week), never a pinned tab, the
shown tab, a tab playing sound (it counts as seen when it stops) or an
agent's, and lists them under "Cleaned up" in the command
bar ("Cleaned up tabs"), where Enter opens one again in its Space. It
looks once a minute. A deleted Space's tabs go there too, and so does a
tab the person closes (❖W, its close button or menu, or an agent's
`close_tab` on the person's tab; an agent's own tabs aren't kept), unless it's blank
or one of Toasti's own pages. The new tab page shows the newest as
"Recently closed", and ❖⇧T opens the one closed last again, in its Space
(a fresh load: its back and forward aren't kept).

**Keys.** ⌃1–⌃9 switch to your Spaces (Alt+1–9 off Dashi and macOS, where
Ctrl+digits are the tabs'); ❖1–❖9 stay the tabs'. ⌃⇧N makes a Space (with
the selected tabs), ⌃⇧M moves the shown tab, or the selection, to one.

On Dashi, today's keymap (`packages/shell/src/keymap/keymap.ts` in Dashi)
hands an app outside Dashi's own kit (Toasti is `dev.netko.toasti`) every ❖
chord as the Ctrl chord, so ❖L reaches Toasti as Ctrl+L and ❖2 as Ctrl+2.
The shell takes both as ❖ there (`holdsShortcutKey`, `shell/pass-keys.ts`).
⌃1–⌃9 are Dashi's own desktops and never reach Toasti, so on Dashi the
Spaces have no number keys until Dashi's keymap gives Toasti ❖ or ⌃ chords
of its own; ❖, is Dashi's Settings, not Toasti's.

**Switching.** The Spaces row (names on hover; a long press or a right
click opens the full list, with each Space's key and Edit), two fingers
swiped sideways over the sidebar, and the command bar, which finds tabs in
every Space tagged with theirs.

**Moving.** "Move to ›" in a tab's menu (right click), ⌃⇧M, dragging a tab
onto a Space's pill, and "New Space with these" from a selection (⇧ click
a range, ❖ click one more; Ctrl click off Dashi and macOS). A moved tab
goes to the top of its new Space's Today, unpinned and out of any folder.
Dragging a tab within the list moves it, and it takes the section it lands
in (pinned, a folder, Today).

Agents' Spaces sit after a divider in the row, unnumbered, each a
Blueberry pill, folded into one pill past two.

## The session

Which Space each of Chrome's tabs is in is kept beside the settings, in
`session.json` (`TOASTI_SESSION` names another file), written the same
way a moment after each change of the tabs or Spaces
(`packages/browser/src/state/session.ts`). Chrome keeps the tabs
themselves and restores them (`docs/bridge.md`, "Session restore"); its tab
ids change every run, so the shell keeps addresses and matches the
restored tabs to them, in order.

```json
{
  "version": 1,
  "space": "work",
  "tabs": [
    { "url": "https://example.com/a", "space": "work", "pinned": true, "name": "Docs", "home": "https://example.com/", "seen": 1765400000000 },
    { "url": "https://docs.example/", "space": "dashi", "folder": "f12" }
  ]
}
```

- `space`: the Space shown at the last save.
- `tabs`: every tab, Space by Space, each Space's tabs in the sidebar's
  order (pinned, folders, Today), with `pinned`, `folder` and `seen` (when
  it was last shown, ms since the epoch, so cleaning up counts across runs)
  when it has them, and a pinned tab's `name` (its own, when renamed) and
  `home` (the page it was pinned on; one saved without it takes the page
  it shows). A tab whose Space no longer exists, or whose address no
  kept tab has, joins the Space being shown, at the end of Today. New tabs
  Chrome opens join the Space being shown.
- `splits`: each Space's split view, when it has one: `{space, layout}`,
  the layout as `state/split.ts` keeps it (rows and columns with their
  shares, and `whole` when one page has the page area), its panes named by
  their addresses and the page area's tab as `"main"`. At start the shell
  pairs them with the restored tabs of that Space and asks Chrome for the
  panes again (`docs/bridge.md`, "Split view and Glance").

The file is first written once Chrome's tabs are in, so a start never
saves an empty session over the last one. The Spaces themselves (their
names and colors) are the Spaces model's and are kept with it; `space`
names them by id.

## Visits

Which Spaces each page was seen in, for History's Space chips, is kept in
`visits.json` beside the settings file (`TOASTI_VISITS` names another;
`state/visits.ts`): every web page a tab of one of your Spaces shows is
noted under that Space, at most 5,000 pages, the oldest dropped first,
written two seconds after a change. Only a run with Chrome writes it. A
page seen before the record began shows only under All Spaces.

```json
{ "version": 1, "pages": [["https://example.com/", ["home", "work"]]] }
```

## The sidebar's glass

"Sidebar colour and glass…" in the Space's menu (the ⋯ by the Space's name
over its tabs), or the command bar's "Customize sidebar", opens the "Sidebar glass" panel (the glass mockup,
https://claude.ai/artifact/1i2JxRpcfxWrVFRWWk6gRz, `GlassTint`). Escape or a
press outside closes it. Every change applies at once.

- **Frosted glass**: on, the window's background (the pinned sidebar and
  the gutter) is the compositor's glass, what is behind the window
  blurred, with the tint laid over it (a translucent fill under everything
  else: mirin paints no background on a material view while the
  compositor draws it). The surfaces that float over the page inside the
  window (the sidebar floating out, the command bar, this panel) can't be
  blurred: the compositor blurs only what is behind the window, not what
  the window draws, so a pane there showed the page sharp through a thin
  tint. They are an opaque frost instead (`glass.ts`, `floatingLook`): the
  color the tint at its opacity comes out as over the blurred backdrop
  (the compositor's `tone` of it, or the base colors below), so they read
  as the pinned sidebar's frost, and their words keep their contrast
  whatever the page shows. Off, they are all solid: Auto, Flour and Night as
  that color (Auto is Flour in Light and Night in Dark), a colored tint
  mixed 35% into the theme's base (`#E8E6E1` in Light, `#1E232A` in Dark).
  Where no compositor draws glass (macOS, Windows, other Linux desktops, or
  before Dashi says it does), the solid look shows too.
- **Tint**: Auto, Flour `#FAF9F6`, Night `#171B20`, Sky `#2566AD`,
  Peppermint `#16706E`, Jam `#B02F4E`, Crust `#7A4F2A` (Toasti's own; a
  tint saved under Dashi's old names, `white`, `graphite`, `mizu`,
  `kombu`, `ume`, `broth`, loads as Flour, Night, Sky, Peppermint, Jam,
  Crust). A new tint starts at its own opacity: 58% for the neutral ones
  in Light, 62% in Dark, 40% for a color.
- **Opacity**: 35 to 95%. Below 35% the backdrop, not the tint, would decide
  whether the words read (Zen keeps its window's alpha at 0.35 or more too;
  the idea only, Zen is MPL and no code is taken).
- **Blur**: Light, Medium, Strong, the glass levels `thin`, `regular` and
  `thick`, for the window's background. The command bar and the panel take
  18 points more of the tint (92% at most).

### Contrast

Words on the glass take dark or light ink by contrast against the color the
surface comes out as, not by the theme (`glass.ts`, `inkFor`): the tint at
its opacity over a neutral standing in for the blurred backdrop (the base
colors above), or the solid color. The softer pair (Collie `#1B2129` and
Crumb `#5D6570` dark, Milk `#EEF1F5` and Ash `#A4ADB8` light) is kept where it reads; otherwise the
ink is moved toward black or white until body text keeps 4.5:1 and
secondary text 3:1, and where even pure white or black of that side can't,
the other side is taken (one of the two always keeps 4.58:1). The fields,
the active tab and the command bar's selected row follow the ink. The page
keeps the plain theme. `test/glass.test.ts` checks every tint in Light and
Dark at both ends of the slider, frosted and solid, on the sidebar and the
raised surfaces.

### On Dashi

Dashi's compositor tints each glass level itself (`dashi_glass_v1`; the
levels' tints are near-neutral greys with a least alpha of 0.42 to 0.72) and
raises that tint where its own ink needs it (the plain floor). Toasti's tint
lies over that. A neutral level without the compositor's tint and floor
(blur, saturation, rim and keel only, as an app's plain blur region gets)
would let the opacity slider and the colored tints show as chosen; that is
Dashi's to add.
