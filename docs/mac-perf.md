# Chromium Perf on macOS

The pinned `chrome` target powers the Metal shell on macOS. You can also
launch it by itself to measure Chromium. The integrated app adds GPU
capture, texture sharing and Metal presentation to those timings.

## Build

Use a native terminal, full Xcode with its macOS SDK, Git and Python 3.
Allow space for the checkout, object files and ThinLTO linking. The first
build can take hours. See [Chromium's Mac build instructions](https://chromium.googlesource.com/chromium/src/+/main/docs/mac_build_instructions.md)
for the toolchain requirements.

Run `xcrun metal -v` first. If the Metal compiler is missing, install it with
`xcodebuild -downloadComponent MetalToolchain`. ANGLE uses it for shaders.

From the repository root, run

```sh
scripts/fetch-chromium
caffeinate -i scripts/build-chromium perf chrome
scripts/check-mac-perf
```

The fetch selects Mac dependencies. The build uses the host architecture,
the matching Chromium profile (`mac-arm` on Apple silicon or `mac` on Intel),
V8's builtins profiles, ThinLTO and a non-component release build.
`chromium/args/perf-mac.gn` also selects H.264 and AAC, disables field
trial testing and leaves the proprietary Widevine CDM out of the bundle.

To resume after an interruption, repeat the build command. Set
`DASHI_BUILD_JOBS=6` before it to limit parallelism on a busy machine.
The check verifies the executable's architecture, version and optimization
flags, then runs JavaScript on a local page in a temporary profile.
`scripts/test/chromium-build` exercises script selection offline with fixtures.

## Package a local copy

Run `scripts/package-mac-perf` to create a versioned folder and a ZIP in
`chromium/out/`. It signs the nested helpers, libraries, framework and app
ad hoc, verifies the signatures and checks a local page before archiving.
It leaves the original build in place and refuses to overwrite a package.
Run `scripts/check-mac-perf /path/to/Chromium.app` to check a copy after
extracting it.

Use **Open Toasti Perf.command** in the extracted folder to launch with
its own profile. Leave the launcher next to `Chromium.app`. Opening the app
directly uses Chromium's standard profile.

## Run the engine

Use a separate profile to keep benchmark state away from regular browsing.

```sh
chromium/src/out/Perf/Chromium.app/Contents/MacOS/Chromium \
  --user-data-dir="$HOME/Library/Application Support/Toasti Perf" \
  --no-first-run --no-default-browser-check
```

The Mac build applies Toasti's standalone component updater patch
(`0009`) and the patches under `chromium/patches/mac`. The build copies
`chromium/mac` into Chromium's DevTools implementation. The standalone
launcher leaves texture sharing off. The Linux bridge, Dashi Ozone platform, VA-API and patches that
route Views into the Metal shell stay out of this target. The alpha's
ungoogled-chromium patch series is still pending. The bundle is intended
for local tests and has no distribution signature or notarization.

## Run the Metal shell with live pages

Use a sibling `../mirin-browser` checkout with the macOS stream embed
and AppKit backdrop. Older hosts accept the node but leave the page empty.
Build the host, then start the shell from this checkout.

```sh
(cd ../mirin-browser/crates/mirin-metal && cargo build --locked --release --bin mirin-metal-host)
(cd packages/browser && bun install --frozen-lockfile)
bin/toasti https://example.com
```

If Bun links the local Metal files into a checkout with its own React,
the shell and renderer may load two copies of React. Copy the installed
package's source into the shell's dependency directory to keep resolution
local, then repeat the checks from `packages/browser`.

```sh
rsync -a ../../../mirin-browser/packages/mirin-metal/{src,package.json} node_modules/@mirinjs/metal/
```


`bin/toasti` uses `chromium/src/out/Perf` by default on the Mac.
`CHROMIUM_OUT` can name another directory containing `Chromium.app`.
Use `bin/toasti --stub` to work with sample tabs. The first launch offers
the normal Toasti welcome. Use Command-L to enter an address.

The profile lives in `~/Library/Application Support/Toasti/Chromium`.
Set `TOASTI_CHROMIUM_PROFILE` and `TOASTI_SETTINGS` to separate test
locations when running another copy. Never share a live Chromium profile.

## Package Toasti.app

After `scripts/package-mac-perf`, run the following from the checkout root.

```sh
scripts/package-mac-app
open chromium/out/Toasti.app
```

The script places a copy of the signed engine under `Contents/Frameworks`,
includes the host, fonts, page artwork and licenses, then seals the bundle
with an ad hoc signature. Pass a new output path ending in `.app` to keep
a second build. This is a local preview without notarization.

## Page transport and glass

The shell starts headless Chromium with its sandbox and GPU enabled. A
private DevTools pipe carries tab commands and input. There is no debugging
port. Mirin sends the viewport and scale over a private Unix socket. Each
active stream gets a fresh random 128-bit token and the Chromium PID.
Mirin registers a Mach receiver and confirms readiness before Toasti calls
`Page.startScreencast` with `toasti-iosurface:<token>`. Chromium accepts
this private format only from a trusted session with `--toasti-iosurface`,
`--headless`, `--remote-debugging-pipe` and GPU compositing enabled.

Viz uses a GPU blit to capture the page into a pooled IOSurface. Chromium
sends its Mach right directly to Mirin. No pixels pass through Bun and
the shared path skips CPU readback, JPEG and base64. Mirin checks the
sender, size and pixel layout, then samples the surface in Metal with
the embed's clipping, corners and opacity. Chromium retains the capture
until the last Metal read completes or the receiver exits. Each dimension
is capped at 8192 pixels and a frame at 16,777,216 pixels.

On resize or tab change, the old receiver retires. A persistent letterbox
or a missing first frame triggers up to two viewport retries. If sharing
is unavailable, Toasti falls back to JPEG. Set `TOASTI_MAC_TRANSPORT=jpeg`
to force this path. It keeps one frame in flight and one pending, discards
stale aspect ratios and decodes off the UI thread. Set `MIRIN_METAL_TRACE=1`
to distinguish `embed: IOSurface` from `embed: decoded` in the host log.

The preview supports navigation, tab switching, page input, JS dialogs
and the shell's light and dark themes. It does not implement the Linux
bridge's agents, downloads and history library, find, media controls,
permission and file pickers, or full session restore. Chromium may log
`CVDisplayLinkCreateWithCGDisplay` errors for its headless display.
Use the native test to check actual frame delivery.

The macOS window has a minimum content size of 480 × 370 points. The
native window buttons follow either sidebar, including its floating
position. Setup and the command bar leave room for the buttons. The
floating sidebar and dialogs consume clicks before they reach a page.

AppKit blurs the desktop behind the window. The pinned sidebar and
gutter expose that backdrop. Toasti supplies the tint and opacity, and
the page remains opaque. The floating sidebar and command bar use solid
fills. macOS sets blur strength. Reduce Transparency or turning off
Frosted glass uses the solid fallback.

## Check the integration

```sh
cd packages/browser
bun run typecheck
TOASTI_TEST_CHROMIUM="$PWD/../../chromium/src/out/Perf/Chromium.app/Contents/MacOS/Chromium" \
MIRIN_METAL_TEST_HOST="$PWD/../../../mirin-browser/crates/mirin-metal/target/release/mirin-metal-host" \
bun test
```

The native tests use temporary profiles and local HTML. They drive
pointer and keyboard input through Mirin, exercise Command-L in the
shell, and check page titles, resizing, navigation, tabs and glass. They
also check that pinning the sidebar and dismissing the glass panel leave
the input underneath unfocused.
Add `TOASTI_TEST_IOSURFACE=1` to require sustained GPU frames without
JPEG fallback. Run again with `TOASTI_MAC_TRANSPORT=jpeg` in its place to
check compatibility. Add `TOASTI_TEST_RETINA=1` on a 2× display and `TOASTI_TEST_GLASS=1`
with Reduce Transparency off to require those two capabilities.
