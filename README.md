# Toasti

Toasti (its mascot is a toast) is Dashi's flagship web browser, MIT
licensed, Dashi first but also for macOS, Windows and other Linux desktops. It's our own
Chromium build, based on ungoogled-chromium, presented into a window that
[mirin](https://github.com/Netko-Labs/mirin) Metal draws. Everything except
the page is native Metal UI. It reaches the OS through Dashi's own channels:
agents, the vault, actions, files and notifications.

**Status:** Linux alpha, run from source.

- [Build Chromium Perf on macOS](docs/mac-perf.md). This target opens a
  standalone Chromium window for engine measurements. Toasti's Metal
  shell can run separately with sample tabs on the Mac.
- [Landing page](site/index.html) and [brand guide](site/identity.html). Open either file directly in a browser. The interactive preview uses sample tabs and demonstrates a proposed design.

- Plan with mockups: [`docs/plan.html`](docs/plan.html) (open it in a browser;
  also published as an Artifact, linked in `CLAUDE.md`)
- Decisions, decided and open: [`docs/decisions.md`](docs/decisions.md)
- Research (references, engines, facts, build machines): [`docs/research.md`](docs/research.md)
- Next steps: [`tasks/todo.md`](tasks/todo.md)

## License

MIT. See `LICENSE`. Chromium and ungoogled-chromium keep their own (BSD)
licenses. Nothing GPL is taken or bundled (see `CLAUDE.md`, "Hard Constraints").
