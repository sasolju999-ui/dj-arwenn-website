#!/bin/sh
# Cloudflare Pages build command. Configure the ZIP URL in a private build variable.
set -eu

: "${PAGES_RELEASE_BUNDLE_URL:?Configure the approved gallery ZIP URL}"
: "${PAGES_RELEASE_BUNDLE_SHA256:?Configure the SHA-256 of the approved gallery ZIP}"

case "$PAGES_RELEASE_BUNDLE_URL" in
  https://*) ;;
  *) echo 'The gallery ZIP URL must use HTTPS.' >&2; exit 1 ;;
esac
case "$PAGES_RELEASE_BUNDLE_SHA256" in
  *[!0-9a-fA-F]*) echo 'Invalid gallery ZIP SHA-256.' >&2; exit 1 ;;
esac
if [ "${#PAGES_RELEASE_BUNDLE_SHA256}" -ne 64 ]; then
  echo 'Invalid gallery ZIP SHA-256.' >&2
  exit 1
fi

workspace=$(mktemp -d)
trap 'rm -rf "$workspace"' EXIT
cd "$(dirname "$0")/.."
if ! curl --silent --fail --proto '=https' --max-time 120 --max-filesize 33554432 \
  --output "$workspace/release.zip" -- "$PAGES_RELEASE_BUNDLE_URL"; then
  echo 'Could not download the approved gallery ZIP.' >&2
  exit 1
fi
python3 scripts/build-pages-release.py "$workspace/release.zip" "${1:-dist/pages}" \
  --sha256 "$PAGES_RELEASE_BUNDLE_SHA256"
