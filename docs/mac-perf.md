# Chromium Perf on macOS

Build the pinned `chrome` target to measure Chromium on the Mac. The result
is a local, unbranded `Chromium.app` with Chromium's own window. Toasti's
Metal shell and its page surface currently work together on Linux only.
Keep Mac engine measurements separate from Toasti's end-to-end frame times.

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
(`0009`). The Linux bridge, Dashi Ozone platform, VA-API and patches that
route Views into the Metal shell stay out of this target. The alpha's
ungoogled-chromium patch series is still pending. The bundle is intended
for local tests and has no distribution signature or notarization.

## Check the shell separately

With the sibling `../mirin-browser` checkout and its release
`mirin-metal-host` built, run

```sh
cd packages/browser
bun install --frozen-lockfile
bun run typecheck
bun test
../../bin/toasti --stub
```

If Bun links the local Metal files into a checkout with its own React,
the shell and renderer may load two copies of React. Copy the installed
package's source into the shell's dependency directory to keep resolution
local, then repeat the checks from `packages/browser`.

```sh
rsync -a ../../../mirin-browser/packages/mirin-metal/{src,package.json} node_modules/@mirinjs/metal/
```
