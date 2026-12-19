# Toasti on Windows

The Windows browser uses Toasti’s React shell, the Mirin Metal host and a local WinPerf build of Chromium. Building it requires x64 Bun, Rust with the MSVC toolchain, Visual Studio C++ build tools and the Windows SDK. Keep the checkouts side by side as `toasti` and `mirin-browser`. Mirin must include the Windows embed transport, live-frame repaint fix, unified caption controls and pointer exit reporting.

## Perf

Use the Chromium revision in [VERSION](../../../chromium/VERSION) and the [Windows Perf GN arguments](../../../chromium/args/win-perf.gn). Build the `chrome` target in `chromium\src\out\WinPerf` with the matching Win64 PGO profile and V8 builtin profiles. To use a different output directory, set `CHROMIUM_OUT` to its absolute path. The packager checks the executable version and the explicit x64, official, non-component, release, PGO and ThinLTO settings in `args.gn`.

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

The host renders the sidebar, command bar, new tab and settings. Chromium runs headlessly with its sandbox enabled and a separate profile under `%LOCALAPPDATA%\Toasti\Profile`. `chrome-pipe.rs` passes two inherited handles to Chromium for DevTools. No TCP debugging port is needed. The driver forwards JPEG frames over a local named pipe, and Mirin decodes and paints them. Mirin returns layout, pointer, wheel and key events on the same pipe. The driver acknowledges frames after writing to the pipe, so Chromium can coalesce frames when the host is busy.

## Window controls

Move the pointer to the top-right corner of the Toasti window to reveal minimize, maximize or restore, and close. Move away and they hide again. This works with the sidebar on either side or hidden, including in Zen mode. Hover over maximize for Windows Snap Layouts. Drag empty sidebar space to move the window or double-click it to maximize and restore.

## Scope

Navigation, history traversal, tab switching, basic keyboard and pointer input work through DevTools. The JPEG stream adds latency and compression. Measure the Chromium executable separately for engine benchmarks. This build lacks the Linux browser-layer services for library data, downloads, permissions, extensions, split views and agents. It starts a fresh tab on launch and dismisses page JavaScript dialogs. Native IME and clipboard integration in web content remain incomplete.
