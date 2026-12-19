# Toasti on Windows

The Windows browser uses Toasti’s React shell, the Mirin Metal host and a local WinPerf build of Chromium. Building it requires x64 Bun, Rust with the MSVC toolchain, Visual Studio C++ build tools and the Windows SDK. Keep the checkouts side by side as `toasti` and `mirin-browser`. Use a Mirin checkout with the TSF1 native Windows embed transport and unified caption controls.

## Perf

Use the Chromium revision in [VERSION](../../../chromium/VERSION) and the [Windows Perf GN arguments](../../../chromium/args/win-perf.gn). From `packages\browser`, run `windows\prepare-engine.cmd` after syncing Chromium and before compiling. It applies the [native frames patch](../../../chromium/windows/native-frames.patch) to the pinned source and installs the [Viz consumer](../../../chromium/windows/toasti_frame_stream.h). Repeating the command leaves an up-to-date checkout alone. Build the `chrome` target in `chromium\src\out\WinPerf` with the matching Win64 PGO profile and V8 builtin profiles. To use a different output directory, set `CHROMIUM_OUT` to its absolute path. The packager checks the executable version and the explicit x64, official, non-component, release, PGO and ThinLTO settings in `args.gn`. It also checks that `chrome.dll` includes the native frame switch.

Close any running copy of Perf. In a Windows development prompt under `packages\browser`, run

```cmd
bun install --frozen-lockfile
windows\build.cmd perf
windows\out\Perf\Toasti.exe
```

The build compiles the production shell with Bun bytecode, links the release Mirin host and the pipe helper with ThinLTO, and stages the Chromium runtime, fonts and artwork alongside them. Keep the entire `windows\out\Perf` folder together. It can run without the checkout or development tools. For example, `Toasti.exe https://example.com/` opens an address directly. Use `Toasti.exe -- --disable-gpu` to investigate graphics issues. The packaged app always uses its own native binaries.

## Development

For a source launch with the debug host, run

```cmd
bun install
windows\build.cmd
windows\run.cmd
```

Rebuild the host after updating Mirin. `windows\run.cmd https://example.com/` opens an address directly. `MIRIN_METAL_HOST` overrides the development host. Use `bun run typecheck` and `bun test test/windows-embed.test.ts test/windows-perf.test.ts` to check the types, Windows input packets and Perf build requirements.

## Runtime

The host renders the sidebar, command bar, new tab and settings. Chromium runs headlessly with its sandbox enabled and a separate profile under `%LOCALAPPDATA%\Toasti\Profile`. `chrome-pipe.rs` passes two inherited handles to Chromium for DevTools. No TCP debugging port is needed. The Windows-only `--toasti-native-frames` switch enables the private `toasti-native` and `toasti-bgra` formats on a trusted debugging pipe. Chromium’s Viz compositor supplies buffers at the requested physical size. The page event carries a 32-byte TSF1 descriptor. The driver adds a lease number and sends the 36-byte packet over an authenticated local named pipe. The host returns layout, pointer, wheel, keyboard and buffer release events. Only the active page streams, and removing the embed stops capture.

Mirin opens shared D3D11 textures on the same adapter and copies under the producer’s keyed mutex. With software compositing or failed imports it uploads from a read-only BGRA mapping. Mirin reuses the destination texture until the size changes. Viz allows two outstanding frames and coalesces later updates. The latest resource stays leased for repaint after device loss. The shell never handles page pixels. The software path still incurs CPU memory bandwidth and an upload.

Set `TOASTI_TRACE=1` to log the transport, dimensions and frame numbers. To check the software path explicitly, start with `-- --disable-gpu`. For a smoke test, open a site, type in a field, resize, switch tabs, navigate across sites, and return with Back. Verify that even a static page fills the viewport after each transition.

## Window controls

Move the pointer to the top-right corner of the Toasti window to reveal minimize, maximize or restore, and close. Move away and they hide again. This works with the sidebar on either side or hidden, including in Zen mode. Hover over maximize for Windows Snap Layouts. Drag empty sidebar space to move the window or double-click it to maximize and restore.

## Scope

Navigation, history traversal, tab switching, basic keyboard and pointer input work through DevTools. Measure the Chromium executable separately for engine benchmarks. This build lacks the Linux browser-layer services for library data, downloads, permissions, extensions, split views and agents. It starts a fresh tab on launch and dismisses page JavaScript dialogs. Native IME and clipboard integration in web content remain incomplete.
