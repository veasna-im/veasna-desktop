#!/usr/bin/env bash
# Tries scripts/mac-sign.sh with a throwaway certificate made here: no real secret, nothing sent to
# Apple. It changes the keychain search list for a moment, so it runs only on CI machines.
set -euo pipefail
[ "${GITHUB_ACTIONS:-}" = true ] || { echo "Runs only on a GitHub-hosted Mac." >&2; exit 1; }
cd "$(dirname "$0")/.."
work="$(mktemp -d)"
trap './scripts/mac-sign.sh cleanup; rm -rf "$work"' EXIT
state="$RUNNER_TEMP/veasna-mac-sign"
no() { echo "FAILED: $1" >&2; exit 1; }
before="$(security list-keychains -d user)"

echo "== missing secrets stop it, by name"
if out="$(./scripts/mac-sign.sh setup 2>&1)"; then no "went on without secrets"; fi
grep -q 'mac-release environment: APPLE_CERTIFICATE_P12_BASE64 APPLE_CERTIFICATE_PASSWORD' <<< "$out" || no "unclear message: $out"
[ ! -e "$state" ] || no "left files behind"

echo "== only the exact app from the build job is accepted"
unsigned="$work/Veasna Lite.app/Contents"
mkdir -p "$unsigned/MacOS" "$unsigned/Resources"
cp /usr/bin/true "$unsigned/MacOS/veasna-desktop"
touch "$unsigned/Resources/icon.icns"
plutil -create xml1 "$unsigned/Info.plist"
plutil -insert CFBundleIdentifier -string im.veasna.lite "$unsigned/Info.plist"
pack() { COPYFILE_DISABLE=1 tar -C "$work" -cf "$work/$1.tar" "Veasna Lite.app"; sum="$(shasum -a 256 "$work/$1.tar" | cut -d ' ' -f 1)"; }
pack good
./scripts/mac-sign.sh unpack "$work/good.tar" "$sum" "$work/out"
if ./scripts/mac-sign.sh unpack "$work/good.tar" "" "$work/out1" 2> /dev/null; then no "accepted an app without a checksum"; fi
good="$sum"
touch "$unsigned/Resources/extra.dylib"
pack changed
if ./scripts/mac-sign.sh unpack "$work/changed.tar" "$good" "$work/out2" 2> /dev/null; then no "accepted a swapped app"; fi
if ./scripts/mac-sign.sh unpack "$work/changed.tar" "$sum" "$work/out3" 2> /dev/null; then no "accepted an extra file"; fi

echo "== throwaway certificate"
cat > "$work/cert.cnf" <<'CNF'
[req]
distinguished_name = dn
x509_extensions = ext
prompt = no
[dn]
CN = Developer ID Application: Throwaway Test (TEST000000)
[ext]
basicConstraints = critical,CA:false
keyUsage = critical,digitalSignature
extendedKeyUsage = critical,codeSigning
CNF
password="$(openssl rand -hex 12)"
/usr/bin/openssl req -x509 -newkey rsa:2048 -nodes -days 2 -config "$work/cert.cnf" -keyout "$work/key.pem" -out "$work/cert.pem" 2> /dev/null
/usr/bin/openssl pkcs12 -export -inkey "$work/key.pem" -in "$work/cert.pem" -out "$work/cert.p12" -passout "pass:$password"
APPLE_CERTIFICATE_P12_BASE64="$(base64 -i "$work/cert.p12")"
export APPLE_CERTIFICATE_P12_BASE64 APPLE_CERTIFICATE_PASSWORD=wrong APPLE_API_KEY_P8_BASE64=dGVzdA== APPLE_API_KEY_ID=test APPLE_API_ISSUER_ID=test MAC_SIGN_TEST=1

echo "== a wrong password stops it, and clean-up works after a failure"
if ./scripts/mac-sign.sh setup > /dev/null 2>&1; then no "accepted a wrong password"; fi
./scripts/mac-sign.sh cleanup
[ ! -e "$state" ] || no "clean-up left files behind"
[ "$(security list-keychains -d user)" = "$before" ] || no "the keychain list was not put back"

echo "== sign and make the disk image"
export APPLE_CERTIFICATE_PASSWORD="$password"
./scripts/mac-sign.sh setup
[ ! -e "$state/cert.p12" ] || no "the .p12 file is still there"
app="$work/Test App.app"
mkdir -p "$app/Contents/MacOS"
cp /usr/bin/true "$app/Contents/MacOS/test"
plutil -create xml1 "$app/Contents/Info.plist"
plutil -insert CFBundleExecutable -string test "$app/Contents/Info.plist"
plutil -insert CFBundleIdentifier -string im.veasna.signtest "$app/Contents/Info.plist"
./scripts/mac-sign.sh sign "$app"
info="$(codesign -d --entitlements - -vv "$app" 2>&1)"
grep -q 'Authority=Developer ID Application: Throwaway Test' <<< "$info" || no "wrong signer: $info"
grep -q 'flags=.*runtime' <<< "$info" || no "no hardened runtime"
grep -q 'com.apple.security.device.camera' <<< "$info" || no "no entitlements"
./scripts/mac-sign.sh dmg "$app" "$work/Test App.dmg"
codesign --verify "$work/Test App.dmg"
mkdir "$work/mnt"
hdiutil attach -quiet -nobrowse -readonly -mountpoint "$work/mnt" "$work/Test App.dmg"
codesign --verify --deep --strict "$work/mnt/Test App.app"
[ "$(readlink "$work/mnt/Applications")" = /Applications ] || no "no Applications link"
hdiutil detach -quiet "$work/mnt"

echo "== clean-up"
./scripts/mac-sign.sh cleanup
[ ! -e "$state" ] || no "clean-up left files behind"
[ "$(security list-keychains -d user)" = "$before" ] || no "the keychain list was not put back"
echo "All good."
