# Toasti

Toasti is Dashi's flagship web browser, MIT
licensed. We also plan to support macOS, Windows and other Linux desktops. It's our own
Chromium build, based on ungoogled-chromium, presented into a window that
[mirin](https://github.com/Netko-Labs/mirin) Metal draws. Everything except
the page is native Metal UI. It reaches the OS through Dashi's own channels:
agents, the vault, actions, files and notifications.

**Status** — Linux alpha and a local macOS preview.

- [Run Toasti on macOS](docs/mac-perf.md). The Metal shell embeds live
  pages from the pinned Chromium Perf build. The sidebar uses AppKit
  glass and respects Reduce Transparency.
- [Landing page](site/index.html) and [brand guide](site/identity.html). Open either file directly in a browser. The interactive preview uses sample tabs and demonstrates a proposed design.

- Plan with mockups: [`docs/plan.html`](docs/plan.html) (open it in a browser;
  also published as an Artifact, linked in `CLAUDE.md`)
- Decisions, decided and open: [`docs/decisions.md`](docs/decisions.md)
- Research (references, engines, facts, build machines): [`docs/research.md`](docs/research.md)
- Next steps: [`tasks/todo.md`](tasks/todo.md)

## Local Metal build

Keep the [Mirin](https://github.com/Netko-Labs/mirin) checkout on `main` beside
`toasti/`. From the Toasti root, run these commands after checkout and whenever
Mirin changes.

```sh
cargo build --locked --release --manifest-path ../mirin/crates/mirin-metal/Cargo.toml --bin mirin-metal-host
(cd packages/browser && bun install --frozen-lockfile)
(cd tools/bare-browser && bun install --frozen-lockfile)
```

`bin/toasti --stub` runs the shell without Chromium. Local launches, the bare
browser and `scripts/run-embed` use Mirin's release host by default.
`scripts/package-mac-app` bundles that host with the macOS app.
Set `MIRIN_METAL_HOST` to test a different binary.

## License

MIT. See `LICENSE`. Chromium and ungoogled-chromium keep their own (BSD)
licenses. Nothing GPL is taken or bundled (see `CLAUDE.md`, "Hard Constraints").
