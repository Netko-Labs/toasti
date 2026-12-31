# Chromium Perf on macOS

The pinned `chrome` target powers the Metal shell on macOS. You can also
launch it by itself to measure Chromium. The integrated app uses a normal Chromium
profile, one WebContents per tab and direct Core Animation presentation
inside the Metal shell.

## Build

Use a native terminal, full Xcode with its macOS SDK, Git and Python 3.
Allow space for the checkout, object files and ThinLTO linking. The first
build can take hours. See [Chromium's Mac build instructions](https://chromium.googlesource.com/chromium/src/+/main/docs/mac_build_instructions.md)
for the toolchain requirements.

Run `xcrun metal -v` first. If the Metal compiler is missing, install it with
`xcodebuild -downloadComponent MetalToolchain`. ANGLE uses it for shaders.

Use a persistent code signing identity for the engine and shell.
See [Signing and Keychain](#signing-and-keychain) before the first build.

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

### Move to a newer Chromium

Chrome fixes security bugs about every week, and Toasti has none of them
until this is done.

1. Set `CHROMIUM_VERSION` in `chromium/VERSION` to a stable release, and
   `UNGOOGLED_TAG` to its match. Linux builds from the same pin.
2. Run `scripts/fetch-chromium`. On a tree that has our patches in it, it
   stops and prints the commands that take them out, with the files they
   added. Check that `git -C chromium/src status` shows only our work, run
   those commands, then fetch again.
3. Build as above. The build puts the patches back in and names the first
   one that doesn't apply. Fix it in `chromium/patches`, not in
   `chromium/src`.
4. Run `scripts/check-mac-perf` and the native tests
   ([Check the integration](#check-the-integration)), and build on Linux.

## Signing and Keychain

The build uses the single valid signing identity listed by
`security find-identity -v -p codesigning`. If you have several, set
`TOASTI_MAC_SIGN_IDENTITY` to the 40-character fingerprint of your chosen
certificate. Keep using the same identity across builds. The scripts stop
if the identity is missing, ambiguous or invalid. They leave the build
system's output untouched and record the signed engine's directory in
`chromium/out/current-mac-perf`. The shell uses `dev.netko.toasti` and its
embedded Chromium browser uses `dev.netko.toasti.chromium`.

The first signed launch creates **Toasti Safe Storage** in the login
Keychain. Fresh profiles use only this item. The browser keeps separate
encryption keys for the standalone profile and explicit profile directories.
Older Toasti profiles may ask for **Chromium Safe Storage** to read earlier
data. If the prompt is from the signed Toasti engine you launched and
you trust it, **Always Allow** lets macOS remember that choice for this
item. Allowing once can prompt again on the next launch.

The compatibility provider can only decrypt earlier custom-profile data
(`v11`). It never creates, copies or replaces the Chromium item. New data
uses Toasti's key (`t11` for the shell and Perf launcher, `t10` for direct
launches). Keep both Keychain items while old data is in use. Older builds
cannot read new writes. Avoid switching an upgraded profile back to them.
A locked login Keychain can still require unlocking.

## Package a local copy

Run `scripts/package-mac-perf` to create a versioned folder and a ZIP in
`chromium/out/`. It signs the nested helpers, libraries, framework and app
with the selected identity, verifies the signatures and checks a local page before archiving.
It leaves the original build in place and refuses to overwrite a package.
Run `scripts/check-mac-perf /path/to/Chromium.app` to check a copy after
extracting it.

Use **Open Toasti Perf.command** in the extracted folder to launch with
its own profile. Leave the launcher next to `Chromium.app`. Opening the app
directly uses `~/Library/Application Support/Toasti/Standalone`. Earlier
direct launches used the standard Chromium profile, which stays in place.

## Run the engine

Use a separate profile to keep benchmark state away from regular browsing.

```sh
"$(cat chromium/out/current-mac-perf)/Chromium.app/Contents/MacOS/Chromium" \
  --user-data-dir="$HOME/Library/Application Support/Toasti Perf" \
  --no-first-run --no-default-browser-check
```

The Mac build applies Toasti's standalone component updater patch
(`0009`) and the patches under `chromium/patches/mac`. The build syncs the native bridge from
`chromium/mac-native` and the legacy capture extension from `chromium/mac`.
The standalone launcher leaves both off. From `chromium/ui-bridge` it syncs
everything and builds the bookmarks, the history and their messages
(`0006`), which the native bridge shares with Linux. The rest of the Linux bridge, the Dashi Ozone platform, VA-API and patches that
route Views into the Metal shell stay out of this target. The alpha's
ungoogled-chromium patch series is still pending. The bundle is intended
for local tests. `scripts/release-mac notarize` has Apple check a release.

## Run the Metal shell with live pages

Follow the [local Metal build steps](../README.md#local-metal-build) to
build the host and install the renderer from the same `../mirin` checkout.
The macOS preview needs the kind 9 embed and AppKit backdrop. Older hosts
accept the node but leave the page empty.

```sh
bin/toasti https://example.com
```

If the shell and renderer load separate React instances through a symlink,
reinstall the local packages as files so both resolve React inside Toasti.

```sh
(cd packages/browser && bun install --frozen-lockfile --force --backend=copyfile)
```

`bin/toasti` uses the last successfully signed Perf build on the Mac.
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

To keep an existing build, set `TOASTI_PERF_OUT` to the same new directory
for both package commands and give `scripts/package-mac-app` a fresh
absolute path ending in `.app`.

The script places a copy of the signed engine under `Contents/Frameworks`,
includes the host, fonts, page artwork and licenses (including Phosphor Icons), then seals the bundle
with the same identity as the engine. Pass a new output path ending in `.app` to keep
a second build. This is a local preview without notarization. Releases that
update themselves come from `scripts/release-mac` (`docs/updates.md`).

Every program runs under Apple's hardened runtime (`toasti_sign` in
`scripts/mac-signing.sh`), so signing needs a network for Apple's timestamp.
Chromium's page and GPU helpers may run a JIT, and its main program may ask for
the camera, microphone and the rest, all as in Chrome. The shell and Metal's
host have no exemptions. The shell can do without because it is compiled ahead
of time: without `--aot` it would need `com.apple.security.cs.allow-jit`.

The shell is compiled ahead of time (`mirin-metal build --aot`), which needs
Bun 1.5. A dependency that patches a JavaScript built-in throws there, so try
the built app after adding one.

## Page transport and glass

The default launch uses `--toasti-web-contents` with
`--no-startup-window`. Chromium retains its normal profile and sandbox.
The shell and browser exchange newline-delimited JSON on inherited file
descriptors 3 and 4. The native bridge owns navigation, background tab
visibility, focus, text and pointer input, dialogs and muting. There is no
debugging port, and a DevTools session only while a page's developer tools are open. The shell uses its existing private
Unix socket to receive viewport and input events from Mirin.

Chromium's favicon driver handles icon discovery, downloads and caching
for each page. The bridge sends the selected icon to the sidebar as a
PNG, including changes made by the page after it loads. The sidebar
falls back to the globe when a page has no icon. A Favorite saved before
its icon arrives picks it up when the matching URL supplies one.

For remote layers, Mirin includes precision, contact and momentum in
the scroll packet. Toasti forwards the signed logical deltas at every
display scale. Chromium uses its macOS wheel direction filter per tab
and handles precise pixels directly, including zero-distance gesture
endings. Discrete mouse wheels retain Chromium's wheel scrolling behavior.

Chromium passes the active compositor's Core Animation context ID and
physical size to Mirin on a change of context or viewport. Mirin attaches
a `CALayerHost` beneath its Metal view and clears a rounded opening in the
shell. Video and animation update through WindowServer without per-frame
capture or acknowledgements. `MIRIN_METAL_TRACE=1` reports `embed: CALayer`
on each descriptor. Use page-side animation or video counters to measure
playback. The layer class is a private macOS API, so this local build
depends on runtime support and a matching engine and host.

For comparison on older builds, set `TOASTI_MAC_TRANSPORT=iosurface`
to run the headless DevTools screencast with a pooled IOSurface and JPEG
fallback, or `TOASTI_MAC_TRANSPORT=jpeg` to require JPEG. These options
use a private debugging pipe and trace `embed: IOSurface` or
`embed: decoded`. The native path never automatically changes browser mode.

The preview supports navigation, tab switching, page input, JS dialogs
and the shell's light and dark themes. Tabs come back at the next start and
after a Chromium crash, each at its address (`docs/settings.md`, "The
session"). The Linux bridge also provides agents, split panes, downloads,
the reading list, clearing browsing data in Settings, find, media controls,
site permissions and full session restore, with each tab's history. Those integrations are still pending on macOS.
A right click on a page opens the shell's menu with Chrome's rows, minus
Find and Glance (`docs/bridge.md`, "Context menu rows"). The developer tools
open in a tab beside their page (`docs/bridge.md`, "Developer tools"). The shell
offers no find, zoom, duplicate or sleep there until the engine has them.
Bookmarks and history work as on Linux: visits are recorded, the Library and
History pages show, search and edit them, and an import brings them in
(`docs/import.md`). File fields open
the system's panel (`docs/bridge.md`, "Files"). Website challenges
and protected media depend on the service and browser configuration.

The macOS window has a minimum content size of 480 × 370 points. The
pinned sidebar uses 23% of the window width, rounded to the nearest
point and limited to 196–250 points. The floating sidebar stays 250
points wide. The native window buttons follow the sidebar on either side,
including its floating position. Setup and the command bar leave room for the buttons. The
floating sidebar and dialogs consume clicks before they reach a page.

The native menu bar includes Toasti, File, Edit, View, History, Window
and Help. Minimize with the yellow button or ⌘M. Click the Dock icon
or use **Window → Bring to Front** to restore the same window. The red
button closes the only window and ends this instance of Toasti.

Toasti's own pages use white in Light and true black in Dark. Set the
default accent and sidebar glass in **Toasti → Settings → Appearance**.
New profiles use neutral Pepper. **Edit Space → Colours** previews each
workspace's icon colour, accent and sidebar tint before you save. Right-click
a sidebar folder and choose **Change icon…** to put a glyph inside it.
Controls and body text use the Mac system font. Headings use Bricolage
Grotesque.

Click the selected Space at the bottom of the sidebar and choose
**Sidebar colour and glass…** to change its material, tint and opacity.
You can also search for **Sidebar colour** with Command-L. **Use default**
restores the browser setting for this Space.

On macOS 26 or later, **Liquid Glass** is the default when glass is on.
The Mirin host draws an AppKit `NSGlassEffectView` behind the window
content. **Frosted** uses the classic behind-window blur, also used on
older macOS versions. **Solid** turns both off. Rebuild the host along
with Toasti to enable the new effect.

The pinned sidebar and gutter expose the backdrop through Toasti’s tint.
The page stays opaque. The floating sidebar and command bar use solid
fills. macOS controls blur strength. Reduce Transparency keeps the
window solid without changing the saved choice.

## Check the integration

```sh
cd packages/browser
bun run typecheck
TOASTI_TEST_CHROMIUM="$(cat ../../chromium/out/current-mac-perf)/Chromium.app/Contents/MacOS/Chromium" \
MIRIN_METAL_TEST_HOST="$PWD/../../../mirin/crates/mirin-metal/target/release/mirin-metal-host" \
bun test
```

The native tests use temporary profiles and local HTML. Set
`TOASTI_TEST_LEGACY_CHROMIUM` to a previous unsigned or ad hoc Toasti
engine executable to check upgrades with Chromium's mock Keychain.
Set `TOASTI_TEST_PREVIOUS_SIGNED` to an earlier signed Toasti engine
executable to check real Keychain persistence across builds with different
code hashes and a matching signing requirement. Only that test uses the
real Toasti item. It writes a disposable cookie in a fresh profile.

The native tests drive
pointer and keyboard input through Mirin, exercise Command-L in the
shell, and check page titles, favicon changes, resizing, navigation, tabs and glass. They
also check that pinning the sidebar and dismissing the glass panel leave
the input underneath unfocused. The trackpad test replays contact and
momentum through the page socket on a 2× viewport. It checks scroll
offsets on both axes, including intentional diagonal movement.
Add `TOASTI_MAC_TRANSPORT=iosurface TOASTI_TEST_IOSURFACE=1` to require sustained GPU capture without
JPEG fallback. Run again with `TOASTI_MAC_TRANSPORT=jpeg` in its place to
check compatibility. Add `TOASTI_TEST_RETINA=1` on a 2× display and `TOASTI_TEST_GLASS=1`
with Reduce Transparency off to require those two capabilities.
