# Decisions

The plan page (`plan.html`) shows these with mockups. This file keeps the
record, with dates and reasons.

## Decided

| Date | Decision | Why |
| --- | --- | --- |
| 2026-12-07 | Build a new MIT browser as Dashi's flagship, replacing Helium as the default | It gives the browser full access to the OS. Like Ardia and Melon, but MIT |
| 2026-12-07 | Draw as much of it with mirin Metal as possible | The owner's goal: Metal draws everything but the page |
| 2026-12-07 | Use our own Chromium build, **not CEF** | The owner's choice. CEF was proposed first (prebuilt binaries, mirin already pins cef-rs 148). Chromium gives full control: codecs as a build flag, Web Store extensions, Widevine via the component updater, ungoogled patches |
| 2026-12-07 | Base on ungoogled-chromium, never Helium | ungoogled-chromium's patches are BSD-3. Helium's are GPL-3.0, and they're why Ardia's build is GPL |
| 2026-12-07 | Plans are pages with mockups (`plan.html`, published as an Artifact), not Markdown | The owner's preference |
| 2026-12-07 | Start M0 on the recommendations: the Ozone platform first (decision 1's recommendation, which M0 tests) | The owner said "let's build". Decisions 2–4 don't block M0 |
| 2026-12-08 | **Decision 2: keep Chrome's browser layer**, its Views UI swapped for a bridge to Metal | The owner took the recommendation: extensions and the Web Store, profiles, downloads and permissions come with it. Builds the `chrome` target |
| 2026-12-08 | **Decision 3: the Metal UI lives here**, in `packages/browser` | The owner took the recommendation: engine and UI change in one PR. It can move to dashiOS later |
| 2026-12-08 | The UI starts as the M2 shell from the plan's mockups, on stub data, wired up piece by piece after | The owner's choice over an M1 toolbar wired first: see the whole look sooner |
| 2026-12-08 | **Dashi first, not Dashi only**: the browser runs on macOS, Windows and other Linux desktops too | The owner's words: "this browser is not dashi exclusive, is dashi first but multiplatform". Dashi's channels (vault, actions, agents) are features found at run time with fallbacks; window controls are the platform's (Metal's `useWindowChrome`); the Ozone platform is Linux's way to present, and macOS and Windows get theirs (sumi's surfaces) later |
| 2026-12-08 | **Decision 4, the name: Toasti**, and its mascot is a toast | The owner's words: "browser name is toasti, yes, the mascot is a toasy". The color is still open. Internal names (the `dashi` Ozone platform, the `dashi` C++ namespace, the repo) stay for now |
| 2026-12-09 | **Light and dark, frosted glass, and a sidebar that hides** (the plan's appearance mockup, https://claude.ai/artifact/1i2JxRpcfxWrVFRWWk6gRz) | The owner's words: "lets add light/dark mode and frosted glass, also collapse the left sidebar and autohide", then "yes frosted glass everywhere, use your better judgement". A theme setting (`system`, the default, follows the desktop through mirin's `useWindowAppearance`; `light`; `dark`), switched from the command bar ("Theme: …") or kept with `--light`/`--dark`, and Chrome told it so pages match. Glass (Dashi's Frost) behind the sidebar and the gutter (`regular`), the floating sidebar and the command bar (`thick`); the page stays opaque, and without glass the views paint their solid twins. The sidebar hides with the button left of Back or ❖S and floats out over the page from the window's left edge, without resizing Chrome |
| 2026-12-09 | **The sidebar slides** as it hides, pins and floats out, eased by the host (mirin's `transitionMs`, mirin PR #84) | The owner's words, after "no slide" was reported: "lets work on this". One sidebar stays in a layer at the window's left edge and moves off the window and back (~180 ms out of the edge, ~140 ms back), changing between its pinned and floating looks only off the window. The page moves once per hide or show, never per frame: showing a pinned sidebar narrows the page first, hiding it widens the page once the sidebar has gone, and a peek never resizes Chrome. A host without `motion` moves it at once (`packages/browser/src/shell/slide.ts`) |
| 2026-12-09 | **The sidebar's glass is the person's**: frosted or solid, a tint, its opacity and blur, kept in a settings file (`docs/settings.md`; the glass mockup, https://claude.ai/artifact/1i2JxRpcfxWrVFRWWk6gRz `GlassTint`) | The owner's words: "let customize the frosted glass sidebar, like colors, opacity, also current frosted glass opacity i dont like it, i want like a dark frosted and a white frosted depending in the theme color by default", then "beware of contrast, also add option to toggle on or off frosted glass". Auto is a white frost (58%) in Light and a graphite one (62%) in Dark, replacing the warm tint; six more tints, opacity 35–95%, blur thin/regular/thick, and a switch to go solid. Words pick dark or light ink by WCAG contrast on the surface's color and are deepened to keep 4.5:1. The theme, the glass and the sidebar's pinning are kept in `settings.json` in the platform's config folder, Toasti's first saved state |
| 2026-12-09 | **The person's tint is the whole tint** (Dashi's untinted glass, dashi-chrome-v1 version 5; mirin's `materialTint: false`, PR #86; Dashi decisions D1440–D1449) | Under Toasti's tint Dashi drew each level's own tint (42–72%, raised by its contrast floor), so low opacities couldn't get clearer, colours washed toward white or graphite, and Graphite in Light got white under it. Where `useWindowGlass().untinted` says the compositor can, the window's background, the floating sidebar, the command bar and the Sidebar glass panel ask for their level without its tint: the blur, lift, grain and edges stay, and the person's tint at its opacity is all there is, which is exactly the mockup's look, so the defaults (58% white, 62% graphite, 40% for a colour) stay. With Dashi's floor gone, the words are read over the tint on the compositor's `tone` of the backdrop instead of a fixed stand-in, so body text keeps 4.5:1 and secondary 3:1 over a black or a white backdrop at every opacity. On an older Dashi nothing changes |
| 2026-12-09 | **Toasti exposes an MCP server for agents, with DevTools access** (`docs/agents.md`) | The owner's words: "the browser should expose an mcp so agents like dashi and other can manipulated and also access to some chrome dev tools, to super power the dev and control experience". `toasti mcp` (stdio) joins the running Toasti over a per-user 0600 socket, never a network port; Dashi's tools keep their names; DevTools (console, network, inspect, emulation, traces, script) come as scopes granted once, not a prompt per call; vault secrets never reach agents. How it's reached and what's left are decisions 5–11 below |
| 2026-12-09 | **Toasti's logo is Tostada, the border collie made of toast, peeking over a search box** (the logo canvas, https://claude.ai/artifact/1rt5j5ywj71ygdYht9mH7z; the drawings in `packages/browser/assets/icon/`) | The owner's words: "here is the logo for dashi toasti". Over the search box is the icon everyone gets; Planet and 8-bit are optional icons picked in Settings › App icon. Each has light and dark versions that follow the system, and a classic (boring) mode with no mascot, only toast with her paw print burned in: twelve drawings. Settings › App icon is drawn on the logo canvas and isn't built yet. Then "new browser icons", and "new logo is different": the drawings follow the logo canvas as it is now, and the owner kept "Default · Over the search box" as the logo, with Planet and 8-bit as extras. The macOS layers cut from the earlier drawings were removed; the canvas's flat butter-tile glyphs (04 Toasti-chan, 05 Tostada) weren't chosen. Then "i did a last update": macOS layers cut from the current drawings, without grain, texture or glow (Liquid Glass adds its own; SVG filters don't import), the background as Icon Composer's fill (`macos/`) |

## Open

1. **How Chromium presents into Metal.** Recommended: a new Ozone platform,
   `ozone/platform/dashi`. A browser "window" is a rectangle inside a Metal
   window, viz draws into GBM buffers that mirin-metal-host shows, and input
   comes from the host. There's no capture and no copy, and Metal can draw
   over the page (corners, glass, thumbnails, split view). Fallback:
   Chromium on Ozone Wayland, with dashi-comp placing its surface inside the
   browser window through a private protocol (a sibling of
   `dashi-chrome-v1`). That's less Chromium code of ours and keeps native
   video overlays, but it only works on Dashi and gives less Metal. M0 decides
   between them.
2. **How much of Chromium to keep.** *Decided 2026-12-08: Chrome's browser layer.* Recommended: Chrome's browser layer with
   its Views UI swapped for a bridge to Metal (roughly Ardia's way). That keeps
   extensions, profiles, downloads and permissions. Alternative: the bare
   content layer (Melon's "Mode B", bare WebContents). It's leaner with fewer
   patches, but we'd rebuild everything Chrome gives, and the Web Store is lost.
3. **Where the code lives.** *Decided 2026-12-08: here.* The Chromium patches and Ozone platform need this
   repo either way, since Chromium's tree can't live in dashiOS. The Metal UI
   (`packages/browser`) could live here or in dashiOS next to the other
   first-party apps.
4. **Name and color.** *The name is decided (2026-12-08): Toasti, with a toast
   for a mascot.* No color is chosen.
   The plan page uses Dashi's kombu accent (`#4A9A7E`) for Metal and mizu
   (`#3D7AB0`) for web pixels. Note: the `sora` palette
   (`#00bbe9 · #009edd · #0087c7`) comes from one exploratory vision option
   (`../dashi-0.10.0-design/vision-v1/bright/vision.md`, "Hare"). It is
   **not** adopted, and an early draft wrongly said it was.

5. **How Toasti reaches CDP** (`docs/agents.md`). Recommended:
   `--remote-debugging-pipe` from the Bun host: no patch, all three OSes.
   Alternative: a session per tab in the browser process through the bridge.
6. **Where an agent's new tabs land.** Recommended: the background of the
   owner's current Space, with the pill; the agent's own Space when asked.
   Alternative: always the agent Space.
7. **One consent on Dashi.** Recommended: Dashi's grants, log and Stop, also
   for `toasti mcp` on Dashi. Alternative: Toasti's own grants everywhere.
8. **Raw CDP.** Recommended: only with the Raw protocol scope, only in an
   agent profile without the owner's cookies or vault. Alternatives: never,
   or any tab.
9. **Script and network bodies.** Recommended: their own scope (Inspect
   deeply), off by default. Alternative: part of the DevTools scope.
10. **A network transport.** Recommended: none; containers mount the
    socket. Alternative: opt-in localhost Streamable HTTP with a token.
11. **DevTools in M2.** Recommended: yes, for dev use, before Dashi's route
    in M3. Alternative: everything in M3.

Also waiting on the owner, not blocking M0:

- **Codecs.** Shipping H.264 and AAC (`proprietary_codecs`) raises patent
  licensing questions (Fedora's Chromium leaves them out). The alternative is
  openh264 plus system FFmpeg. Decide before M5.
- **Build machines.** See `research.md`, "Build machines".
