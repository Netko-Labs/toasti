# Brief: the `<Embed>` element in `@mirinjs/metal`

## The owner's words

"lets go, but lets first start building, even build stacked PRs if needed, and lets focus building while stuff is
being merged in the background" (2026-12-08). The work: the next M0 items of Dashi's browser
(`/home/pejedev/Developer/dashi-browser`, `tasks/todo.md`). This brief is one of them.

## What is known

- mirin's Metal host draws an `embed` node since mirin PR #75 (merged into `main` as 7ff930c). It shows another
  process's GPU buffers (dmabufs): Dashi's browser uses it to show Chromium's pages inside a Metal window.
- The node's JSON in the element tree:
  `{"type":"embed","props":{"id":"page","socket":"/run/user/1000/page.sock","fill":true,"cornerRadius":10}}`.
  Props are in `crates/mirin-metal/src/embed.rs` (`EmbedProps`: `id`, `socket`, `width`, `height`, `fill`,
  `cornerRadius`, `opacity`; `deny_unknown_fields`). The spec is `docs/metal.md`, "Embedded surfaces (Linux)".
- A host that draws it says `"embed":true` in its `protocol` line. Linux only; elsewhere the box stays empty.
- React apps can't write it yet: `packages/mirin-metal` (`@mirinjs/metal`, the React renderer) has no `embed`
  element. Browser chrome (the tab strip, the address bar) will be React around an `<Embed>`.

## Do

1. In your checkout of the mirin repo (`Netko-Labs/mirin`), make branch `feat/metal-embed-element` from
   `origin/main` (`git fetch origin && git switch -c feat/metal-embed-element origin/main`).
2. Read `docs/metal.md` (the element-tree protocol and "Embedded surfaces"), `docs/api-design.md`, and how
   `packages/mirin-metal` declares and serializes an existing host element with typed props (start with
   `src/types.ts`, `src/components.ts`, `src/lib/serialize.ts`, `src/lib/host-config.ts`), and how it reads the host's
   `protocol` line capabilities.
3. Add an `Embed` component with typed props matching `EmbedProps` exactly (`id` and `socket` required). Follow the
   package's existing patterns: don't invent a new mechanism. If the package exposes host capabilities to apps,
   expose whether the host draws embeds the same way.
4. Tests in `packages/mirin-metal/test/` like the existing ones: the serialized node is exactly the JSON above for
   the matching props, and unknown props can't be passed (types).
5. Docs: `docs/metal.md` (a line where React elements are listed, and the `<Embed>` example next to the JSON),
   and the docs site page if the package's elements are listed there (`packages/docs`).
6. Public API: `docs/api-design.md` says the owner signs off on public API changes. Add the element there in the
   same style, and say in the PR body that it's a new public element for the owner's review. Don't add anything
   else to the public surface.
7. Checks from the repo root: `bun run fmt-lint`, `bun run typecheck`, `bun test packages/mirin-metal`. No Rust
   changes are expected; if you make one, run the Metal crate's checks too (CLAUDE.md, "Commands").
8. Commit, push, open the PR against `main` (`gh pr create -R Netko-Labs/mirin --base main --head
   feat/metal-embed-element`), link it in T3 (`mcp__t3-code__link_pull_request`). Then follow the code-whiskers
   rounds (`/home/pejedev/.claude/skills/work-review-loop/SKILL.md`, section 4) until the merge brief says
   Mergeable with 0 blockers. Don't merge it yourself: the lead merges.

## Rules

- Build heavy things one at a time. Never test on the owner's live session or hardware.
- Never kill processes by name or pattern; exact PIDs only. Install nothing on the machine.
- Commits signed (plain `git commit`); push with plain `git push origin <branch>`; never amend, rebase, reset,
  stash or force-push; no attribution lines (no Co-Authored-By). Conventional commit subjects.
- Never push to `main`. Don't touch `crates/mirin-metal/src/embed/` (the lead is changing it on another branch).
- The project's own checks must pass; report each with its exit code.
- Secrets only through `mcp__t3-code__request_secret`. Never write the owner's email anywhere: use hi@peje.dev.
- Usage is tight: no over-verification, no subagents.

## Last message

- what changed, and the decisions made (the element's name and props, how capability detection works);
- the commits, the branch, and the PR URL;
- the checks, with their exit codes;
- the code-whiskers state of the PR (round, blockers);
- what's left.
