# Updates

How a released Toasti stays current on macOS, and how to ship the next
release. Other platforms have no channel yet.

## What a person sees

Toasti asks for updates 30 seconds after it starts and every four hours,
downloads quietly, then shows **Restart to update** at the sidebar's foot.
About names the version and has the same press, and so does the Toasti menu.
Tabs come back after the restart, as after any quit (`docs/settings.md`,
"The session").

Only a copy built by `scripts/release-mac` does this, because only that build
is told its version. Every other build never checks.

## What travels

Releases are [GitHub releases](https://github.com/Netko-Labs/toasti/releases)
of this repository, tagged `v0.2.0` and so on.

```mermaid
flowchart LR
  A[Installed copy] -- latest-darwin-arm64.json --> B{Signed, and newer?}
  B -- no --> A
  B -- yes --> C[The start of the .pack: a list of every file]
  C --> D[Download only the parts this copy lacks]
  D --> E[Rebuild, check every file and Apple's signature]
  E -- Restart --> F[Swap the two apps, start the new one]
```

| In a release | What it is |
| --- | --- |
| `latest-darwin-arm64.json` | The version and the pack's address, signed with our Ed25519 key |
| `Toasti-0.2.0-darwin-arm64.pack` | The whole app: a list of its files, then each file compressed. Only Toasti reads it |
| `Toasti-0.2.0.dmg` | The first copy, for a person to download. Updates never use it |

A first download is about 180 MB. A shell change is about 55 MB, because
Chromium's files are already there. Metal does all of it: the checks, the
download and the swap (`createUpdater` in mirin's `docs/metal/desktop.md`).
`src/updates/` only says where to look, which key to trust and when a copy
works.

## Ship a release

1. Set the next version in `packages/browser/src/version.ts` and merge it.
2. If Chromium, its patches or `chromium/mac-native` changed since the last
   release, build and package the engine again. The release takes the packaged
   engine, not the newest build, so skipping this ships the old one. The
   packager won't overwrite, so give it a new folder.

   ```sh
   scripts/build-chromium perf chrome
   TOASTI_PERF_OUT="$PWD/chromium/out/engine-0.3.0" scripts/package-mac-perf
   ```

3. From this Mac, with both repositories on `main` and nothing uncommitted,
   build it and try it. Quit any other Toasti first, since both use the same
   profile.

   ```sh
   scripts/release-mac build
   open chromium/out/release-0.2.0-abc1234/Toasti.app
   ```

   Delete or zip the builds you're done with. While two copies of Toasti.app
   exist, macOS may open the wrong one from the Dock.

4. Have Apple check that build. This staples Apple's ticket to the app, then
   makes `Toasti-0.2.0.dmg` beside it and has that checked too. Each check
   usually takes a few minutes. After a refusal, Apple's log says which file to
   fix.

   ```sh
   scripts/release-mac notarize chromium/out/release-0.2.0-abc1234
   ```

5. Publish exactly that build. `publish` refuses one Gatekeeper would stop.

   ```sh
   scripts/release-mac publish chromium/out/release-0.2.0-abc1234 --notes notes.md
   ```

`publish` packs and signs the app, uploads it to a draft and publishes the
draft once it is whole. `--draft` stops before that last step. Without
`--notes`, GitHub writes them from the pull requests.

GitHub's "latest" skips releases marked as a pre-release, and so does Toasti.
Publish an alpha as a normal release.

To take a release back, revert the change, raise the version and ship that.
Copies only move to a higher version. `build --any-commit` builds an unmerged
commit to try, and `publish` refuses it.

## The first channel

Releases 1 to 5 came from `updates.toasti.dev` (the R2 bucket
`toasti-updates`) and had plain numbers. Those copies know no other address.
The channel's last release, 6, is 0.2.0, which looks at GitHub from then on.
Keep the channel up, unchanged, while anyone may still run one of them.

## The keys

- **Update key.** Its secret half is in this Mac's login Keychain as
  `Toasti update signing key`. The public half is `UPDATE_KEY` in
  `src/updates/channel.ts`. Lose the secret and no installed copy can ever
  update again, so keep a copy in a password manager. This puts it on the
  clipboard: `security find-generic-password -s "Toasti update signing key" -w | pbcopy`.
- **Developer ID.** An update must be signed by the same Apple team as the
  installed copy (`scripts/mac-signing.sh`).
- **Notary sign-in.** `notarize` uses the Keychain item `toasti-notary`: an
  app-specific password for the developer account's Apple ID, made at
  account.apple.com. To replace it, run
  `xcrun notarytool store-credentials toasti-notary --team-id <team>`. An error
  about "a required agreement" means the Account Holder has a new one to accept
  at developer.apple.com.
- **GitHub.** Uploads use the `gh` sign-in on this Mac (`gh auth login`).

## Install the first copy

Open the release's `.dmg` and drag Toasti to Applications. `~/Applications`
works too. The app's folder has to belong to the person running it. Releases
before 0.3.1 weren't notarized: Gatekeeper stops a copy of those that came
through a browser. Updates never needed it, since Toasti checks them itself and
they carry no quarantine mark.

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
