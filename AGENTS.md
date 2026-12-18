# CLAUDE.md - Toasti

Toasti (its mascot is Tostada, a border collie made of toast) is Dashi's flagship web browser: our own
Chromium build, presented into a window that mirin Metal draws. Every pixel
that is not page content is React on `@mirinjs/metal`. The browser reaches
the OS through Dashi's own channels (actions, vault, agents, files,
notifications), not through an extension's sandbox. It replaces Helium as
Dashi's default browser. It is Dashi first, not Dashi only: it also runs on
macOS, Windows and other Linux desktops, so anything of Dashi's is found at
run time and has a fallback.

Keep `CLAUDE.md` and `AGENTS.md` equivalent. If one changes, update the other in
the same change.

## Status

M0 spike in progress (since 2026-12-07; checklist in `tasks/todo.md`). The
Chromium scripts and dev args exist, the stand-in producer
(`tools/embed-producer`) works, and the Metal side (dmabuf import, the
`embed` node) is on mirin's `main` (PR #75; `../mirin-browser` is the
worktree used for it). The Ozone platform (`chromium/ozone-dashi/`)
runs content_shell in a Metal window (`scripts/run-embed`); see
`docs/research.md`, "M0 first light". Decision 1 (the
Ozone platform) is taken for the alpha; decisions 2 (Chrome's browser layer) and
3 (the UI lives here) are decided, and so are 4 (Toasti, now in its own
look: Toasti's palette, Phosphor icons, no tiles, no yellow, 2026-12-14)
and 5–11 (agents) (`docs/decisions.md`). The alpha (M1 + M2 on Linux,
`tasks/todo.md`) is being built; don't build past it on an open decision
without the owner's answer.

## Source Of Truth

- `docs/plan.html`: the plan, with interactive mockups (six window states and
  an x-ray of what Metal draws), the architecture, milestones M0–M5, risks, and
  the decisions. It's published as an Artifact at
  https://claude.ai/artifact/ChTCcauPBnm6FKKTqZEpS1. Republish it to that URL
  (pass it as `url`), never as a new artifact. The owner wants plans as pages
  with mockups, not Markdown.
- `docs/decisions.md`: what is decided, what is open, and why. Add a row when
  something is decided.
- `docs/agents.md`: Toasti for agents: the MCP server (`toasti mcp`), its
  tools and DevTools access, scopes and consent, and how it's built.
- `docs/research.md`: the reference browsers, the engine options, facts
  checked in the sibling repos, and the build machines.
- `tasks/todo.md`: the current plan and its checkpoints.

## Hard Constraints

- **MIT.** Our code is MIT. Chromium is BSD (plus its third-party notices),
  ungoogled-chromium's patches are BSD-3, and sumi is Apache-2.0.
- **No GPL anywhere in what we ship.** Never take Helium's patches (GPL-3.0,
  the reason Ardia's build is GPL). Never bundle uBlock Origin (GPL-3.0).
  Ad blocking uses `adblock-rust` (MPL-2.0, fine as a dependency).
- **Metal draws everything but the page.** Only web pages and DevTools are
  web. Menus, popups, dialogs, prompts, internal pages (new tab, history,
  settings) and the file chooser are Metal, never `chrome://` WebUI or Views.
- **Small Chromium patches.** Chromium is rebased on every stable (every 4
  weeks). Prefer new files (the Ozone platform, the UI bridge) over edits to
  Chromium's own files, and keep each patch focused.
- **Chromium's tree is never committed.** It's fetched with depot_tools into
  an ignored directory. This repo holds patches, our sources, scripts and docs.
- Dashi's rules apply to the Dashi side: Rust displays and TypeScript decides,
  no pixels from TypeScript, and Bun as the runtime
  (`../dashiOS/docs/conventions.md`). In Chromium's tree, Chromium's style
  applies.

## Layout (planned, unless marked as there)

- `chromium/patches/`: the patch series against a pinned Chromium stable
  (ungoogled-chromium's on top, ours after). There: `toasti/`, ours,
  applied once each by `scripts/sync-chromium`.
- `chromium/ozone-dashi/`: there. `ozone/platform/dashi`. A window is a
  rectangle inside a Metal window. viz draws into GBM buffers (dmabufs) that
  mirin-metal-host shows, and input comes from the host. Edit it here:
  `scripts/sync-ozone` copies it to `src/ui/ozone/platform/dashi` (and
  `build-chromium` runs it first, through `sync-chromium`), and GN finds it through
  `ozone_extra_path`, so Chromium's own files aren't patched.
- `chromium/ui-bridge/`: there. The bridge between Chrome's browser layer
  and the Metal UI (`docs/bridge.md`): Chrome tells the shell its tabs and
  takes its commands, with Chrome's own tab strip and toolbar hidden
  (`chromium/patches/toasti/0002-…`) for now. `scripts/sync-chromium` copies it to
  `src/chrome/browser/dashi`, and `chromium/patches/toasti/0001-…` starts it.
- `packages/browser/`: the Metal UI (React on `@mirinjs/metal`), Bun host and
  Worker (decision 3: here). It starts as the M2 shell from the plan's
  mockups on stub data. Window controls come from the platform
  (`useWindowChrome`), never drawn by us. Run it with
  `bun packages/browser/src/main.tsx [--dark | --light] [--tv | --no-tv] [--chrome [url]]`
  (`bun install` there first); light or dark follows the desktop unless
  `--dark` or `--light` keeps one, and the command bar's "Theme: …"
  switches it; the page's address is edited in the command bar (the
  sidebar's address pill or ❖L opens it on the address, all selected;
  its copy-link button copies it without trackers, through the host's
  clipboard, `shell/clipboard.ts`, `state/clean-link.ts`; a web page's
  address opens the site controls from its sliders, and shows a zoom badge,
  `shell/SiteControls.tsx`); the sidebar's colour and glass (any colour,
  its words kept readable on any backdrop: `glass.ts`,
  `docs/research-glass.md`) are customized in one panel
  (`shell/GlassPanel.tsx`) from the Space's menu (the ⋯ by the Space's
  name over its tabs), the command bar and Settings, and the
  Library button at the sidebar's foot opens Bookmarks, History and
  Downloads, ringed while a download runs; the theme, the glass and the sidebar's pinning and
  side (left or right) are kept in a settings file (`docs/settings.md`);
  the window's controls follow the sidebar's first row where the platform
  can place them (Dashi's dashi-chrome-v1 v6: `shell/lights.ts`,
  `shell/window-lights.ts`; a peek stays out while the pointer is on them, `shell/peek-hold.ts`), and the sidebar moves to them where it can't; `--chrome` runs real pages in `chrome` through the
  bridge (Linux); the look is Toasti's own (Flour by day, Collie night
  after dark, its own pages true black, the accent Sky by default, no
  yellow: `theme.ts`, `palette.ts`; bare Phosphor icons, never on a
  tile, regular at rest and filled when selected: `shell/icons.tsx`,
  vendored by `scripts/phosphor.ts`; pills and circles for controls), and pages show their own
  favicons (Chrome's, written to files `<Image>` draws: `favicon-files.ts`;
  the stub's are the canvas's marks, `shell/marks.ts`), or the globe;
  what plays in other tabs shows as a row at the sidebar's foot that opens
  into a card, or a pill with the sidebar hidden, from Chrome's media
  sessions (`shell/NowPlaying.tsx`, `docs/bridge.md`, "Now playing");
  Spaces hold tabs, pinned tabs and folders, with an icon and a colour, and
  are switched, made, edited and moved between from the Spaces track (one
  pill of icons, `shell/SpacesRow.tsx`; All Spaces and the New Space
  sheet with its icon grid, `shell/SpaceOverlays.tsx`,
  `shell/SpaceSheet.tsx`; icons in `state/space-icons.ts`), the
  tab menu, the command bar and ⌃1–9, ⌃⇧N, ⌃⇧M (`state/spaces.ts`,
  `docs/settings.md`, "Spaces");
  Toasti's own pages (`toasti:newtab`, the new tab page that ❖T and the +
  row open, with the command bar over it; `toasti:settings`, ❖,;
  `toasti:history`, ❖Y; `toasti:downloads`, ❖J; `toasti:about`;
  `toasti:library`, ❖⇧O, Chrome's bookmarks by folder, as cards or rows
  (kept), reordered by drag inside a folder, where ❖D's
  "Bookmarked" card sends you, with Chrome's reading list as its "Read
  later" (also in the Library button's menu, a link's menu and the
  command bar), `shell/LibraryPage.tsx`,
  `shell/LibraryMenus.tsx`, `state/library-page.ts`;
  `toasti:extensions`, Chrome's extensions as cards with their switch,
  site access, pin (the pinned ones' buttons show in the site controls)
  and developer mode's "Load unpacked…" and "Install from a file…", `shell/ExtensionsPage.tsx`,
  `shell/ExtensionMenus.tsx`, `state/extensions-page.ts`) are
  tabs the shell owns, drawn by Metal in the page's place and never sent
  to Chrome (`state/internal.ts`, `shell/NewTabPage.tsx`,
  `shell/SettingsPage.tsx`, `shell/HistoryPage.tsx`,
  `shell/DownloadsPage.tsx`, `shell/AboutPage.tsx`, their shared parts `shell/page-parts.tsx`); with no settings file, first run asks for a
  search engine (none pre-picked) and light or dark (`shell/Welcome.tsx`,
  `docs/settings.md`); Spaces, pinned tabs, folders and Favorites come in
  from Arc, the Chromium family, Firefox and Zen through "Bring your things
  along" (`src/import/`, `state/import.ts`, `shell/ImportSheet.tsx`,
  `docs/import.md`), and their bookmarks and history go into Chrome's own;
  Chrome's bookmarks and extensions reach the shell whole after each change
  (`state/bookmarks.ts`, `state/extensions.ts`, `state/library.ts`;
  `docs/bridge.md`, "Bookmarks" and "Extensions"; the stub has its own,
  `state/stub-bookmarks.ts`), and adding one (the
  Web Store, a `.crx`) asks in the request dialog
  (`dashi_extension_install.cc`); Settings › Sites (with Forget and each rule's chip), Languages
  (order and spell check) and Downloads' "ask where to save" come from
  Chrome too (`state/chrome-settings.ts`; `docs/bridge.md`, "Settings from
  Chrome"; the stub's own, `state/stub-chrome-settings.ts`; the site
  controls' "All site settings" opens Sites), and so do printers,
  print previews as images and printing, with no sheet yet but a debug
  hook (`state/print.ts`, `bridge/print.ts`; `docs/bridge.md`,
  "Printing"); date, time and colour
  fields open Toasti's own pickers, drawn under the field
  (`shell/Pickers.tsx`, `shell/ColourPicker.tsx`), and Chrome's file
  dialogs (a file field, Save link as…, asking where to save) open the
  shell's own chooser (`shell/FolderPicker.tsx`; `docs/bridge.md`,
  "Files"); two to four pages show
  side by side in split view, each Chrome's window in its own embed, laid out
  by the shell (`state/split.ts`, `state/panes.ts`), drawn with the pane
  with the keys ringed, its toolbar, handles and one sidebar row
  (`shell/Split.tsx`), and a link opens in a Glance, a card over the
  dimmed page with its buttons and keys (`shell/Glance.tsx`; `docs/bridge.md`,
  "Split view and Glance");
  the page's, a link's and an image's menus
  (Chrome's own model's rows, in Toasti's words and icons where it has
  them: spelling first, Undo, a video's checks, a frame's and a PDF's
  rows, submenus, the keys that work, searching with the person's engine,
  `state/menus.ts`; each placed
  from the embed it came from and ended when that page goes, one popup at
  a time with the shell's own, `state/popups.ts`; every popup, the shell's
  too, placed by one function that flips, slides and scrolls to stay in
  the window, `state/place.ts`, `shell/placed.tsx`; every menu and list,
  the shell's too, takes the keys and the pointer through one controller,
  its submenus beside their rows, `state/menu-keys.ts`,
  `shell/menu-hands.tsx`; a row chooses on a release over it, the
  right button held from the press that opened the menu, and a right
  press outside a menu closes it and opens the next one there, page or
  shell, in one press, through mirin's `pressOnRelease` and
  `passRightPress`, `shell/presses.ts`) and the menus
  of a tab, the sidebar's empty places and the address
  (`shell/SpaceOverlays.tsx`) are right clicks; Zen mode shows only the
  page, the address coming back as a pill at the window's top edge, and
  Escape leaves it (`shell/Zen.tsx`); a sleeping tab's row is dimmed, with
  a moon; all of Toasti's own text is set in
  Bricolage Grotesque, bundled in `assets/fonts/` with its OFL and
  registered with the host as it starts (`main.tsx`);
  on a TV (a Dashi TV, found at run time by `DASHI_TV` or `/usr/share/dashi/tv`, or `--tv`;
  `--no-tv` keeps the desktop's window: `tv-mode.ts`) Toasti is the same
  browser in a layout a remote works (docs/decisions.md, "Toasti on a TV"):
  the page is the screen (no sidebar, no window controls, Dark unless
  `--light`), pages start at `tvZoom` (150 %, `state/tv-zoom.ts`), and
  Toasti's own screens are worked with a ring at a TV's scale (`theme-tv.ts`,
  points of a 960 × 540 stage, every measure named there): Start in place of
  the new tab page, the command bar's query typed on a grid of keys, the menu
  over a page and the tabs as cards (`state/tv.ts` and `state/tv-*.ts`: which
  screen shows, the ring's moves, what each of the remote's keys does;
  `shell/tv/`: the views, laid over the page area by `TvLayer`); on a page
  the remote is a pointer, Back is the page before and then Start, and
  Toasti tells Dashi what touch is for (`bridge/tv-touch.ts`);
  `bun test` and `bun run typecheck` there check it.
- `bin/toasti`: there. The launcher for the alpha, run from the repo:
  `bin/toasti [url] [--dark | --light] [--tv | --no-tv] [-- chrome flags]` runs the shell
  on real pages (`CHROMIUM_OUT` defaults to `chromium/src/out/Perf` when
  that build exists, else `out/Dev`; set it to try engine work in Dev; the
  main checkout's from a worktree; the shell's and the Metal host's output
  go to `~/.local/state/toasti/toasti.log`, at most 32 MiB a run, never to
  `/tmp`), `bin/toasti --stub` on stub data,
  `bin/toasti --version`, and `bin/toasti mcp` the MCP server for agents
  (Claude Code: `claude mcp add toasti -- <repo>/bin/toasti mcp`).
  `bin/toasti open | tabs | read | click | …` drive the running Toasti from
  a terminal (`agents/cli.ts`, `docs/agents.md`, "The command line"), and a
  lone url goes to the Toasti already running; an agent running them is
  itself, with its own grant, Space and tabs (`agents/caller.ts`);
  `bin/toasti script <file>` runs several steps in JavaScript over one
  connection (`agents/cli-script.ts`).
  `packages/browser/assets/toasti.desktop` is its desktop entry, not
  installed by anything.
- `packages/browser/src/agents/`: there. `toasti mcp` (`docs/agents.md`):
  the host drives Chrome over CDP on `--remote-debugging-pipe` (fds 3 and
  4, no port), serves MCP on a 0600 socket in the run folder
  (`$XDG_RUNTIME_DIR/toasti/agents.sock`) that `toasti mcp` pipes stdio
  into, and asks the person in Metal (`shell/Agents.tsx`) before an
  agent's first call. `page/` is Dashi's page reader, copied.
- `packages/browser/assets/icon/`: there. Toasti's app icon, from the logo
  canvas (https://claude.ai/artifact/1rt5j5ywj71ygdYht9mH7z): Tostada over
  the search box is the default, Planet and 8-bit are optional, each as
  `light`, `dark`, `classic-light` and `classic-dark` (classic is the boring
  mode: the paw-branded toast, no mascot). They are full-bleed 1024 px
  squares; the icon's shape comes from the platform. `macos/<icon>/` holds
  each one for Icon Composer: folders are groups and files are layers,
  numbered back to front, in the default appearance; the background is
  Icon Composer's gradient fill (`macos/fills.json`, light and dark), not a
  layer; `preview-light.svg` and `preview-dark.svg` show the whole icon.
  Dark per-layer overrides aren't drawn yet.
- `scripts/`: fetch, sync, patch, build and package. There:
  `fetch-chromium`, `sync-ozone`, `sync-chromium` and `build-chromium
  [config] [targets]`,
  with the GN args in `chromium/args/` and the pinned version in
  `chromium/VERSION`.
- `tools/bare-browser/`: there. M0's bare browser: a Metal window (React on
  `@mirinjs/metal`, from `../mirin-browser` by a `file:` dependency) with one
  `<Embed>`, and content_shell on the dashi platform filling it
  (`bun tools/bare-browser/main.tsx [url]`; `bun install` there after
  mirin's package changes). `scripts/run-embed` does the same without
  React. Both keep the page's socket in their run's temporary folder.
- `tools/embed-producer/`: there. A stand-in for the Ozone platform that
  serves GBM frames over the embed protocol (mirin's `docs/metal.md`,
  "Embedded surfaces (Linux)"), to check the Metal side without Chromium.

## Sibling Checkouts

- `../mirin` (branch `feat/metal-linux`): Metal, sumi (`forks/sumi`) and
  wgpu (`forks/wgpu`). The dmabuf surface work lands there: sumi's
  `PaintSurface` is macOS and Windows only today
  (`crates/sumi/src/elements/surface.rs`; sumi-wgpu's surfaces pipeline is
  marked "never drawn by this renderer").
- `../dashiOS`: the OS. The Helium integration this replaces is described in
  `docs/actions.md` ("Websites") and `packages/shell/browser-extension/`.
  The vault is `docs/secrets.md`, and window chrome is `dashi-chrome-v1`
  (`crates/dashi-comp/protocols/`). The design tokens are in
  `docs/design.html`.

## Verification

- Docs-only changes: `git diff --check`.
- Engine tests run a real Chrome (headless, its bridge answered by the test):
  `TOASTI_ENGINE_TESTS=1 bun test test/engine` in `packages/browser`, with
  `out/Dev` built (or `CHROMIUM_OUT`); plain `bun test` skips them.
- Browser behavior is checked in the Dashi VM (`../dashiOS/vm/vm`) and
  driven through `vm/agent` like other Dashi apps. Compositor and shell
  changes are never tried on the host session.
- Embeds (a producer's dmabufs in a Metal window) can't be checked in the VM
  (`docs/research.md`, "The VM and embeds"). The owner allows them on the
  laptop's own session until the Deck or the Mac mini is set up: run only
  the producer and `mirin-metal-host`, and watch `journalctl -k` for amdgpu
  faults while they run.
- When a check can't be run, record why and the remaining risk in the handoff.

## Git Rules

- Branch off `main` before committing; commit at logical checkpoints, in
  Conventional Commits (`feat(ozone): …`, `docs(plan): …`).
- Push branches as you go to `origin` (`Netko-Labs/dashi-browser`, private),
  and merge through PRs.
- Never force-push, amend, rebase, squash, reset, or discard shared/user
  changes unless explicitly requested.
