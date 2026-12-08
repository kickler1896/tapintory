#!/bin/sh
set -eu

ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
cd "$ROOT"

git rev-parse --show-toplevel >/dev/null

VERSION=$(tr -d '[:space:]' < VERSION)
[ -n "$VERSION" ] || { printf '%s\n' "VERSION is empty." >&2; exit 1; }

DESTINATION=${1:-"$ROOT/releases"}
mkdir -p "$DESTINATION"
DESTINATION=$(CDPATH= cd -- "$DESTINATION" && pwd)
ARCHIVE="$DESTINATION/Tapintory-$VERSION-release-candidate.tar.gz"

printf '%s\n' "Running release checks..."
npm run release:check

STATUS=$(git status --porcelain)
if [ -n "$STATUS" ]; then
  printf '%s\n' "Refusing to package an uncommitted working tree." >&2
  exit 1
fi

STAGE=$(mktemp -d "${TMPDIR:-/tmp}/tapintory-release.XXXXXX")
trap 'rm -rf "$STAGE"' EXIT HUP INT TERM
PACKAGE_ROOT="$STAGE/Tapintory-$VERSION"
mkdir -p "$PACKAGE_ROOT"

git archive --format=tar -o "$STAGE/source.tar" HEAD
tar -xf "$STAGE/source.tar" -C "$PACKAGE_ROOT"

tar -czf "$ARCHIVE" -C "$STAGE" "Tapintory-$VERSION"
printf '%s\n' "Created $ARCHIVE"
