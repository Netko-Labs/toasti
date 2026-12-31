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
  "sidebarWidth": null,
  "accent": "pepper",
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
- `glass`: the sidebar's glass (below). `tint` is `auto`, one of the
  ten accent ids listed below, a theme's id (`themes.ts`), or any colour as
  `#RRGGBB`. Older names still load (`flour` and `night` as `#FAF9F6` and
  `#171B20`, Dashi's as below). Optional `blend` holds one or two more
  colours after `tint` for a gradient, `angle` its direction in degrees as
  CSS counts them and `grain` the film grain in percent; a theme brings its
  own `angle` and `grain`. `opacity` is a percent, 35 to 95, or `null` for
  the tint's own default; it is what the person set, drawn at least at the
  colour's floor.
- `sidebar`: `pinned` or `hidden` (a sidebar floating out when Toasti quits
  is kept as hidden).
- `sidebarSide`: the side of the window the sidebar sits on, pinned or
  floating out: `left` (the default) or `right`. Set in Settings ›
  Appearance › Sidebar or with "Move sidebar to the right" ("… to the
  left") in the command bar. The window's controls go with it where the
  platform can place them (`shell/window-lights.ts`).
- `sidebarWidth`: how wide the person dragged the sidebar, 196 to 420 px,
  or `null` for automatic: 250 px, down to 196 px on a narrow Mac window
  (`state/sidebar-width.ts`). The width is kept as picked and only drawn
  narrower while the window has under 420 px left for the page. Drag the
  pinned sidebar's edge to set it (`shell/SidebarGrip.tsx`): the page
  resizes along, and the file is written when the button lifts. Dragged to
  within 110 px of the window's edge, the sidebar hides and keeps its
  width. A double-click on the edge goes back to automatic, and so does
  "Reset sidebar width" in the command bar. Tab reaches the edge, then
  ← and → move it by 10 px, ⇧ by 40 px. A floating sidebar uses the same
  width.
- `spaces`: the Spaces (below, "Spaces").
- `classic`: Tostada off everywhere (the new tab page, first run).
- `search`: the search engine typed words go to: `startpage`,
  `duckduckgo`, `ecosia`, `google`, `kagi` or `brave` (`state/search.ts`), or
  `null`, none picked yet: the first search asks which, then keeps it.
- `restore`: continue where you left off (Chrome's session restore). Off,
  the shell forgets Chrome's last session (the profile's
  `Default/Sessions`) before Chrome starts, so it opens fresh
  (`startup.ts`); on macOS it opens none of `session.json`'s tabs.
- `cleanup`: how a new Space cleans up its tabs (`off`, `12h`, `1d`,
  `1w`) until its sheet says otherwise.
- `contrast`: high contrast in Dark (`DARK_HIGH_CONTRAST` in `theme.ts`:
  a Sky active row with black words, white lines): `system` follows
  the desktop, `high` keeps it on, `standard` off. The desktop's is the
  XDG portal's `org.freedesktop.appearance` `contrast`, asked once as the
  shell starts (`desktop-contrast.ts`; mirin doesn't report it); with no
  portal it counts as standard. Light has no high-contrast colours yet,
  so it changes nothing there.

- `accent` stores the palette colour's id (`sky`,
  `peppermint`, `basil`, `avocado`, `tangerine`, `marmalade`, `jam`,
  `fig`, `crust`, `pepper`). New profiles start with neutral `pepper`. Existing
  profiles keep their selection. Links and text keep 4.5:1 contrast.
  Switches and primary buttons can use a brighter 3:1 shade, with a white
  label wherever white keeps 4.5:1 and a black one elsewhere. The stored
  `crust` accent and tint display as Slate.
- `tabRows`: the sidebar's tab rows, `snug` (28 px), `roomy` (34 px, the
  default) or `large` (40 px, with 15 px titles and address instead of 13;
  `shell/tab-rows.ts`).
- `motion`: `full` (the sidebar slides in and out where the host eases
  moves) or `reduced` (it comes and goes at once). Toasti doesn't read the
  desktop's reduced-motion setting yet.
- `bookmarkFolder`: the folder ❖D puts new bookmarks in (Chrome's id);
  `null`, or a folder that has gone, is Other bookmarks.
- `libraryView`: the Library's bookmarks as cards (`grid`, the default) or
  rows (`list`), as it was last switched.
- `pinnedExtensions`: the extensions pinned on the Extensions page
  (Chrome's ids), whose buttons the sidebar shows under the address, in
  the order they were pinned or dragged to. Chrome's own pinning (its toolbar's) isn't used: Toasti
  draws no toolbar.

Toasti's own pages always use true black (`#000000`) in Dark and pure
white (`#FFFFFF`) in Light. Toasti ignores the former `trueBlack` preference and
omits it on the next save. Web pages choose their own backgrounds.

These are set in Settings (`toasti:settings`, ❖,, or "Settings" in the
command bar), a page of Toasti's own drawn in the page area
(`state/settings-page.ts`, `shell/SettingsPage.tsx`, the canvas's Settings
and SettingsLight boards). A row is there only if it works, and a section
that would be empty is left out:

- **Appearance**: the theme as thumbnails (Auto, Light, Dark), the accent's
  swatches, high contrast, Classic; the sidebar's
  side, its width (Automatic, Narrow, Wide, or as dragged), its colour and glass (its colour's name, frosted or solid;
  "Customize…" opens the same Sidebar colour panel), compact mode
  (the sidebar hidden, peeking at the edge: the same as ❖S); tab rows and
  motion.
- **Tabs**: continue where you left off, and (with a Chrome whose `hello`
  lists `sleep`) "Sleep now" for every tab of Chrome's that isn't shown,
  playing or asleep.
- **Search** offers six engines with no preselected choice. In the command
  bar, type `!ddg weather` for DuckDuckGo or `!kagi weather` for Kagi.
  Either shortcut works before choosing a default and leaves it unchanged.
  The prefix alone opens the search engine's home page. Kagi uses its
  [standard search URL](https://help.kagi.com/kagi/getting-started/setting-default.html)
  and the normal website sign-in.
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
(`shell/Welcome.tsx`): welcome, a shuffled list of six search engines
with no preselected choice, light or dark, and done. "Skip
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
on its own icon. The switcher at the bottom of the sidebar shows the
current Space with a filled icon, its name when there is room, and an
up chevron. Click it to edit the Space, create one, see All Spaces or
customize the sidebar. Click an outlined icon to switch Spaces.
A high-contrast selection uses black ink on Sky.

In **Edit Space → Themes**, each tile is a small window as that theme would
paint it (`shell/ThemePicker.tsx`): its gradient, words, selected row and
accent. Picking one sets the Space's sidebar and accent together; either can
be changed after.

In **Edit Space → Colours**, set the icon colour, accent and sidebar tint.
Each column shows one colour family. Space icons, buttons and sidebar
glass use different shades for their sizes and backgrounds. Choose a
swatch or type a six-digit hex code in each row. The split circle beside
Sidebar matches light and dark even if the browser default is a colour.
The window previews the draft, dimmed only faintly behind the sheet. Save
keeps the changes and Cancel discards them.
**Use default** on either the accent or sidebar restores inheritance
from **Settings → Appearance**. Choosing a sidebar tint keeps a copy of
the current frosting, opacity and blur for this Space. Use **Sidebar colour
and glass…** in its menu to adjust them.

Hover or focus a Space to see its name and shortcut (⌃1–9). Spaces
that don't fit go behind a `+N` that opens All Spaces. A long press
or right-click on a Space opens the same list. Agent Spaces follow
a thin divider. New Space and Edit Space offer a searchable icon grid.
Search by Phosphor name, tag or everyday words like "trip" for the
plane. Until you pick an icon, Toasti suggests one based on the Space
name. Spaces can't be reordered yet.
The Favorites (the tiles under the address) are shared by every Space,
and every Space shares one cookie jar (one Chrome profile). A Space shows
in one window at a time (Toasti has one window).

A Favorite has one tab of its own in each Space (`Tab.favorite`,
`state/favorites.ts`), shown as its tile and not as a row. The tab stays
the Favorite's wherever it goes, across restarts too, and is never cleaned
up. Once it has gone to another page, its menu (right click on the tile)
has "Back to the Favorite's page" and "Use this page instead". Closing the
tab keeps the Favorite, and the next press opens its page again. Removing
the Favorite puts the open tab back in its original section. Moved to
another Space, the tab is a plain one. Other tabs on the same site keep
their rows.

A pinned tab keeps the page it was pinned on as its own. Its menu (right
click) renames it ("Rename…": an empty name gives it the page's title
back), and once it has gone to another page, "Back to the pinned page"
loads its own page again and "Pin this page instead" makes the page it
shows its own. Right-click a folder for Rename, Change icon or Delete.
**Change icon…** previews a searchable glyph inside the folder. Choose
**Plain folder** and Save to remove it. A tab's menu (or the
selection's) has "Move to folder ›", listing the Space's folders but the one
the tabs are in: they go in last, unpinned, and the folder opens
(`moveToFolder`). A Favorite's tile
wears a small speaker on its corner while its own tab plays or is muted, in
any Space; a press on it mutes or unmutes that tab.

`spaces` in the settings file keeps them (`state/saved.ts`):

- `current`: the Space shown at the last save.
- `spaces`: yours, in the row's order (agents' Spaces aren't kept: they
  come from the agents). `color` is a palette colour's id (`sky`,
  `peppermint`, `basil`, `avocado`, `crust`, `marmalade`, `jam`,
  `fig`, `slate`, `pepper`) or a custom `#RRGGBB`. Older icons keep
  their orange `crust` under the name Tangerine. Slate icons use `slate`.
  An icon moves toward black or white until it keeps 3:1. Colours saved under Dashi's old names
  (`kombu`, `mizu`, `kabocha`, …) load as the nearest of these. `icon` is
  the name of one of the Space icons Phosphor gives (`house`,
  `briefcase`, `airplane-tilt`, …; `state/space-icons.ts`). A Space saved
  with a letter (null) or an old line icon (`home`, `bag`, `book`,
  `code`, `plane`, `star`, `cart`, `leaf`) loads with the nearest
  Phosphor icon, or the one its name suggests, or the house. `cleanup` is `off` (the default), `12h`, `1d` or `1w`.
  Optional `accent` (palette id or hex) and `glass` (the same fields as the
  browser default) override settings for this Space. Each folder can also
  store an optional `icon` from the same Phosphor set.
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
Dragging a tab within the list moves it into the section it lands in
(pinned, a folder or Today). Drop a tab on a folder name to put it at
the end of the folder. The folder highlights under the pointer and
opens on drop, even if it was empty or collapsed. Dragging a selected
tab onto a folder moves the selection together in sidebar order. Press
Escape before releasing to cancel.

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

On macOS Chromium keeps no session, so the file is the session: each tab
also has its `title` and `icon` (a `data:` URL), and `reopenedTabs` hands
the web pages to the engine at the next start. Only the shown Space's last
seen tab loads then. The others wait as they looked, and load when shown
(`src/bridge/mac-tabs.ts`). A tab comes back at its address, without its
history, scroll position or what was typed in it. A change of titles or
icons alone is written at most every 30 seconds, and when Toasti quits.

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

The Space menu at the bottom of the sidebar and the command bar's
**Sidebar colour** open the panel for this Space. **Settings → Appearance
→ Default colour and glass** edits the browser default. The sidebar
previews that default while the panel is open, then resumes the active
Space's own colour if it has one.
It stands beside the sidebar on its side (left or right), pinned, peeking
or hidden, stays inside a small window (narrower, and scrolling when the
window is shorter than it), and is the theme's own solid panel so its words
read whatever the glass is. Escape or a press outside closes it. A pick
applies at once; a drag (the area, the hue strip, a slider) shows on the
sidebar as it moves and is kept in the file when the button lifts, so the
file isn't written on every move. Tab reaches every control (the themes, the
dots and the blur as one stop each, walked with the arrows); the arrows move
the area (←/→ saturation, ↑/↓ brightness), the hue and the sliders while they
have the keyboard, ⇧ in bigger steps; each has a name for a screen reader.
The panel opens on the page that shows what the sidebar wears.

- **Themes** are ten gradients with a light and a dark version, an accent
  and, for some, grain (`themes.ts`): Ink, Mist, Lagoon, Aurora, Meadow,
  Dusk, Orchid, Ember, Neon and Midnight, after Auto (match light and dark)
  and before "Your own" (the Colours page). A theme sets the sidebar and the
  accent together and leaves the material, opacity and blur. Taken off
  (**Use default**, **Reset**), its accent goes with it unless another was
  picked since. The command bar has them too, "Sidebar theme: Aurora", for
  the current Space. No yellow and no brown, in any shade between.
- **Colours** mixes one to three colours. **+** adds a neighbour of the last
  one, **−** takes the selected one away, and the dots, the area, the hue
  strip and HEX change the selected one. Changing a theme's colour makes the
  gradient the person's own. **Direction** turns it, **Grain** lays film
  grain over it. "Shifted for text" says a colour is drawn lighter or darker
  than picked so one ink reads on the whole gradient (below).
- The dots are ten tints with a light and a dark shade in
  `palette.ts`. The split circle matches light and dark using `#F7F7F7`
  by day and `#151515` after dark. A custom hex keeps its hue and
  brightness in both themes. Use the saturation and brightness
  area and the hue strip or type a hex value. The picker is shared with
  page colour fields (`shell/ColourPicker.tsx`). Older `flour`, `night`,
  `white` and `graphite` tints retain their original hex values.
  `mizu`, `kombu`, `ume` and `broth` map to Sky, Peppermint, Jam and Slate.
- **Sidebar material** controls the pinned sidebar and gutter. On macOS
  26 and later, choose **Liquid Glass** (default), **Frosted** or **Solid**.
  Earlier Macs and other platforms keep the **Frosted glass** switch.
  The optional `glass.macStyle` is `liquid` or `frosted`. It is stored
  with the browser or Space tint and ignored outside supported Macs.
  `glass.on: false` always means Solid. Existing profiles with glass off
  keep it off. Reduce Transparency on macOS and unavailable glass also
  use the solid fallback.
- The floating sidebar uses an opaque version of the tint because the
  backdrop is behind the window. The current Space's pill in the switcher,
  the Space menu, All Spaces, the names over the icons and the command bar
  wear the shade at the sidebar's foot, steadied with black or white
  (`shell/launcher.ts`); with Match light and dark they stay neutral. Other
  menus and dialogs are neutral in both themes. Solid is the colour or the
  gradient as picked.
- **Opacity** while glass is active ranges from the colour's floor (35% at least)
  to 95%. The floor is the lowest opacity at which the sidebar's words keep
  their contrast on any backdrop (below); the slider starts there, and an
  opacity saved under it is drawn at the floor. A colour, a theme and Match
  light and dark by day start at 92%, so a colour stays the colour picked
  over any desktop. Match light and dark starts at 85% after dark: thinner,
  secondary text would need a title's ink. Another colour keeps the opacity
  set.
- **Blur** on other platforms offers Light, Medium and Strong
  (`thin`, `regular` and `thick`). AppKit controls the blur on macOS.

### Words that read on any backdrop

What is behind the window may be unknown (no compositor `tone`), sharp (no
blur, or a compositor that may not blur) and busy: a dark wallpaper, a white
document, a photo, text. So the pinned sidebar's words are judged in the
worst case, not against a mean colour (`docs/research-glass.md`; `glass.ts`):

1. **The ink.** The tint at opacity *a* comes out, pixel by pixel, between
   itself over black (`lo`) and over white (`hi`); every backdrop lies
   between. Words are black or white leaning, from the neutral pairs
   (`#151515` and `#5E5E5E` dark, `#F8F8F8` and `#B5B5B5` light) deepened
   until every word, secondary text too, keeps 4.5:1 over its own worst case
   (`hi` for light words, `lo` for dark ones), on the fill it sits on: a
   field, or the selected row. Where both sides read, the one that reads
   better over the compositor's `tone`.
2. **The floor.** Where no ink can, the opacity rises: each colour has the
   lowest opacity at which one side reads over both `lo` and `hi`
   (`glassFloor`, judged at the alpha byte painted). Unless the compositor
   has said the blurred backdrop's `tone` (sumi's `glass_tone`: "blurred
   and lifted, before the tint"), the blur isn't confirmed, and the floor
   is denser still: the backdrop's own edges seen through the glass stay
   under 2:1. At 100% one of black and white keeps 4.58:1 on any colour,
   so every colour has a floor.
3. **A local backing.** The selected row's white lift under light words
   would break them over a white backdrop for some colours; there the row
   takes a darker backing (`#00000033`) instead. Nothing is outlined.
4. **Every shade of a gradient.** One ink has to read on all of it, so the
   floor and the ink are judged on every shade it passes through, mixed in
   OKLab (`gradient.ts`). Where two colours ask for opposite inks (white and
   black, say), the stops move lighter or darker, whichever is nearer for
   all of them, until one ink keeps 5.2:1 (`readableStops`). The ten themes
   are drawn as designed.

The table shows the lowest opacity with confirmed blur first and
unconfirmed blur second. A single value applies in both cases.

| Colour | Light | Dark |
| --- | --- | --- |
| Match light and dark | 48% / 73% | 59% / 80% |
| Sky | 85% | 83% |
| Peppermint | 63% / 76% | 90% |
| Basil | 63% / 75% | 90% |
| Avocado | 58% / 75% | 91% |
| Tangerine | 71% / 77% | 94% |
| Marmalade | 93% | 84% |
| Jam | 88% | 81% |
| Fig | 90% | 81% |
| Slate | 82% | 81% |
| Pepper | 69% / 83% | 79% / 83% |
| Ink | 52% / 74% | 64% / 82% |
| Mist | 57% / 76% | 73% / 83% |
| Lagoon | 60% / 76% | 86% |
| Aurora | 56% / 75% | 81% / 82% |
| Meadow | 54% / 74% | 85% |
| Dusk | 56% / 75% | 69% / 81% |
| Orchid | 56% / 75% | 79% / 81% |
| Ember | 59% / 76% | 86% |
| Neon | 87% | 81% |
| Midnight | 66% / 82% | 62% / 81% |
| Custom mid grey (`#777777`) | 98% | 98% |

A 42% Slate draws at 82% in Light and 81% in Dark. The solid surfaces and
the opaque floating ones don't need a floor: their words are read on their
own colour (`inkFor`).
`test/glass.test.ts` proves it over every hue, saturation and brightness on
a grid, the dots, every opacity from 35 to 95%, Light and Dark, with and
without `tone`, over black, white, saturated colours and greys, on a row
and on the selected row. `test/themes.test.ts` does the same for every
shade of the themes and of any two or three colours, floating and solid too.

### On Dashi

Dashi's compositor tints each glass level itself (`dashi_glass_v1`; the
levels' tints are near-neutral greys with a least alpha of 0.42 to 0.72) and
raises that tint where its own ink needs it (the plain floor). Toasti's tint
lies over that. A neutral level without the compositor's tint and floor
(blur, saturation, rim and keel only, as an app's plain blur region gets)
would let the opacity slider and the colored tints show as chosen; that is
Dashi's to add.
