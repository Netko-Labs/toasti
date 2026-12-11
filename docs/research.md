# Research

What the kickoff (2026-12-07) found, so it doesn't have to be found again.

## Reference browsers

Read from their sites and READMEs on 2026-12-07. Their benchmark claims are
the vendors' own and haven't been checked.

**Ardia** (https://ardia.dev, https://github.com/ardia-browser/ardia)
- Engine: Chromium 158, patched ("ArdiaCore", with Helium's privacy patches),
  with WebKit for sites that need it.
- Chrome: native Rust on Zed's GPUI on macOS. The README says the old web UI
  is retired, and Linux and Windows are paused until they run on GPUI. The
  closest proof that GPUI chrome plus Chromium works.
- License: the distributed build is **GPL-3.0** because of Helium's patches.
  Ardia's own source is Apache-2.0.
- Ideas worth taking: the address bar in the sidebar with the page full
  height; Spaces with pinned tabs and folders; drag a tab onto the page to
  split (up to 3 panes); PiP that follows you across tabs; a command bar on
  ❖L; stale tabs frozen, then a "Recently Cleaned" sweep; per-profile color;
  agent control shown as a visible pill with one-click Stop. No AI built in:
  an `ardia` CLI lets your own agent drive tabs over a 0600 socket with an
  approval prompt.

**Melon** (https://melon.surf, https://github.com/ybouane/melon)
- Engine: ungoogled-chromium with a small patch layer, embedded as
  `Melon.framework` ("Mode B", bare WebContents).
- Chrome: native Swift (AppKit, SwiftUI). The tools (terminal, editor, git,
  agents) are React web apps on `melon://` origins, with a Node "Core" behind
  them. macOS 13+ on Apple Silicon only.
- License: Apache-2.0.
- Ideas worth taking: Spaces as projects (a folder, its own cookies, its own
  color); a floating peek for links opened from elsewhere ("Little Melon");
  a Ctrl-Tab recency switcher with previews; an archive of tabs untouched for
  a week; agents that start in the Space's folder.

## Engine options considered

| Engine | License | For | Against |
| --- | --- | --- | --- |
| **Our Chromium build** (chosen) | BSD | Full control: codecs, extensions, Widevine, ungoogled patches | A build farm and a 4-week rebase forever |
| CEF | BSD-3 | Prebuilt, follows stable; mirin already pins cef-rs 148; handler hooks for menus, dialogs, popups | No proprietary codecs prebuilt; limited extensions off-screen; Chrome-layer features to rebuild |
| WPE WebKit | LGPL-2.1 | Built for embedding, exports dmabufs natively, light, GStreamer codecs | Lower site compatibility, no Chrome extensions |
| Servo | MPL-2.0 | Rust, embeddable | Not ready to daily-drive |
| Ladybird | BSD-2 | Its own engine | Alpha, not embeddable |
| Gecko | MPL-2.0 | Good engine | No supported desktop embedding API |

## Facts checked in the sibling repos

- **CEF 148 can hand frames out as dmabufs on Linux.** In
  `cef-dll-sys-148.4.0/src/bindings/x86_64_unknown_linux_gnu.rs:1090`,
  `cef_accelerated_paint_info_t` has up to 4 native-pixmap planes, a DRM
  modifier and a format. This no longer matters for the engine, but CEF's
  OSR code (BSD) shows how to get frames out of viz if the Ozone platform
  needs a reference.
- **mirin dropped its Linux CEF off-screen rendering** as "laggy, HiDPI
  bugs" (`../mirin/docs/linux-port.md`). That was the CPU `OnPaint` path, and
  mirin's CEF apps now run on X11 under XWayland.
- **sumi can't show external buffers on Linux yet.** `PaintSurface` /
  `SurfaceSource` exist only for macOS (CVPixelBuffer) and Windows
  (`../mirin/forks/sumi/crates/sumi/src/elements/surface.rs`), and sumi-wgpu's
  surfaces pipeline says "never drawn by this renderer"
  (`crates/sumi-wgpu/src/wgpu_pipelines.rs:153`). The Linux path to add: a
  `SurfaceSource::DmaBuf` imported through Vulkan
  `VK_EXT_external_memory_dma_buf` + `VK_EXT_image_drm_format_modifier` via
  wgpu-hal (`../mirin/forks/wgpu`), cached per buffer. Video, cameras and
  screen-share previews would get it too.
- **sumi and CEF both want the main thread** (`../mirin/docs/metal.md` §3).
  Chromium runs in its own processes regardless.
- **How Helium is driven today** (`../dashiOS/docs/actions.md`, "Websites"):
  an MV3 extension, plus a native-messaging host (`dashi-browser-host`), plus
  the shell socket `$XDG_RUNTIME_DIR/dashi-browser.sock`. The tools are
  `open_url`, `read_page`, `click_element`, `fill_element`, `select_option`,
  `press`, `scroll_page`, `list_tabs` and `switch_tab`. Each site needs
  consent (`~/.local/state/dashi/agents/sites.json`), and secret fields
  report only `(filled: yes|no)`. The reader is `page/node.ts` and
  `page/read.ts`. Measured at 0.2–1.1 s a step in the VM. The new browser
  keeps the tool names and rules and runs them inside Chromium.
- **Dashi's look** (`../dashiOS/docs/design.html`): Inter; kombu accent
  `#4A9A7E` (ink `#2F6E5A`); the window controls are a circle that closes
  (`#D0596F`), a bar that minimizes (`#E5B13F`), and a rounded square that
  zooms (`#4A9A7E`); title bar `#EEEBE4` light and `#2C2C2E` dark. A
  unified window uses `dashi-chrome-v1`.
- **Dashi's architectures**: dashi-comp builds for `x86_64` and `aarch64`
  (`../dashiOS/spin/rpm/dashi-comp.spec`). Some packages are `x86_64` only.

## Codecs (checked 2026-12-10)

The owner chose to ship H.264 and AAC (`proprietary_codecs=true`,
`ffmpeg_branding="Chrome"`) and asked what other browsers do:

- **Chromium** builds leave them out by default, for the patent licences
  that FFmpeg's software decoders need; Chrome and Edge ship them, licensed.
- **Vivaldi** has shipped them since 2016; on Linux it loads a separate
  FFmpeg library, which sometimes lags (https://vivaldi.com/blog/proprietary-media-support/).
- **Firefox** uses Cisco's OpenH264 (Cisco pays the licence) and the OS's
  or system FFmpeg's decoders for AAC.
- **The AVC licence** (Via LA, once MPEG LA) charges nothing for the first
  100,000 units a year, then $0.20 a unit up to 5 million and $0.10 after,
  with a yearly cap (https://www.via-la.com/licensing-2/avc-h-264/avc-h-264-license-fees).
  Whether a free download counts as a unit, and how Brave and others are
  licensed, wasn't found: check the terms before M5.

## Spaces (checked 2026-12-11)

How other browsers do workspaces, for Toasti's Spaces. The page with the comparison, the proposals, the mockups
and the owner's picks: https://claude.ai/artifact/BwJNfbXbchrUGRr8pudnDj ("Toasti Spaces"). The picks are in
`decisions.md` (2026-12-11).

### Findings

- **Two layers.** A light Space for tabs, with cookie isolation as an option: Arc gives a profile to one or more Spaces,
  Zen a default container per workspace, SigmaOS optional own cookies per workspace. Safari, Chrome, Firefox and Orion
  only isolate per profile (window or app).
- **Chromium has no containers.** Its only cookie jar is a profile, so a Toasti Space with its own logins is a Chrome
  profile behind the bridge, one per such Space. Needs a spike: tabs of two profiles in one Metal window.
- **Pins in two tiers.** Arc's Favorites and Zen's Essentials are shared; pinned tabs belong to one Space.
- **Forced cleanup is the most cited complaint.** Arc archives idle unpinned tabs (12 h default) and it can't be turned off.
- **Per-window workspaces confuse.** Zen (#924), Vivaldi (one window per workspace) and Opera tie them to a window.
- **Sharing is retreating.** Edge 144's Workspaces are personal-only; the old version shared tabs live within one Entra
  tenant (never logins or cookies). Chrome tests shared tab groups; Safari shares Tab Groups with up to 100 people.
- **Arc stops working on 2026-12-22** (announced 2026-10-22; feature-frozen since 2025-05). Spaces move to Dia as
  Profiles or export as links: an import is cheap and timely.
- Not re-checked: Arc's exact Space keys and sidebar swipe (from memory of its help pages).

### Per browser

| Browser | Status (2026-12-11) | A Space holds | Cookies and logins | Switching | Moving, sync, sharing | Complaints |
| --- | --- | --- | --- | --- | --- | --- |
| Arc | Sunset 2026-12-22; frozen since 2025-05 | Pinned, folders, Today; Favorites shared | Profile per one or more Spaces | Sidebar swipe, keys | Drag; sync; Spaces become Dia Profiles | Forced 12 h archive; Spaces vs Profiles |
| Zen | Active | Pinned and normal tabs; Essentials shared or per container | Default container per workspace | ⌃⌥Q/⌃⌥E; 1–10 unset; swipe behind a pref | Tab menu | Per window (#924); swipe went missing |
| Vivaldi | Active | Tabs, tab stacks; icon or emoji | None | Menu, keys | Move tab › Workspace, to new (6.7); rules | One window per workspace; multi-stack moves lose tabs |
| Edge | Personal-only from Edge 144 | Tabs, favorites | Never shared | Workspaces menu | Old: live sharing in one tenant | Workspaces vanished after update |
| Firefox | Tab groups 138 (2025-04); profiles 144 (2025-10); Containers 153 (2026-07) | Groups; profiles hold the rest | Containers per tab | Profiles menu | Containers and groups separate | Container per group asked for |
| Safari | Profiles since 17 (2023) | History, cookies, site data, Tab Groups, favourites; extensions on/off | Per profile | Profile per window | Shared Tab Groups (100 people) | Signed out in a new profile |
| Chrome | Saved groups sync 120 (2023-12); auto-save 2025 | Groups; profiles hold the rest | Per profile | Profile per window | Groups sync to phones; sharing in testing | Manual saving, early bugs |
| Opera | Active | Its tabs | None | Icons atop the sidebar | Not across windows | ~5 max (user reports); icons unclear |
| SigmaOS | Small, Mac | A workspace per project | Optional own cookies | Sidebar | | |
| Orion | 1.0 Mac, 2025-11 | Profiles are separate apps | Full isolation per app | Switch apps | | Memory per profile app |

### Sources

- Arc help, Organize: https://resources.arc.net/hc/en-us/sections/19211839689111-Organize
- Arc features, pinned tabs: https://browserinc.notion.site/Features-9345b6bf346346d2badc69f0b1749441
- Arc 2023 release notes: https://resources.arc.net/hc/en-us/articles/20498377604887-Arc-for-macOS-2023-Release-Notes
- TechCrunch, Arc sunsets 2026-12-22 (2026-10-22): https://techcrunch.com/2026/10/22/arc-browser-sunsets-december-22-as-the-browser-company-doubles-down-on-dia/
- The Register, Arc frozen (2025-05-27): https://www.theregister.com/2025/05/27/arc_browser_development_ends/
- AlternativeTo, Arc sunset and Dia migration: https://alternativeto.net/news/2026/10/the-browser-company-confirms-arc-browser-sunset-directs-users-to-ai-powered-successor-dia/
- Zen docs, workspaces: https://docs.zen-browser.app/user-manual/workspaces
- Zen docs, shortcuts: https://docs.zen-browser.app/user-manual/shortcuts
- Zen #924, workspaces across windows: https://github.com/zen-browser/desktop/discussions/924
- Zen #8389, Essentials and containers: https://github.com/zen-browser/desktop/discussions/8389
- Vivaldi, Workspaces: https://vivaldi.com/features/workspaces/
- Vivaldi help, tab stacks: https://help.vivaldi.com/?p=1108
- Vivaldi forum, moving stacks: https://forum.vivaldi.net/topic/85714/move-tab-stack-to-workspace-in-windows-panel
- Microsoft, Getting started with Edge Workspaces (old vs new): https://support.microsoft.com/edge/getting-started-with-microsoft-edge-workspaces
- Microsoft Learn, Edge Workspaces for admins: https://learn.microsoft.com/en-us/deployedge/microsoft-edge-workspaces
- Microsoft Q&A, workspaces gone after update: https://learn.microsoft.com/en-us/answers/questions/5825522/workspaces-are-gone-with-the-new-update
- Mozilla, WebExtensions and tab groups (2025-04-30): https://blog.mozilla.org/addons/2025/04/30/webextensions-support-for-tab-groups/
- Mozilla, native Containers in Firefox 153: https://blog.mozilla.org/firefox/firefox-containers-preview/
- Mozilla, Firefox profiles: https://blog.mozilla.org/firefox/profile-management/
- gHacks, Firefox profile manager rollout (2025-10-08): https://www.ghacks.net/2025/10/08/mozilla-to-roll-out-firefoxs-new-profile-management-menu-from-next-week/
- Apple, Use profiles in Safari on Mac: https://support.apple.com/en-au/105100
- Google, tab updates (2024-09): https://blog.google/products/chrome/google-chrome-update-september-2024/
- Chrome Unboxed, Chrome 120 saved groups: https://chromeunboxed.com/chrome-120-arrives-saved-tab-groups-enhanced-safety-check-perfromance/
- Opera, Workspaces: https://opera.com/features/workspaces
- SigmaOS docs, workspaces: https://docs.sigmaos.com/tutorial/workspaces
- Kagi help, Orion profiles: https://help.kagi.com/orion/features/profiles.html

## Build machines

| Machine | CPU | RAM | Use |
| --- | --- | --- | --- |
| Laptop (Ryzen AI 9 HX 370, Radeon 890M) | 12 cores / 24 threads | 30 GB | The x86_64 builder for now. A first build takes hours, and only 187 GB of disk was free on 2026-12-07 (a checkout plus output is about 100 GB) |
| Mac mini M2 Pro, Asahi Linux | 10–12 cores (arm64) | 16 GB | An arm64 builder and test box, and a 4th GPU driver for M0 (Apple AGX on Asahi's Vulkan). Check first: Chromium's build supports x64 Linux hosts officially, so an arm64 host means system clang, as Fedora's aarch64 builds do. Asahi uses 16K pages. 16 GB limits link parallelism |
| Steam Deck, running Dashi | 4 cores / 8 threads (Zen 2) | 16 GB shared with the GPU | Not a builder (a first build would take about a day). The low-end x86_64 + AMD test target: memory, battery, touch, gamepad |

### Expected build times (estimates, 2026-12-07; replace with measurements from M0)

Rough figures from typical reports for similar hardware, not measured here.
"Dev" is `is_component_build=true symbol_level=0`, no LTO. "Official" is
`is_official_build=true` (ThinLTO + PGO), the configuration for releases.

| | Laptop (HX 370, 30 GB) | Mac mini (M2 Pro, 16 GB, Asahi) | Steam Deck |
| --- | --- | --- | --- |
| First dev build | 2.5–4 h | 4–6 h | 12–20 h |
| Rebuild after editing our Ozone code | seconds to 2 min | a few minutes | 5–15 min |
| Official release build | 5–8 h (RAM-bound; LTO links want 20+ GB) | 8–12 h, or a failed link without swap | a day or more |

Also count: the first fetch, about 30–60 GB to download (`--no-history`),
which takes 30–90 min. ungoogled-chromium's pruning and domain substitution
take about 10–20 min. Every 4-week stable rebase is close to a full rebuild.
A rented 32+ core machine with 64–128 GB would do an official build in about
1–2 h, and a shared compiler cache (sccache, or siso's local cache) makes
repeat builds much faster.

### Faster development builds (researched 2026-12-07)

Data points found (forum reports, not official):
- Core Ultra 9 285K (24 cores), 64 GB: a full ungoogled-chromium build in
  2 h 03 min. Peak memory was up to 2.5 GB per compile task, which works out
  to about 8–10 jobs on 32 GB and 4–5 on 16 GB.
- Ryzen 9 3900X (12 cores / 24 threads), 32 GB, with ccache: about 2.5 h.
- A chromium-dev estimate: about 40 min on 80 cores with -j 72, and 6–7 h on a
  4-core laptop.

Memory is the laptop's limit, not cores: 30 GB means about 10–12 jobs. That
puts a first dev build of `chrome` at about 2–3 h.

What to do, most effective first:
1. **Build less.** M0 builds `content_shell`, not `chrome`, because the Ozone
   platform doesn't need Chrome's browser layer to prove presenting. Use
   `ozone_unittests` for the platform alone. Dev args: `is_debug=false`,
   `is_component_build=true`, `symbol_level=0` (or 1 for stack traces),
   `blink_symbol_level=0`, `v8_symbol_level=0`, and `enable_nacl=false` if
   the arg still exists. Build only the Ozone platforms in use (ours, plus
   Wayland for the fallback). Turn off features M0 doesn't use where the args
   exist (PDF, printing).
2. **Don't rebuild.** Keep one patched checkout and one out directory, and
   stay on the pinned stable during development. Rebasing pulls in most of
   the tree, so rebase only when a release needs it. Keep our code in
   self-contained directories (`ozone/platform/dashi`), so an edit relinks one
   shared library in seconds. Run ungoogled-chromium's pruning and domain
   substitution once per rebase, never per build.
3. **Siso's cache.** Siso replaced Ninja for external developers in 2025.
   Without remote execution, `autoninja` runs it offline with a local cache,
   so ccache isn't needed. `DEPOT_TOOLS_USE_VIRTUAL_BUILD_PATH=1` shares cache
   hits between checkouts or worktrees.
4. **The laptop itself.** Build on AC power with the performance power profile.
   Cap jobs to fit memory (about 12), and add zram or swap so a link spike
   doesn't trigger the OOM killer. Fetch with `--no-history` (disk is tight).
5. **More machines, later.** Siso speaks the Remote Execution API, so a
   self-hosted NativeLink (which documents Siso), Buildbarn or BuildBuddy can
   spread compiles. Gains show mostly with many parallel compiles. The Mac
   mini can't help x86_64 builds this way, because Chromium's toolchain
   binaries are x86_64. A rented 32+ core machine as builder or worker is the
   real speedup for release builds.
6. **Don't wait on Chromium to start.** Build sumi's dmabuf import against a
   small stand-in producer (a GBM/Vulkan program that draws frames and sends
   them over the same socket) while Chromium's first build runs.

Sources: Chromium's GN build configuration page and Linux build docs,
`docs/siso_tips.md`, the depot_tools commit enabling Siso's offline mode, the
2025 Siso PSA on chromium-dev, the FreeBSD forum thread "Insights from
building ungoogled-chromium on a modern desktop machine", and NativeLink's
docs.

## The VM and embeds

Checked 2026-12-07 with the stand-in producer (`tools/embed-producer`) and
mirin-metal-host in the Dashi VM (Venus, on the laptop's AMD 890M).

- In the guest, gbm allocates through virgl (the GL side of virtio-gpu),
  and mirin-metal-host renders through Venus (the Vulkan side). Venus can't
  import virgl's buffers. With tight rows (virgl's gbm packs them, 852 px →
  stride 3408) `vkCreateImage` returns
  `ERROR_INVALID_DRM_FORMAT_MODIFIER_PLANE_LAYOUT_EXT`. With rows padded to
  256 bytes, Venus aborts the process in `vkGetMemoryFdPropertiesKHR`
  (`vn_relax`), which no caller can catch. The VM's session was unharmed.
- Chromium's Ozone allocates through gbm too, so the VM can't show an
  embedded page as it stands. Embeds are checked on real hardware: the
  laptop (radv), the Deck, the Mac mini (Asahi).
- Possible ways in: a producer that allocates with Vulkan under Venus and
  exports a dmabuf (Venus to Venus), or a newer virglrenderer. Not tried.

## M0 first light (2026-12-08)

`content_shell --ozone-platform=dashi` in a mirin-metal-host window
(`scripts/run-embed`), on the laptop's own session (Radeon 890M, radv for
the host, ANGLE on Mesa's GL for Chromium, both on `renderD128`).

- It runs. The host connects, configures the window (1552×1152 px at 2×),
  and frames reach it with none dropped. A static page sends a handful of
  frames and then none, as it should. No amdgpu faults in `journalctl -k`
  across five runs.
- Rate: an animated page holds about 23–28 frames a second. That is the
  Metal window's limit, not the embed's: the laptop was in power-saver,
  and sumi holds every window to 30 frames a second then
  (`low_power_frame_interval`; also when the window isn't active). The host
  alone, flooded with updates, draws at the same 30 (25 and 41 ms frames,
  3 and 5 refreshes of the 120 Hz panel), while glxgears on the same
  session runs at 120. Measured with the host's `MIRIN_METAL_TRACE=1`
  embed lines (mirin bf13c88) and the producer's 2 s log: a frame arrives
  2 ms after a paint and waits for the next allowed paint; commit to ack
  averages 70 ms, two frames in flight.
- Out of power-saver (profile "performance", window active), the same page
  runs at 60 frames a second, none dropped after the first 2 s: a commit
  every 16.67 ms, the host drawing at the panel's 120 Hz (frames 8.3 ms
  apart), and frames acked 0.4 ms after commit on average (17 ms at most).
  The release chain costs nothing measurable, so the release stays as it
  is. When the window went inactive and off screen it drew once a second,
  as dashi-comp gives windows it doesn't show.
- 60, not 120, was Chromium's own pace: viz ticks at its default 60 Hz
  until presentation feedback says otherwise, and the platform said 60 Hz
  (`kAssumedInterval`). Fixed with a host message, `21 presented` (frame
  sequence, `CLOCK_MONOTONIC` time of its first paint, the display's
  refresh interval; mirin's `docs/metal.md`). `DashiWindow` turns it into
  the feedback of the frame it acks, with `kVSync`, and
  `SkiaOutputSurfaceImpl::BufferPresented` retimes viz's BeginFrames to it.
  The feedback of a frame acked before its paint (the first after idle)
  carries the ack's time without `kVSync`, as viz refuses a time before the
  draw. Measured on the same animation: 240 frames every 2 s, a commit
  every 8.33 ms, none dropped after startup, the host painting ~123 new
  frames a second, no amdgpu messages. Commit to ack is now ~15 ms (two
  host frames: N's paint, then N−1's release on the next), from 0.4 ms
  when the host had spare paints; that is the next latency to cut.
- What it took beyond the code written for it: ANGLE has to be told the
  native display is GBM (`PlatformGLEGLUtility` adds
  `EGL_PLATFORM_ANGLE_NATIVE_PLATFORM_TYPE_ANGLE = EGL_PLATFORM_GBM_KHR`).
  Without it ANGLE calls `eglGetDisplay(gbm_device)`, Mesa guesses Wayland
  and crashes the GPU process in `dri2_initialize_wayland`. And every Ozone
  platform must provide `CreateOzoneUIControlsTestHelper<Name>`, or
  content_shell doesn't link (its test support names one per platform).
- The laptop also has an NVIDIA GPU (`renderD129`); `renderD128` is the AMD
  one the host draws with, and the default.
- Video decodes in hardware (VA-API) on the host's GPU (qa's finding 9).
  The dashi platform hands its render node to the GPU process as
  `--render-node-override`, as Wayland's does with its compositor's. Without
  it, VA-API took the GPU Chrome guesses is active before GL starts. Here
  that's the NVIDIA one, which it skips (`Should skip nVidia device`), so
  video decoded in software. VA-API's NV12 frames are imported as plain
  dmabuf pixmaps (`gfx::NativePixmapDmaBuf`), because Mesa's GBM refuses
  to import NV12, and viz samples them through EGL. They never go to the
  host. Measurements, for a 1080p60 H.264 clip on the stand-in host:
  - with VA-API, `VaapiVideoDecoder` and 22 % of a core for all of Chrome;
  - before, `FFmpegVideoDecoder` and 47 %;
  - the same frames in both.
- Not seen with eyes yet: no screenshot tool is allowed on the owner's
  screen, the VM can't import the buffers, and the private-session route
  (`bench/shot.tsx`) needs KWin, which this machine doesn't have (Weston's
  headless backend has no seat, which sumi requires).
- Build: the first `content_shell` (12,875 steps at -j12) was split across
  three runs (the first cut short by the 2026-12-07 suspend; then 15 and 33
  min), so there is no clean cold time. A rebuild after editing our Ozone
  code takes seconds.
