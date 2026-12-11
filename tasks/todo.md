# Todo

The milestones are on the plan page (`docs/plan.html`): M0 spike (gate),
M1 one tab, M2 a browser, M3 the OS, M4 the flagship, M5 shipping.

## Before M0

- [ ] Owner answers decisions 1–4 (`docs/decisions.md`)
- [x] Create the remote (`Netko-Labs/dashi-browser`, private) and push `main`
- [x] Pick the Chromium stable to pin, and the ungoogled-chromium tag that matches it (`chromium/VERSION`: 158.0.8127.107, ungoogled 158.0.8127.107-1)
- [ ] Builder: free disk on the laptop (about 100 GB per checkout plus output), or set up a build box

## Alpha (since 2026-12-11)

The owner: "let try to get first alpha version feature complete before 8 am,
unblock your self, document key decisions". Alpha = M1 + M2 on Linux
(`docs/decisions.md`, 2026-12-11). Three agents overnight, briefs in
`tasks/alpha/` (untracked): engine (Chromium and the bridge), look (the
redesign, favicons, Spaces) and mcp (`toasti mcp`, the launcher).

- [x] Favicons, new windows as tabs, crash recovery, session restore
- [x] Find, context menus, `<select>`, JS dialogs, auth, permission prompts
- [x] Downloads, history
- [x] Shell keys with the page focused, modifier keys, IME, cursors
- [x] H.264 and AAC
- [x] The redesign in the shell (Toasti blue, graphite Dark, the scale)
- [x] Spaces M2 (the owner's picks), tab drag
- [x] `toasti mcp`, the `toasti` launcher
- [x] Internal pages: new tab, Settings, first run, high contrast, Bricolage titles
- [x] QA overnight: `tasks/alpha/qa-report.md` (untracked); M0's figures in `docs/research.md`
- [ ] IME: compose and dead keys show; full text-input-v3 IME still to check
- [ ] Printing (a Metal print sheet), screen sharing, Picture-in-Picture, geolocation (a Dashi GeoClue agent)
- [ ] mirin #93 (keys after a redraw), once panels take the keyboard
- [ ] The owner drives it

## M0 spike (gate: pass or fail decides decision 1)

- [ ] `scripts/`: fetch depot_tools, sync the pinned Chromium, apply ungoogled-chromium's patches, build `content_shell` and `ozone_unittests` with the dev args in `docs/research.md` ("Faster development builds")
  - [x] `scripts/fetch-chromium`, `scripts/build-chromium [config] [targets]`, `chromium/args/dev.gn`; the tree is synced (29 GB)
  - [x] First `content_shell` build (no clean cold time: split across three runs; see `docs/research.md`, "M0 first light")
  - [ ] ungoogled-chromium's patches
- [ ] `ozone/platform/dashi`, minimal: one PlatformWindow; GBM buffers from the SurfaceFactory; frames handed to the Metal host over a unix socket (dmabuf fds by SCM_RIGHTS, 2 frames in flight, each one acknowledged)
  - [x] Written in `chromium/ozone-dashi/` (copied in by `scripts/sync-ozone`, found through `ozone_extra_path`, so no Chromium patch). Browser side: `DashiWindow` listens on the window's socket, turns Configure, Pointer, Scroll and Focus into aura's events, and sends frames (`FrameSender`: a frame is acked when the host releases the buffer before it). GPU side: `GbmSurfacelessDashi` (a `gl::Presenter`) waits on viz's fences, then commits the primary plane's buffer over mojo (`DashiBufferManager{Gpu,Host}`); `GbmPixmapDashi` allocates buffers in the layouts the host announces (or linear) on `--dashi-render-node` (or `$DASHI_RENDER_NODE`, default `/dev/dri/renderD128`)
  - [x] Compiles, with its unit tests (`dashi_unittests` in `ozone_unittests`: the protocol, and acks over a real socket): all 13 pass (`ozone_unittests --gtest_filter=EmbedProtocolTest.*:FrameSenderTest.*`)
  - [x] `content_shell --ozone-platform=dashi` in an embed node on the laptop (`scripts/run-embed`): runs, no faults, ~23–28 fps on an animation, which is the window's power-saver cap of 30 (`docs/research.md`, "M0 first light")
  - [x] The rate outside power-saver, window active: 60 fps, none dropped, acks 0.4 ms after commit; the release chain costs nothing
  - [x] 120 Hz: the host sends `presented` (paint time and refresh interval) and viz paces to it: 240 frames every 2 s, none dropped (`docs/research.md`, "M0 first light")
  - [ ] Commit to ack is ~15 ms at 120 (two host frames): release N−1 sooner, once N's paint has gone to the GPU
  - [ ] The owner sees it
  - [x] Keys: the host sends `22 key` (W3C key value, evdev code when known; mirin #78), `DashiWindow` dispatches it as a KeyEvent (`host/dashi_keys.cc`, unit tested). Typing into a page: the owner checks it
  - [x] The evdev code from sumi's key events (`KeyDownEvent::key_code`, mirin #80)
  - [ ] Modifier keys alone as key events (sumi reports them only as modifier changes)
  - [x] Modifiers the host announces instead of linear buffers (mirin #82, message 23): the 890M's host announces 4 per format, and pages draw into `0x0200000010401b04` (tiled, no compression); one-plane layouts only, linear when the CPU maps a buffer or a layout gives more planes. 117 fps, none dropped, no amdgpu messages
- [x] A stand-in producer (`tools/embed-producer`: three linear GBM buffers drawn by the CPU, with pointer, clicks and scroll echoed back)
  - Found: a buffer from `gbm_bo_create` reports `DRM_FORMAT_MOD_INVALID`, and importing that made radv fault on the GPU (ring reset, session survived). Fixed both sides: the producer allocates with a modifier list, and the host refuses buffers whose layout it can't verify (mirin 705f0be)
  - Found: radv imports linear images only with 256-byte row pitch; the producer pads rows to 64 px
- [x] mirin: dmabuf import in sumi (`Window::paint_dmabuf`, `sumi-wgpu/src/wgpu_atlas/dmabuf.rs`: Vulkan import via wgpu-hal, cached per buffer, drawn as a polychrome sprite with corner radii). Branch `feat/metal-dmabuf-surface` in `../mirin-browser` (b625d19, 705f0be); spec in mirin's `docs/metal.md`, "Embedded surfaces (Linux)"
- [ ] mirin: an `embed` node in `@mirinjs/metal`, with pointer, wheel and keys routed straight to the producer (not through the Worker)
  - [x] The host side (`crates/mirin-metal/src/embed/`): pointer, wheel, focus and keys go to the producer from the host
  - [x] The React element in `packages/mirin-metal`: `<Embed socket style />` (mirin #79)
- [ ] See the stand-in in a Metal window. Not yet seen: the VM can't import gbm's buffers (see `docs/research.md`, "The VM and embeds"), so this needs real hardware (the laptop's own session, the Deck, or the Mac mini)
- [x] A bare Metal app showing one real page full-window: `tools/bare-browser` (`bun tools/bare-browser/main.tsx [url]`), React's `<Embed>` (mirin #79) with content_shell in it; 240 frames every 2 s on the laptop, none dropped
- [ ] Measure: present-to-present latency, CPU and GPU per frame, memory against Helium on the same page. Check smooth scroll at 60 and 120 Hz, sharpness at 1.5× and 2.0×, and resize without tearing
- [ ] Run on the laptop (AMD), in the VM (Venus), on the Deck, and on the Mac mini (Asahi); NVIDIA modifiers when a machine is available
- [ ] Record results in `docs/research.md`, and the verdict in `docs/decisions.md`

## The browser's UI (since 2026-12-08)

The owner: "lets work in the ui og the browser". Decisions 2 and 3 taken
(Chrome's browser layer; the UI in `packages/browser`), and the M2 shell
first, on stub data. Dashi first, not Dashi only.

- [x] The shell from the plan's "Browsing" mockup in Metal: sidebar (the
  platform's window controls kept clear, back, forward, reload, the
  address, pins, the Space's tabs, new tab, Spaces) and a stand-in page
- [x] The command bar (Mod+L; Mod+T opens it for a new tab): the typed
  address or a search first, tabs from every Space, actions; Up, Down,
  Enter, Escape
- [x] Shortcuts on the platform's key (❖ Dashi, ⌘ macOS, Ctrl elsewhere),
  Ctrl+Tab between tabs, Mod+W closes
- [ ] The owner looks at it (`bun packages/browser/src/main.tsx`)
- [ ] The rest of the mockups: split view, peek, tab overview, the agent bar
- [ ] Dark from the system, not a flag
- [ ] Drag tabs to reorder and between Spaces
- [x] `chrome` builds on the dashi Ozone platform (34 min from the
  content_shell build) and runs in the shell's page area: 120 fps,
  none dropped, no amdgpu messages (2026-12-08)
- [x] The bridge (docs/bridge.md): Chrome's tabs into the shell's Spaces, the
  shell's go, back, forward, reload, stop, activate and close into Chrome
  (`bun packages/browser/src/main.tsx --chrome [url]`; `TOASTI_TRACE=1`
  logs the bridge)
- [ ] The owner drives it: typing an address, tabs, back and forward
- [ ] Popups (menus, `<select>`, bubbles) as their own embeds
- [ ] The shell's shortcuts while the page has the keyboard (mirin's embed)
- [ ] Chrome's Views UI swapped for a `BrowserWindow` with no Views chrome
