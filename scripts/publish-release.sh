#!/usr/bin/env bash
# Uploads files to the release v<version>, and makes the release first if it is not there yet.
# The jobs that call it (.github/workflows/release.yml) run no npm or Cargo code.
#   publish-release.sh <version> <file>…       needs GH_TOKEN, GH_REPO and GITHUB_SHA
set -euo pipefail
cd "$(dirname "$0")/.."
v="$1"; shift
[[ "$v" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "::error::Not a version: $v" >&2; exit 1; }
[ "$#" -gt 0 ] || { echo "::error::Nothing to publish." >&2; exit 1; }
if ! gh release view "v$v" > /dev/null 2>&1; then
  # Another job may make it at the same moment: then the second look finds it.
  sed "s/@VERSION@/$v/" .github/release-body.md \
    | gh release create "v$v" --target "$GITHUB_SHA" --title "Veasna Lite $v" --notes-file - \
    || gh release view "v$v" > /dev/null
fi
gh release upload "v$v" "$@" --clobber
