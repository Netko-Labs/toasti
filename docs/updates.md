# Updates

How a released Toasti stays current on macOS, and how to ship the next
release. Other platforms have no channel yet.

## What a person sees

Toasti asks for updates 30 seconds after it starts and every four hours,
downloads quietly, then shows **Restart to update** at the sidebar's foot.
About says where it stands and has the same press, and so does the Toasti
menu. Tabs come back after the restart, as after any quit
(`docs/settings.md`, "The session").

Only a copy built by `scripts/release-mac` does this. It carries its number
in `Contents/Resources/RELEASE`. Every other build has no updater at all.

## What travels

```mermaid
flowchart LR
  A[Installed copy] -- latest.json --> B{Signed, and newer?}
  B -- no --> A
  B -- yes --> C[N.json, every file by content]
  C --> D[Download only what this copy lacks]
  D --> E[Rebuild, check every file and Apple's signature]
  E -- Restart --> F[Swap the two apps, start the new one]
```

| On the channel | What it is |
| --- | --- |
| `latest.json` | The newest release, signed with our Ed25519 key |
| `N.json` | Release N's files, links and hashes. `latest.json` signs its hash |
| `objects/<sha256>` | One compressed file. Never changes, shared by releases |

A first download is about 180 MB. A shell change is about 55 MB, because
Chromium's files are already there. Metal does the checks and the swap
(mirin's `docs/metal/desktop.md`, version 4). `src/updates/` decides when.

The channel is `https://updates.toasti.dev/darwin-arm64`, the R2 bucket
`toasti-updates` behind its own domain. It is public: anyone with an address
can download a release. Nothing but releases belongs in it.

## Ship a release

From this Mac, with both repositories on `main` and nothing uncommitted.

```sh
scripts/release-mac build
open chromium/out/release-N-abc1234/Toasti.app
scripts/release-mac publish chromium/out/release-N-abc1234
```

`build` takes the next number after the live one, packages and signs the app,
and rebuilds it from its own packed files to prove the update installs.
Quit any other Toasti before trying it, since both use the same profile.
`publish` sends exactly that build: new objects first, the signed
`latest.json` last, so no copy sees half a release.

To take a release back, check out the commit before it and ship that with
`build --any-commit`. It gets a higher number, which is what copies follow.

## The keys

- **Update key.** Its secret half is in this Mac's login Keychain as
  `Toasti update signing key`. The public half is `UPDATE_KEY` in
  `src/updates/channel.ts`. Lose the secret and no installed copy can ever
  update again, so keep a copy in a password manager. This puts it on the
  clipboard: `security find-generic-password -s "Toasti update signing key" -w | pbcopy`.
- **Developer ID.** An update must be signed by the same Apple team as the
  installed copy (`scripts/mac-signing.sh`).
- **Cloudflare.** Uploads use the `cf` sign-in on this Mac (`cf auth login`).

## Install the first copy

Copy the released `Toasti.app` to `/Applications` or `~/Applications` with
Finder or `ditto`. The app's folder has to belong to the person running it.
A copy downloaded through a browser needs notarization first, which we don't
do yet: Gatekeeper stops it. Updates aren't affected, since Toasti checks
them itself and they carry no quarantine mark.

## When an update goes wrong

If an update fails before the swap, nothing changed and About offers to try
again.

After the swap the replaced version waits in `Toasti.app.previous` until the
new one has run for 30 seconds and its pages load. If the new one ends badly
before that, the next start puts the old version back and runs it.

| How the new version ends | Next start |
| --- | --- |
| Quit by the person, or by macOS at logout | The new version, still on trial |
| Toasti or its window's host crashes, or it is force quit | The old version |
| Chromium crashes and Toasti is quit without restarting it | The old version |

Toasti then skips that release by itself and waits for a newer one. About
says what happened and offers **Try again**, for a crash that wasn't the
update's fault. `src/app.ts` does this before the shell loads, so a crash
anywhere in the shell counts (`src/updates/health.ts` says when pages work).

The profile isn't put back: what the new version's Chromium changed in it
stays. A release that can't run any JavaScript can't undo itself either. Then
drag the old app out of `Toasti.app.previous` by hand. Copies are safe this
way from release 4 on, since it is the new release that undoes itself.
