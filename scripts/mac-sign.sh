#!/usr/bin/env bash
# Signs, notarizes and checks the Mac app for a release. The "macos-sign" job of
# .github/workflows/release.yml runs it on a GitHub-hosted Mac, inside the "mac-release" environment.
#
#   mac-sign.sh check                 stop with a clear message if a secret is missing
#   mac-sign.sh setup                 put the certificate in a temporary keychain, the API key in a private file
#   mac-sign.sh unpack <tar> <sha256> <dir>   unpack the unsigned app, if it is exactly what the build job made
#   mac-sign.sh sign <app>            sign the app (hardened runtime)
#   mac-sign.sh dmg <app> <dmg>       make the disk image and sign it
#   mac-sign.sh notarize <app|dmg>    have Apple notarize it, then staple the ticket
#   mac-sign.sh verify <app> <dmg>    signature, stapled tickets, Gatekeeper
#   mac-sign.sh cleanup               delete the keychain and key (safe to run at any point)
#
# Secrets, all of them in the "mac-release" environment and nowhere else; never printed:
#   APPLE_CERTIFICATE_P12_BASE64  "Developer ID Application" certificate with its private key (.p12), base64
#   APPLE_CERTIFICATE_PASSWORD    the password chosen when it was exported
#   APPLE_API_KEY_P8_BASE64       App Store Connect API key for notarization (.p8), base64
#   APPLE_API_KEY_ID              its key ID
#   APPLE_API_ISSUER_ID           its issuer ID
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
state="${RUNNER_TEMP:-${TMPDIR:-/tmp}}/veasna-mac-sign"
keychain="$state/signing.keychain-db"
fail() { echo "::error::$1" >&2; exit 1; }

# The search list, one path per line, without the quotes and indent `security` prints.
keychain_list() { security list-keychains -d user | sed -e 's/^[[:space:]]*"//' -e 's/"$//'; }
set_keychain_list() { # reads paths from stdin
  local paths=() p
  while IFS= read -r p; do [ -n "$p" ] && paths+=("$p"); done
  security list-keychains -d user -s ${paths[@]+"${paths[@]}"}
}
# Hash of the signing certificate; by hash, so a second one with the same name cannot be picked.
identity() {
  security find-identity -p codesigning "$keychain" \
    | sed -n 's/^ *[0-9]*) \([0-9A-F]\{40\}\) "Developer ID Application: .*/\1/p' | head -n 1
}
sign_args() {
  local id; id="$(identity)"
  [ -n "$id" ] || fail "No signing certificate: run '$0 setup' first."
  args=(--force --sign "$id" --keychain "$keychain")
  # The test uses a throwaway certificate, which Apple's timestamp service has no part in.
  if [ -n "${MAC_SIGN_TEST:-}" ]; then args+=(--timestamp=none); else args+=(--timestamp); fi
}

case "${1:-}" in
  check)
    missing=()
    for name in APPLE_CERTIFICATE_P12_BASE64 APPLE_CERTIFICATE_PASSWORD APPLE_API_KEY_P8_BASE64 \
      APPLE_API_KEY_ID APPLE_API_ISSUER_ID; do
      [ -n "${!name:-}" ] || missing+=("$name")
    done
    if [ "${#missing[@]}" -gt 0 ]; then
      fail "The Mac app was not signed or published. Missing in the mac-release environment: ${missing[*]}"
    fi
    echo "All signing secrets are set."
    ;;
  setup)
    "$0" check
    umask 077
    "$0" cleanup
    mkdir -p "$state"
    printf '%s' "$APPLE_API_KEY_P8_BASE64" | base64 -D > "$state/AuthKey.p8"
    printf '%s' "$APPLE_CERTIFICATE_P12_BASE64" | base64 -D > "$state/cert.p12"
    password="$(openssl rand -hex 24)"
    keychain_list > "$state/keychains.before"
    security create-keychain -p "$password" "$keychain"
    security set-keychain-settings -lut 7200 "$keychain"
    security unlock-keychain -p "$password" "$keychain"
    security import "$state/cert.p12" -k "$keychain" -f pkcs12 -P "$APPLE_CERTIFICATE_PASSWORD" -T /usr/bin/codesign > /dev/null \
      || fail "The certificate could not be opened: check APPLE_CERTIFICATE_P12_BASE64 and its password."
    rm -f "$state/cert.p12"
    # Lets codesign use the key without a dialog nobody can answer.
    security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$password" "$keychain" > /dev/null
    { echo "$keychain"; cat "$state/keychains.before"; } | set_keychain_list
    [ -n "$(identity)" ] || fail "The .p12 file has no 'Developer ID Application' certificate with its private key."
    echo "The certificate is in a temporary keychain."
    ;;
  unpack)
    [ -n "$3" ] && [ "$(shasum -a 256 "$2" | cut -d ' ' -f 1)" = "$3" ] || fail "This is not the app the build job made."
    if tar -tf "$2" | grep -vE '^Veasna Lite\.app/' | grep -q .; then fail "Unexpected files next to the app."; fi
    mkdir -p "$4"
    tar -C "$4" -xf "$2"
    # Only what belongs in the app: anything else would get our signature too.
    extra="$(cd "$4" && find "Veasna Lite.app" ! -type d ! \( -type f \( \
      -path "Veasna Lite.app/Contents/Info.plist" -o -path "Veasna Lite.app/Contents/MacOS/veasna-desktop" \
      -o -path "Veasna Lite.app/Contents/Resources/icon.icns" \) \))"
    [ -z "$extra" ] || fail "Unexpected files in the app: $extra"
    id="$(plutil -extract CFBundleIdentifier raw "$4/Veasna Lite.app/Contents/Info.plist")"
    [ "$id" = im.veasna.lite ] || fail "Wrong app: $id"
    ;;
  sign)
    sign_args
    codesign "${args[@]}" --options runtime --entitlements "$root/src-tauri/Entitlements.plist" "$2"
    codesign --verify --deep --strict "$2"
    ;;
  dmg)
    sign_args
    stage="$(mktemp -d)"
    ditto "$2" "$stage/$(basename "$2")"
    ln -s /Applications "$stage/Applications"
    rm -f "$3"
    hdiutil create -quiet -volname "$(basename "$2" .app)" -srcfolder "$stage" -fs HFS+ -format UDZO "$3"
    rm -rf "$stage"
    codesign "${args[@]}" "$3"
    ;;
  notarize)
    : "${APPLE_API_KEY_ID:?}" "${APPLE_API_ISSUER_ID:?}"
    upload="$2"
    if [ -d "$2" ]; then upload="$state/app.zip"; ditto -c -k --keepParent "$2" "$upload"; fi
    xcrun notarytool submit "$upload" --key "$state/AuthKey.p8" --key-id "$APPLE_API_KEY_ID" \
      --issuer "$APPLE_API_ISSUER_ID" --wait --timeout 30m
    # Fails when Apple refused it: there is no ticket then.
    xcrun stapler staple "$2"
    ;;
  verify)
    codesign --verify --deep --strict "$2"
    xcrun stapler validate "$2"
    xcrun stapler validate "$3"
    spctl --assess --type execute -vv "$2"
    spctl --assess --type open --context context:primary-signature -vv "$3"
    ;;
  cleanup)
    if [ -f "$state/keychains.before" ]; then set_keychain_list < "$state/keychains.before" || true; fi
    if [ -f "$keychain" ]; then security delete-keychain "$keychain" || true; fi
    rm -rf "$state"
    ;;
  *)
    fail "Usage: $0 check | setup | unpack <tar> <sha256> <dir> | sign <app> | dmg <app> <dmg> | notarize <file> | verify <app> <dmg> | cleanup"
    ;;
esac
