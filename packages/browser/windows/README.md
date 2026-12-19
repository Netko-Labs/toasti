# Toasti on Windows

This development build uses the regular Toasti React shell, the Windows Mirin Metal host, and a locally built WinPerf Chromium. It needs Bun, Rust with the MSVC toolchain, Visual Studio C++ build tools, and the Windows SDK.

Keep the Toasti and Mirin checkouts side by side as `toasti` and `mirin-browser`. Mirin must include the Windows embed transport and live-frame repaint fix. Put the complete Chromium output in `toasti\chromium\src\out\WinPerf` or set `CHROMIUM_OUT` to the directory containing `chrome.exe`.

In a Windows development command prompt, run the following from `packages\browser`.

```cmd
bun install
windows\build.cmd
windows\run.cmd
```

`windows\run.cmd https://example.com/` opens an address directly. `MIRIN_METAL_HOST` overrides the default debug host. `bun run typecheck` and `bun test test/windows-embed.test.ts` check the browser types and Windows input packets.

The host renders the sidebar, command bar, new tab and settings. Chromium runs headlessly with its sandbox enabled and a separate profile under `%LOCALAPPDATA%\Toasti\Profile`. `chrome-pipe.rs` passes two inherited handles to Chromium for DevTools. No TCP debugging port is needed. The driver forwards JPEG frames over a local named pipe, and Mirin decodes and paints them. Mirin returns layout, pointer, wheel and key events on the same pipe. The driver acknowledges frames after writing to the pipe, so Chromium can coalesce frames when the host is busy.

## Scope

Navigation, history traversal, tab switching, basic keyboard and pointer input work through DevTools. The JPEG stream adds latency and compression. Measure the Chromium executable separately for engine benchmarks. This build lacks the Linux browser-layer services for library data, downloads, permissions, extensions, split views and agents. It starts a fresh tab on launch and dismisses page JavaScript dialogs. Native IME and clipboard integration in web content remain incomplete.
