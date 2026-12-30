<div align="center">

<img src="packages/browser/assets/pages/tostada-sit.svg" alt="Tostada, the border collie made of toast" width="96" height="96">

# Toasti

**A Chromium browser with a native interface.**

</div>

Chromium renders the page. Everything around it, from the sidebar to the
settings, is native UI drawn on the GPU by
[Mirin Metal](https://github.com/Netko-Labs/mirin) and written in React on
Bun. No web page draws the browser itself.

- **Spaces.** Each has its own tabs, pins, folders and colours.
- **Yours to colour.** Themes, accents and gradients, in light and dark.
- **Open to your agents.** [An MCP server](docs/agents.md) lets them drive
  tabs, with your consent. Linux only for now. No AI is built in.
- **No GPL.** [MIT code](LICENSE) on our own
  [small patches](chromium/patches) to Chromium.

**Alpha.** It runs on macOS with Apple silicon and on Linux with
[Dashi](https://github.com/Netko-Labs/dashiOS), the desktop it's made for
first. Windows and other Linux desktops are planned. There is no installer yet.

Toasti isn't "de-Googled" today. It's stock Chromium with our patches, and it
can still contact Google's services the way Chromium does. Adding
[ungoogled-chromium](https://github.com/ungoogled-software/ungoogled-chromium)'s
patches is planned.

## Try the interface

This runs the real shell on sample tabs, without Chromium. You need
[Bun](https://bun.sh), Rust and
[Mirin's build dependencies](https://github.com/Netko-Labs/mirin/blob/main/docs/getting-started.md).
The two checkouts have to sit side by side.

```sh
git clone https://github.com/Netko-Labs/mirin
git clone https://github.com/Netko-Labs/toasti
cargo build --locked --release --manifest-path mirin/crates/mirin-metal/Cargo.toml --bin mirin-metal-host
cd toasti
(cd packages/browser && bun install --frozen-lockfile)
bin/toasti --stub
```

Run the `cargo` and `bun install` steps again whenever Mirin changes.
`MIRIN_METAL_HOST` points Toasti at a different host binary.
On Linux `bin/toasti` compiles the shell ahead of time (Bun 1.5) and keeps the
result until a source changes. `TOASTI_COMPILE=0` runs the sources instead.

## Build the browser

Real pages need our Chromium build: about 100 GB of disk and several hours
the first time.

- [macOS](docs/mac-perf.md)
- Linux: `scripts/fetch-chromium`, then `scripts/build-chromium perf chrome`.
  Notes are in [the research](docs/research.md#build-machines)

## Repository guide

| Folder | What it holds |
| --- | --- |
| [packages/browser](packages/browser) | The browser's interface, in React |
| [chromium](chromium) | Our patches, the pinned version and the bridge between Chromium and the interface |
| [tools](tools), [scripts](scripts) | Test programs, builds and releases |
| [site](site) | The landing page and brand guide. Open `index.html` in a browser |
| [docs](docs) | [Decisions](docs/decisions.md), [the bridge](docs/bridge.md), [settings](docs/settings.md), [updates](docs/updates.md) and [research](docs/research.md) |

Check a change to the interface with `bun run typecheck` and `bun test`, both
in `packages/browser`. [AGENTS.md](AGENTS.md) has the rules for the code.

## License

[MIT](LICENSE). Chromium keeps its BSD license and third-party notices,
Bricolage Grotesque [the OFL](packages/browser/assets/fonts/OFL.txt) and
Phosphor Icons [MIT](packages/browser/src/shell/PHOSPHOR-LICENSE).
