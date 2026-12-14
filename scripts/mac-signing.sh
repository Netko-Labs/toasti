# Shared by the macOS build and packaging scripts. Local builds use a
# persistent identity so the Keychain can recognize successive versions.
toasti_signing_identity() {
  local candidates
  candidates=$(/usr/bin/security find-identity -v -p codesigning |
    awk '/^[[:space:]]*[0-9]+\) / && length($2)==40 {print toupper($2)}')
  toasti_choose_identity "$candidates"
}

toasti_choose_identity() {
  local candidates=$1 identity
  identity=$(printf '%s' "${TOASTI_MAC_SIGN_IDENTITY:-$candidates}" | tr '[:lower:]' '[:upper:]')
  if [[ ! "$identity" =~ ^[A-F0-9]{40}$ ]] || ! grep -Fxq "$identity" <<<"$candidates"; then
    echo 'Choose one valid signing certificate with TOASTI_MAC_SIGN_IDENTITY (SHA-1 from security find-identity -v -p codesigning).' >&2
    return 1
  fi
  printf '%s\n' "$identity"
}

toasti_verify_engine() {
  local engine=$1 identity=$2
  /usr/bin/codesign --verify --deep --strict \
    -R="identifier \"dev.netko.toasti.chromium\" and certificate leaf = H\"$identity\"" "$engine"
}

toasti_stage_engine() {
  local engine=$1 identity=$2 framework version part
  ditto "$root/chromium/src/out/Perf/Chromium.app" "$engine"
  /usr/bin/plutil -replace CFBundleIdentifier -string dev.netko.toasti.chromium "$engine/Contents/Info.plist"
  framework="$engine/Contents/Frameworks/Chromium Framework.framework"
  version="$framework/Versions/$CHROMIUM_VERSION"
  if ! LC_ALL=C grep -aFq 'Toasti Safe Storage' "$version/Chromium Framework"; then
    echo 'Rebuild the engine with scripts/build-chromium perf chrome before packaging.' >&2
    return 1
  fi
  for part in "$version"/Libraries/*.dylib "$version"/Helpers/*.app \
      "$version"/Helpers/{app_mode_loader,chrome_crashpad_handler,web_app_shortcut_copier} \
      "$framework" "$engine"; do
    /usr/bin/codesign --force --sign "$identity" --timestamp=none "$part"
  done
  toasti_verify_engine "$engine" "$identity"
}

# Publish a path only after signing succeeds. Running instances keep their
# original engine even if the next build is packaged in another directory.
toasti_select_engine() {
  local pointer
  mkdir -p "$root/chromium/out"
  pointer=$(mktemp "$root/chromium/out/.current-mac-perf.XXXXXXXX")
  printf '%s\n' "$1" > "$pointer"
  mv "$pointer" "$root/chromium/out/current-mac-perf"
}
