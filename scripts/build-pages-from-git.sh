#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
exec python3 scripts/build-pages-release.py --from-git "${1:-dist/pages}"
