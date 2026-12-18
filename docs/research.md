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

## M0 measurements (2026-12-11)

Measured overnight by the alpha's QA run on the laptop, on the Dev build.

The questions M0 asked of the alpha: how smooth the page is under scrolling,
what each frame costs, and how much memory Toasti takes against Helium.
Every figure here was measured on the alpha that is on `main` at the time of
the QA run (merges up to PR #52).

### The machine and the build

- Laptop: AMD Ryzen AI 9 HX 370 (Radeon 890M iGPU; there is also an RTX
  5070 Ti Mobile), 30 GB RAM, on AC power, platform profile `performance`.
- Display: eDP-1 at 120 Hz, the owner's live Dashi session (embeds can't
  be checked in the VM: `docs/research.md`, "The VM and embeds").
- Toasti: Chrome 158.0.8127.107 on the `dashi` Ozone platform, the **Dev**
  build (`chromium/src/out/Dev`: `is_debug=false`, a component build,
  `dcheck_always_on`, no symbols; `chromium/args/dev.gn`), shell run by Bun
  from the QA worktree. A component build with DCHECKs is slower and
  bigger than a shipping one, so these figures are upper bounds.
- Helium 0.21.3.1 (Chromium 157.0.8103.78), from `/opt/helium`.
- `journalctl -k` showed no amdgpu faults during any of the runs.

### Frame times while scrolling (120 Hz)

How it was measured: the page scrolls itself with a `requestAnimationFrame`
loop (`scrollBy(0, 6)` on each frame, for 6 s), so the input path is
left out and the figures are the page → viz → dmabuf → Metal present path.
Times are from the host's trace (`MIRIN_METAL_TRACE=1`): the wall-clock
time of each `embed: frame N … painted` line, i.e. present to present as
Metal paints the page's buffer. A frame is **late** when it comes more
than 12.5 ms (1.5 vsyncs) after the previous one. Host render and frame
times are the trace's `render … took X ms, frame Y ms`. CPU per frame is
`/proc/<pid>/stat` utime+stime for each process over the run, divided by
the frames painted.

| Page | Frames painted | Rate | Interval p50 / p95 / p99 / max (ms) | Late (> 12.5 ms) |
|---|---|---|---|---|
| QA long page (600 lines of text, local) | 719 | 120.1/s | 8.3 / 9.0 / 9.7 / 13.5 | 1 (0.1 %) |
| Wikipedia, "Bogotá" (other tabs idle) | 646 | 107.8/s | 8.4 / 16.5 / 19.9 / 35.6 | 68 (10.5 %) |
| Wikipedia, "Bogotá", YouTube 4K60 playing in another tab | 2 runs | 93.6/s, 107.3/s | — | — |

Host cost per frame (QA long page): render p50 0.05 ms; host frame p50 0.29
ms, p95 0.58 ms. The Metal side is not where frames are lost.

CPU time per painted frame (ms of CPU, all cores):

| Process | QA long page | Wikipedia |
|---|---|---|
| Renderer (the page) | 2.44 | 11.99 |
| GPU process (viz) | 1.45 | 1.91 |
| mirin-metal-host | 0.80 | 1.06 |
| Chrome's browser process | 0.33 | 0.41 |
| Shell (Bun, React) | 0.07 | — (negligible) |
| **Total** | **5.10** | **15.40** |

Chrome's own frame stats (`dashi_window.cc`, every 2 s) agreed: about 210 to
230 frames sent to the host per 2 s, 0 dropped by the platform, and commit
to ack about 12 to 15 ms (two frames in flight).

Reading: a light page holds 120 Hz with one late frame in 719. On Wikipedia
the late frames come from the renderer (12 ms of its CPU per frame against a
8.3 ms budget), not from the Ozone platform or Metal, whose share stays at
about 2 to 3 ms per frame. That is a component build with DCHECKs; an official
build should be measured before reading more into the Wikipedia figure.

YouTube 4K60 (H.264/VP9 via MSE) played with 2 dropped video frames out of
about 1165 (`getVideoPlaybackQuality()`).

### Compositor scrolling (closer to a wheel or touchpad)

The table above scrolls from the page's main thread. A wheel, touchpad or keyboard scroll in
Chrome runs on the compositor thread instead, so it keeps going while the main thread is busy.
The QA harness can't send wheel events into the embed, so this is the next closest thing: the
page called `scrollBy({top: 1200, behavior: "smooth"})` every 500 ms for 6 s. That is an animation
Chrome runs on the compositor thread, without the main thread. Frames are the host's painted
frames, as above. Measured at 04:49 on the Chrome linked at 04:28.

| Page | Painted frames | Rate | Interval p50 / p95 / p99 / max (ms) | Late (> 12.5 ms) |
|---|---|---|---|---|
| QA long page | 719 | 119.9/s | 8.3 / 9.1 / 9.8 / 20.8 | 1 (0.1 %) |
| Wikipedia, "Bogotá", run 1 | 701 | 115.1/s | 8.3 / 9.5 / 17.0 / 17.1 | 31 (4.4 %) |
| Wikipedia, "Bogotá", run 2 | 693 | 114.2/s | 8.3 / 16.0 / 16.9 / 17.8 | 36 (5.2 %) |

On Wikipedia, half as many frames are late as with the main-thread scroll (4–5 % against 10.5 %),
and no gap is longer than about two vsyncs (max 17.8 ms against 35.6 ms). The host's own cost
stays small: render p50 0.08 ms, frame p50 0.42 ms.

### GPU time per frame

Measured at 04:47 on the Chrome linked at 04:28, from the kernel rather than the traces: amdgpu
reports each process's busy time on the graphics engine in `/proc/<pid>/fdinfo/*`
(`drm-engine-gfx`, in ns). The counters were read for the Metal host and for Chrome's GPU process
before and after each 6 s scroll (`scroll.js`, as above), and the difference was divided by the
page's `requestAnimationFrame` frames. The GPU process runs viz, which rasterizes and composites
the page; the host draws the shell and the page's buffer.

| Page | Frames in 6 s | Metal host GPU / frame | Chrome GPU process / frame | Both |
|---|---|---|---|---|
| QA long page (`long.html`, 600 paragraphs) | 719, 722 | 0.50 ms | 0.85 ms | 1.35 ms |
| Wikipedia, "Bogotá" | 586, 661 | 0.55 ms | 1.10 ms | 1.65 ms |
| Idle, nothing moving (6.3 s) | — | 0 ms | 8 ms in total | — |

The GPU is far from the limit: at most about 1.7 ms of the 8.3 ms a 120 Hz frame has, so about
20 %. Wikipedia's late frames (above) come from the CPU side (the renderer's own work in this
DCHECK build), not the GPU. With nothing moving, neither process uses the GPU, so an idle
Toasti costs no GPU time.

### Not measured

- **60 Hz**: switching the panel to 60 Hz changes the owner's live
  compositor session, which the brief rules out (never run a compositor
  change on the host session). The 120 Hz figures are the stricter case.
  To do on the Deck or the Mac mini.
- **GPU time per frame by GPU timestamps**: neither trace records them. It's measured above from
  the kernel's per-process GPU busy time instead ("GPU time per frame").
- Scrolling by real input (wheel or touchpad): the QA harness can't send wheel events into the
  embed. Compositor scrolling above is the closest stand-in.

### Memory against Helium

How it was measured: each browser launched with a throwaway profile on the
same three pages (Wikipedia "Bogotá", github.com, news.ycombinator.com),
measured 30 to 50 s after launch with nothing else open, then closed by
PID. RSS is summed over every process in the tree; because Chrome's
processes share most of their pages, RSS counts the shared pages once per
process, so PSS (`/proc/<pid>/smaps_rollup`) is the honest total.

| Browser | Processes | RSS summed | PSS summed |
|---|---|---|---|
| Helium 0.21.3.1 | 14 | 1830 to 1854 MB (2056 MB at first) | 629 to 669 MB (882 MB at first) |
| Toasti, Chrome of 03:00 (before engine2's #55 and #57) | 18 (16 Chrome + host + shell) | 3807 to 4073 MB | 1207 to 1246 MB |
| **Toasti, Chrome of 03:42 (with #55 and #57)** | 14 to 15 | 3343 to 3537 MB | **928 to 933 MB** |
| Helium 0.21.3.1, again at 05:01 | 14 | 1835 to 1853 MB (2141 MB once) | 656 to 676 MB (963 MB once) |
| **Toasti, Chrome of 04:28 (with #62, #64, #66), at 04:59** | 14 | 3175 to 3211 MB | **1053 to 1088 MB** |

On the Chrome built at 03:42, with engine2's fixes for findings 2 and 3
(no Helium extension forced by the system policy, no Chrome new tab page
behind Toasti's), Toasti takes about **1.45× Helium's PSS** (about 930 MB
against about 650 MB): browser process 218 (150 private), the three pages'
renderers 161, 134 and 83, GPU process 78, network service 61, three small
renderers 48, 25 and 25, no extension processes. Before those fixes it was
about 1.9× (about 1240 MB). Its parts then, PSS with private memory in
brackets, in MB:

| Toasti process | PSS (private) |
|---|---|
| Chrome's browser process | 279 (235) |
| The three pages' renderers | 169 (122), 142 (93), 102 (60) |
| Other renderers (Chrome's own NTP behind Toasti's, a spare) | 61 (22), 30 (12), 30 (12) |
| Two extension renderers (one at least is Dashi's Helium extension, forced by `/etc/chromium/policies`: qa-findings, "For engine2" 2) | 41 (17), 41 (17) |
| GPU process | 96 (66) |
| Network service | 78 (52) |
| Storage service | 15 (6) |
| Zygotes | 37, 25, 5 (2, 0, 0) |
| mirin-metal-host | 35 (31) |
| Shell (Bun) | 28 to 29 |

**On the Chrome of 04:28 it's about 1.6× Helium** (about 1070 MB against about 665 MB, measured
within three minutes of each other). The renderers are about the same as at 03:42 (151, 142, 82,
67 and 37 MB; GPU process 98, network service 72). The browser process grew from 218 MB PSS (150
private) to 263 (217 private). A likely cause, not confirmed: #66 builds with
`disable_fieldtrial_testing_config`, which also drops the testing config's memory experiments
(PartitionAlloc and others) along with its AI ones. Comparing `chrome://version`'s variations, or
a build with only that arg changed, would settle it.

Most of the gap is the build, not the design: the Dev build is a
**component build with DCHECKs** (hundreds of shared libraries, each with
its own relocations and data in every process, and the DCHECK bookkeeping),
against Helium's official, monolithic build. The browser process alone is
235 MB private. Toasti's own parts, the host and the shell, are about 65 MB
together. The two extension processes and Chrome's NTP behind Toasti's are gone with
#55 and #57.
Measure again on a non-component (`is_component_build=false`), official
build before comparing with Helium for real.

### Memory over time (leak check)

A 12-minute soak on one Toasti (7 tabs, one of them YouTube): each minute a
script opened a page, switched tabs and closed one (`soak.sh`), and the
memory of the shell, the host and Chrome's tree was sampled.

| Time | Shell RSS / PSS | Host RSS / PSS | Chrome processes | Chrome RSS / PSS | Chrome browser process RSS |
|---|---|---|---|---|---|
| 03:18:55 | 52 / 24 MB | 66 / 35 MB | 19 | 4924 / 1278 MB | 480 MB |
| 03:20:01 | 63 / 35 MB | 66 / 35 MB | 22 | 5947 / 1466 MB | 519 MB |
| 03:21:07 | 61 / 33 MB | 66 / 34 MB | 22 | 5956 / 1459 MB | 520 MB |
| 03:22:13 | 60 / 32 MB | 66 / 34 MB | 22 | 5917 / 1387 MB | 518 MB |
| 03:23:19 | 62 / 34 MB | 66 / 34 MB | 22 | 5920 / 1270 MB | 517 MB |
| 03:24:25 | 65 / 37 MB | 66 / 35 MB | 22 | 5922 / 1470 MB | 515 MB |
| 03:25:31 | 66 / 39 MB | 66 / 35 MB | 22 | 5924 / 1460 MB | 515 MB |
| 03:26:36 | 67 / 39 MB | 66 / 35 MB | 22 | 5925 / 1260 MB | 514 MB |
| 03:27:43 | 68 / 40 MB | 66 / 34 MB | 22 | 5918 / 1255 MB | 514 MB |
| 03:28:49 | 62 / 34 MB | 66 / 35 MB | 22 | 5912 / 1453 MB | 513 MB |
| 03:29:55 | 63 / 35 MB | 66 / 34 MB | 22 | 5911 / 1264 MB | 513 MB |
| 03:31:01 | 64 / 34 MB | 66 / 24 MB | 22 | 5913 / 1259 MB | 514 MB |

55 open, switch and close cycles in 12 minutes. **No leak found**: the
shell stays between 60 and 68 MB RSS (its PSS rises to 40 MB, then drops back to 34 MB
when the JavaScript heap is collected), the host is flat at 66 MB, and
Chrome's total moves between about 1250 and 1470 MB PSS as tabs open and
close, with its browser process slowly shrinking (520 → 513 MB RSS). The
first sample is lower because the soak's tabs hadn't opened yet.

### Memory while video plays (leak check, frame path)

An 11-minute soak on the Chrome linked at 04:08: a 1080p60 H.264 clip (10 s, local, `loop`, muted)
played in the shown tab, and once a minute the memory and the video's own counters
(`getVideoPlaybackQuality`) were sampled. About 3,600 frames a minute went from Chrome to the
Metal host as dmabufs, so this checks the frame path, which the tab soak above didn't.

| Time | Shell RSS / PSS | Host RSS / PSS | Chrome RSS / PSS (17 procs) | Browser process RSS | Frames decoded / dropped |
|---|---|---|---|---|---|
| 04:16:31 | 60 / 34 MB | 66 / 33 MB | 4494 / 842 MB | 485 MB | 814 / 72 |
| 04:18:32 | 61 / 34 MB | 66 / 33 MB | 4490 / 916 MB | 485 MB | 8056 / 696 |
| 04:20:33 | 60 / 34 MB | 66 / 34 MB | 4491 / 1116 MB | 485 MB | 15298 / 1317 |
| 04:22:34 | 61 / 34 MB | 66 / 33 MB | 4491 / 840 MB | 485 MB | 22539 / 1947 |
| 04:23:35 | 61 / 33 MB | 66 / 34 MB | 4496 / 1118 MB | 484 MB | 26181 / 2244 |
| 04:24:36 | 36 / 26 MB | 20 / 16 MB | 1555 / 660 MB | 207 MB | 29792 / 2595 |
| 04:26:37 | 42 / 30 MB | 25 / 21 MB | 1637 / 773 MB | 228 MB | 37027 / 3216 |
| 04:27:37 | 44 / 31 MB | 25 / 21 MB | 1638 / 774 MB | 229 MB | 40643 / 3522 |

**No leak in the frame path**: the shell, the host and Chrome stay flat through 40,000 frames.
Chrome's PSS moves between 840 and 1120 MB because the buffers are shared between processes.
At 04:24 every process dropped at once: the system reclaimed memory (swap was full, 8 GB of 8,
from the night's other builds), so that drop isn't Toasti's doing.

**Dropped frames: about 8 %, steadily** (5 a second, not at the loop's seam). The video is
decoded in software: the clip's renderer uses about 48 % of a core, and VA-API isn't used on the
dashi platform (engine2, `qa-findings.md` 9). Chrome ran at nice 5 under the QA harness, and the
machine was swapping, so a person's run should drop fewer. YouTube 4K60 dropped 2 frames in
about 1165 earlier in the night.

### Video decoding on the GPU (after engine2's #67, 06:12)

The same 1080p60 H.264 file (`www/video.html`, muted, `loop`), shown tab, Chrome of 04:32 (with
#67, `--render-node-override=/dev/dri/renderD128` on its GPU process), Chrome not reniced:

| | Software decode (03:00, before #67) | VA-API (06:12) |
| --- | --- | --- |
| CPU | renderer about 48 % of a core | whole Chrome tree 41 % of a core |
| Dropped frames | 8.7 % (3,522 of 40,643, nice 5, swap full) | 2.7 % (74 of 2,725) |
| GPU video engine | none | 27 % busy (`drm-engine-enc`, 1,349 ms in 5 s) |
| GPU GFX | | 6 % (314 ms in 5 s) |

The two runs differ in more than the decoder (nice, swap, length), so the drop rates aren't a
clean comparison. The CPU now goes to compositing, the renderer and the browser process, not decoding.

### Method files

The scripts (`mem.sh`, `treemem.sh`, `cpu.py`, `frames.py`, `scroll.js`,
`soak.sh`, `vidsoak.sh`, `gpu.sh`) were QA scratch and aren't in the repo; each is described above
in enough detail to be done again.

## Build machines

| Machine | CPU | RAM | Use |
| --- | --- | --- | --- |
| Laptop (Ryzen AI 9 HX 370, Radeon 890M) | 12 cores / 24 threads | 30 GB | The x86_64 builder for now. A first build takes hours, and only 187 GB of disk was free on 2026-12-07 (a checkout plus output is about 100 GB) |
| Mac mini M2 Pro, Fedora 45 on Asahi's kernel | 10 cores (arm64: 6 performance, 4 efficiency) | 16 GB | The arm64 builder and test box since 2026-12-18 ("An arm64 host", below): Chromium has no toolchain for an arm64 Linux host, so it builds with the system's clang and an upstream Rust nightly. 16K pages. A 4th GPU driver for M0 (Apple AGX on Asahi's Vulkan) |
| Steam Deck, running Dashi | 4 cores / 8 threads (Zen 2) | 16 GB shared with the GPU | Not a builder (a first build would take about a day). The low-end x86_64 + AMD test target: memory, battery, touch, gamepad |

### Expected build times (estimates, 2026-12-07; replace with measurements from M0)

Rough figures from typical reports for similar hardware, not measured here,
but for the Mac mini's official build, which is measured (2026-12-18, "An
arm64 host").
"Dev" is `is_component_build=true symbol_level=0`, no LTO. "Official" is
`is_official_build=true` (ThinLTO + PGO), the configuration for releases.

| | Laptop (HX 370, 30 GB) | Mac mini (M2 Pro, 16 GB, Asahi) | Steam Deck |
| --- | --- | --- | --- |
| First dev build | 2.5–4 h | 4–6 h | 12–20 h |
| Rebuild after editing our Ozone code | seconds to 2 min | a few minutes | 5–15 min |
| Official release build | 5–8 h (RAM-bound; LTO links want 20+ GB) | **3 h 53 min measured**, with 5 jobs; the links fit in memory (the estimate was 8–12 h, or a failed link without swap) | a day or more |

Also count: the first fetch, about 30–60 GB to download (`--no-history`),
which takes 30–90 min (measured on the Mac mini: 28 GB in 5 min 10 s, hooks
included, on a fast line). ungoogled-chromium's pruning and domain substitution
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

### An arm64 host (2026-12-18)

The perf build (`chromium/args/perf.gn`: official, ThinLTO, CFI, PGO) of
`chrome` for arm64, built on the Mac mini itself. No patch to Chromium was
needed; everything is in `scripts/host-toolchain` and two args files.

**What Chromium brings for an arm64 Linux host, and what it doesn't.**
`gclient sync` and the hooks run without error. They bring arm64 builds of
gn, ninja, siso, gperf, python and devtools' esbuild, and the arm64 Debian
sysroot. They bring x86_64 builds only of clang (`llvmorg-24-init`, a trunk
snapshot), the Rust toolchain (a rust-lang/rust commit of 2026-10-15, with
bindgen, libclang and Crubit's `cc_bindings_from_rs`), node (v24.12.0), the
TypeScript compiler (`tsc` 7.0.2, the native one) and clang-format.
`scripts/host-toolchain` puts arm64 ones in `chromium/host` (ignored by git):

| Tool | From | Why this one |
| --- | --- | --- |
| clang, lld, llvm-* | Fedora 45's 23.1.6 (`dnf install clang lld llvm compiler-rt bindgen-cli`), linked into `chromium/host/clang` in the layout of Chromium's package (`clang_base_path`, `clang_version = "23"`) | One release behind Chromium's snapshot, and enough: the only sign is a warning on every compile (`-Wno-stringop-overread` is unknown to it). Fedora builds its own Chromium 158 for aarch64 with it |
| Rust | upstream's nightly of 2026-10-16 from static.rust-lang.org, checked against its manifest's digests (`RUST_NIGHTLY` in `chromium/VERSION`; `rust_sysroot_absolute`) | The first nightly that holds Chromium's commit (142 commits after it). Fedora's rustc 1.100 is older than the pin and has no `rustc-dev`, which Crubit links: Fedora's spec builds rustc from source for that |
| Crubit | `cc_bindings_from_rs` built with that nightly from the revision Chromium pins, the way `tools/rust/build_crubit.py` does (20 s) | Chromium 158 needs it (CBOR, the QR code generator). `rs_bindings_from_cc` is not built: nothing uses it yet |
| bindgen | Fedora's `bindgen-cli` 0.72.1 and libclang 23 | |
| node, tsc | nodejs.org's `linux-arm64` v24.12.0 and npm's `@typescript/typescript-linux-arm64` 7.0.2, each checked against its published digest, in place of the x86_64 binaries in the tree | The versions Chromium pins: its build checks node's |
| libclang for V8's metagen | Fedora's, in place of `third_party/llvm-libclang/lib/libclang.so` | Chromium's Python bindings load it; they work with libclang 23 |

Fedora's `chromium.spec` (158.0.8127.107, its dist-git) was the reference
for which tools are missing and which GN args a system toolchain takes.
Nothing is copied from it, and its patches weren't needed: Toasti keeps
Chromium's sysroot, libc++ and bundled libraries, where Fedora uses the
system's.

**Args.** `scripts/build-chromium` adds, on an arm64 host,
`chromium/args/host-arm64.gn` (`target_cpu = "arm64"`,
`clang_use_chrome_plugins = false`, four more libraries of the prebuilt
Rust standard library), `chromium/args/<config>-arm64.gn` when there is one,
and the tools' paths. Against `perf.gn` on x86_64:

- **Kept:** `is_official_build`, ThinLTO (C++ and Rust in one LTO: the
  nightly's LLVM is 23.1.4, the system's lld 23.1.6), `-O2`,
  `-fwhole-program-vtables`, PAC/BTI (`-mbranch-protection=standard`).
- **CFI: kept, asked for.** `is_cfi` defaults to on for official x64 Linux
  only, so `perf-arm64.gn` sets it. It is `cfi-vcall`: virtual calls are
  checked, as on x64 Linux. Calls through function pointers (`cfi-icall`)
  are not: that check's default is x64 Linux only, and it was left there.
- **PGO: kept, with a caveat.** There is no profile for arm64 Linux:
  Chromium's own build files give every Linux target the `linux` profile,
  recorded on x64, and clang 23 reads it. Most of it applies, since the
  profile is matched per function on the compiler's IR: in four files
  sampled, 0 to 11 % of the functions lost their counts to a hash mismatch
  (46 of 417 in `base/values.cc`, 15 of 704 in V8's `heap.cc`, 19 of 730 in
  `cc`'s `layer_tree_host_impl.cc`, none in Blink's `layout_block_flow.cc`),
  from the other architecture and the older clang together. How much speed
  that leaves against an x64 build was not measured.
- **Dropped:** Chromium's clang plugins (warnings only: the system's clang
  has none), and V8's builtins profile (V8 has them for x64 and x86 only, so
  no arm64 build of Chrome has it either).
- The Rust standard library is the nightly's prebuilt one, not one built
  from source with Chromium's flags, as with any `rust_sysroot_absolute`.

**16K pages.** Nothing to set. PartitionAlloc reads the page size at run
time on arm64 Linux, V8 supports 4K, 16K and 64K there, and lld aligns the
binary's segments to 64K.

**Measured** (Mac mini M2 Pro, 16 GB, 8 GB zram; a 6 GB QEMU VM and other
builds ran beside it; the build at `nice 10`, idle IO, on the six performance
cores, `DASHI_BUILD_JOBS=5`):

| | |
| --- | --- |
| Fetch and hooks | 5 min 10 s, 28 GB in `chromium/src` |
| Host tools (`scripts/host-toolchain`) | 2 min 4 s, 1.8 GB in `chromium/host` |
| `scripts/build-chromium perf chrome` | 3 h 53 min of wall time in three runs (two stopped at a failure and resumed), 19 h 36 min of CPU, about 86,700 steps |
| The last link (`chrome`, ThinLTO with 6 threads) | 14 min 14 s; `v8_context_snapshot_generator`, the other big one, 5 min 28 s |
| Memory | 9.7 GB at the build's peak, 3.6 GB of it swapped. A 32 GB swap file was added for the links and wasn't needed: zram was enough |
| Disk | 39 GB in `chromium/src` afterwards, 11 GB of it `out/Perf` |
| `out/Perf/chrome` | 506 MB as built (`symbol_level = 0`, not stripped), 287 MB stripped; 222 MB of code |

More than 5 jobs was not tried: with the VM running, 4 to 5 GB stayed
available during the compile. Alone on the machine, 6 to 8 jobs should fit.

**Checked** on the Mac mini, with no window opened: `chrome --version`
(`Chromium 158.0.8127.107`); `--headless --ozone-platform=headless
--dump-dom` of a local file and of a `data:` address with JavaScript, the
sandbox on; a screenshot through the GPU process; a page that runs
recursion, a typed array sort, a `Map`, a regular expression and WebAssembly
(V8 under 16K pages); `--ozone-platform=dashi`, which starts and listens on
its embed socket where an unknown platform's name ends Chrome at once; and
the engine tests (`TOASTI_ENGINE_TESTS=1 bun test test/engine` with
`CHROMIUM_OUT` at `out/Perf`: 36 pass), which drive this Chrome through the
bridge.

**Not checked:** the browser in a Metal window on this machine (embeds on
Apple's GPU, input, video), Speedometer or any speed against the x64 build,
Widevine, and a CFI violation's report. A `dev` build was not made here.

## The clipboard (2026-12-17)

Checked in a private compositor with real input serials: a headless Weston,
Xwayland on it, and a second Weston (its x11 backend) for Toasti, driven
by XTEST, so its presses carried serials the compositor issued. Before the
change a page's copy never reached `wl-paste`, and `wl-copy`'s text never
reached a page's paste; Chrome pasted only its own copies
(`ClipboardNonBacked`, since the dashi platform had no
`GetPlatformClipboard`). The shell's own "Copy clean link" did publish with
a real press: the testers' failure there came from simulated input, which
carries no serial.

Now `host/dashi_clipboard.cc` is the platform's clipboard, over the embed
link (mirin's `docs/metal.md`, "Embedded surfaces", kinds 6–8, 26 and
27). A copy goes to the host whole, in a memfd, and the host publishes it
with the person's last press in the window; a paste is read from the
owner into a pipe, off the UI thread (5 s without a byte ends it, 64 MiB at
most). The clipboard and the primary selection (middle-click paste) both
work this way; text, HTML, PNG and file lists (`text/uri-list`) are just
MIME types. A copy marked confidential (a password's Copy) carries
`x-kde-passwordManagerHint: secret`, which Dashi's and KDE's histories
skip (`chromium/patches/toasti/0024-…`). With an older host, an X11 host,
or a host that refuses an offer (no press yet), copies stay inside
Chrome, as before.

A copy lasts as long as the Metal host. Keeping it after Toasti quits
needs a clipboard manager that takes it over (KDE's, GNOME's): Dashi's
compositor gives the data-control protocols only to its shell, so the
host can't hand it on there. Dashi's clipboard history is the place for it.

## The VM and embeds

Update, 2026-12-12. The limitation below applies to GPU buffer import.
With the SHM1-capable mirin host and `bin/toasti -- --disable-gpu`, the
Dashi VM displayed a live Chromium page at 1.75× and accepted clicks and
typing via Dashi MCP. Its Metal renderer still used the VM's graphics stack.
See [software compositing](bridge.md#software-compositing).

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
- VP9 and AV1 crashed the GPU process on their first frame in `out/Dev`
  (2026-12-11, YouTube): a call through a null pointer in
  `ScopedVABuffer::~ScopedVABuffer`. A component build linked VA-API's
  source sets, with their libva stubs, into three libraries
  (`libmedia_gpu`, `libcontent` through `media/gpu/sandbox`, and
  `libcomponents_viz_service`). `VaapiWrapper::PreSandboxInitialization`
  is exported, so only the copy the loader binds it to loads libva, and
  code that calls its own library's stubs directly (VP9's delegate, in
  `libmedia_gpu`) jumps through a null `vaDestroyBuffer_ptr`. H.264 happened
  not to. `chromium/patches/toasti/0011-…` makes those two reach VA-API
  through `//media/gpu`, so it's linked once. Static (Perf, shipping)
  builds were never affected.
- Not seen with eyes yet: no screenshot tool is allowed on the owner's
  screen, the VM can't import the buffers, and the private-session route
  (`bench/shot.tsx`) needs KWin, which this machine doesn't have (Weston's
  headless backend has no seat, which sumi requires).
- Build: the first `content_shell` (12,875 steps at -j12) was split across
  three runs (the first cut short by the 2026-12-07 suspend; then 15 and 33
  min), so there is no clean cold time. A rebuild after editing our Ozone
  code takes seconds.
