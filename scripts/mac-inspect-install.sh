#!/usr/bin/env bash
# Builds Veasna Lite Inspect (the `inspect` feature, src-tauri/src/inspect.rs) and installs it as
# /Applications/Veasna Lite Inspect.app, next to the normal app. It has its own data folder
# (~/Library/Application Support/im.veasna.lite.inspect), so it is a separate device.
#
#   scripts/mac-inspect-install.sh            build, install, don't open it
#   scripts/mac-inspect-install.sh --open     also open it afterwards
#   scripts/mac-inspect-install.sh --no-build install the last build again
#
# The build gets the release relay list (VEASNA_RELAY_LIST_URLS, the repository variable via gh, or
# a git-ignored relay-list.local), as release builds do, so it can go online.
# Once it runs, `inspect.json` in its data folder has the token and a ready `claude mcp add` line.
# The MCP tool key_store switches the database key to a file, so later rebuilds never stop at the
# keychain's "Allow" prompt. Never used by CI or release builds.
set -euo pipefail
cd "$(dirname "$0")/.."

NAME="Veasna Lite Inspect"
ID="im.veasna.lite.inspect"
DEST="/Applications/$NAME.app"
build=1 open_it=0
for a in "$@"; do
  case "$a" in
    --open) open_it=1 ;;
    --no-build) build=0 ;;
    -h|--help) sed -n '2,16p' "$0"; exit 0 ;;
    *) echo "unknown option: $a" >&2; exit 2 ;;
  esac
done
[ "$(uname -s)" = Darwin ] || { echo "macOS only" >&2; exit 1; }
# The release relay list, as release builds get it: the variable, else the repository's Actions
# variable of the same name (read with gh), else a git-ignored relay-list.local file. Without
# any, the app uses the list built into veasna-core.
if [ -z "${VEASNA_RELAY_LIST_URLS:-}" ]; then
  VEASNA_RELAY_LIST_URLS="$(gh variable get VEASNA_RELAY_LIST_URLS -R veasna-im/veasna-desktop 2>/dev/null || true)"
  [ -n "$VEASNA_RELAY_LIST_URLS" ] || VEASNA_RELAY_LIST_URLS="$(cat relay-list.local 2>/dev/null || true)"
fi
export VEASNA_RELAY_LIST_URLS

if [ "$build" = 1 ]; then
  [ -d node_modules ] || npm ci
  npx tauri build --bundles app --features inspect --config src-tauri/tauri.inspect.conf.json
fi
target_dir="$(cd src-tauri && cargo metadata --format-version 1 --no-deps | python3 -c 'import json,sys; print(json.load(sys.stdin)["target_directory"])')"
APP="$target_dir/release/bundle/macos/$NAME.app"
[ -d "$APP" ] || { echo "missing $APP (build first)" >&2; exit 1; }

running() { pgrep -fq "$DEST/Contents/MacOS/"; }
if running; then
  echo "Quitting the running $NAME"
  osascript -e "tell application id \"$ID\" to quit" >/dev/null 2>&1 || true
  for _ in $(seq 1 20); do running || break; sleep 0.5; done
  if running; then pkill -f "$DEST/Contents/MacOS/" || true; sleep 1; fi
fi
rm -rf "$DEST"
ditto "$APP" "$DEST"
xattr -dr com.apple.quarantine "$DEST" 2>/dev/null || true
echo "Installed $DEST ($(git rev-parse --short HEAD))"
[ "$open_it" = 0 ] || open "$DEST"
echo "Connect: the \"claude\" line in ~/Library/Application Support/$ID/inspect.json (after the first start)."
