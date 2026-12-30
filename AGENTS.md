# CLAUDE.md - Toasti

Toasti (its mascot is Tostada, a border collie made of toast) is Dashi's flagship web browser: our own
Chromium build, presented into a window that mirin Metal draws. Every pixel
that is not page content is React on `@mirinjs/metal`. The browser reaches
the OS through Dashi's own channels (actions, vault, agents, files,
notifications), not through an extension's sandbox. It replaces Helium as
Dashi's default browser. It is Dashi first, not Dashi only: it also runs on
macOS, Windows and other Linux desktops, so anything of Dashi's is found at
run time and has a fallback.

`CLAUDE.md` only imports this file. Edit this one.

## Status

`tasks/todo.md` has the current milestone and what is left in it;
`docs/decisions.md` has what is decided and what is open. Don't build past an
open decision without the owner's answer.

## Source Of Truth

- `docs/plan.html`: the plan, with interactive mockups (six window states and
  an x-ray of what Metal draws), the architecture, milestones M0–M5, risks, and
  the decisions. It's published as an Artifact at
  https://claude.ai/artifact/ChTCcauPBnm6FKKTqZEpS1. Republish it to that URL
  (pass it as `url`), never as a new artifact. The owner wants plans as pages
  with mockups, not Markdown.
- `docs/decisions.md`: what is decided, what is open, and why. Add a row when
  something is decided.
- `docs/updates.md`: how a released copy updates itself on macOS, and how to
  ship a release from the owner's Mac (`scripts/release-mac`).
- `docs/browser.md`: what the UI in `packages/browser/` draws, and which file does it.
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
  `src/chrome/browser/dashi`, and `chromium/patches/toasti/0001-…` starts it. The Mac
  engine builds its bookmarks and history from the same files
  (`chromium/patches/mac/0006-…`, `chromium/mac-native`).
- `packages/browser/`: there. The Metal UI (React on `@mirinjs/metal`), Bun host and
  Worker. `docs/browser.md` says what each part does and which file holds it:
  search it before changing the UI, and update it with the change. Window
  controls come from the platform (`useWindowChrome`), never drawn by us. Keep
  yellow out of the palettes. Run it with
  `bun packages/browser/src/main.tsx [--dark | --light] [--chrome [url]]`
  (`bun install` there first; `--chrome` runs real pages, on Linux). Check it with
  `bun test` and `bun run typecheck`.
- `bin/toasti`: there. The launcher for the alpha, run from the repo:
  `bin/toasti [url] [--dark | --light] [-- chrome flags]` runs the shell
  on real pages (`CHROMIUM_OUT` defaults to `chromium/src/out/Perf` when
  that build exists, else `out/Dev`; set it to try engine work in Dev; the
  main checkout's from a worktree; the shell's and the Metal host's output
  go to `~/.local/state/toasti/toasti.log`, at most 32 MiB a run, never to
  `/tmp`), `bin/toasti --stub` on stub data,
  both compiled ahead of time on Linux (`scripts/compile-shell`: kept in
  `~/.cache/toasti/shell`, built again when a source changed, about a
  second; `TOASTI_COMPILE=0` runs the sources, for React's development
  build and breakpoints),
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
  `@mirinjs/metal`, from `../mirin` by a `file:` dependency) with one
  `<Embed>`, and content_shell on the dashi platform filling it
  (`bun tools/bare-browser/main.tsx [url]`; `bun install` there after
  mirin's package changes). `scripts/run-embed` does the same without
  React. Both keep the page's socket in their run's temporary folder.
- `tools/embed-producer/`: there. A stand-in for the Ozone platform that
  serves GBM frames over the embed protocol (mirin's `docs/metal.md`,
  "Embedded surfaces (Linux)"), to check the Metal side without Chromium.

## Sibling Checkouts

- `../mirin` (branch `main`) supplies `@mirinjs/metal` and `mirin-metal-host`.
  After changing Mirin, follow the [local build steps](README.md#local-metal-build)
  to refresh the packages and rebuild the host from that same checkout.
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
- Push branches as you go to `origin` (`Netko-Labs/toasti`). It's public,
  history included: no secrets, personal paths or private project names,
  and merge through PRs.
- Never force-push, amend, rebase, squash, reset, or discard shared/user
  changes unless explicitly requested.
