#!/bin/sh
set -eu

ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
cd "$ROOT"
umask 077
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
DEST=${1:-"$ROOT/releases/backups/tapintory-$STAMP-$$.tgz"}
mkdir -p "$(dirname "$DEST")"

[ -d data ] || { printf 'No data directory exists yet.\n' >&2; exit 1; }
TEMP=$(mktemp "$(dirname "$DEST")/.tapintory-backup.XXXXXX")
trap 'rm -f "$TEMP"' EXIT
tar -czf "$TEMP" data .env VERSION compose.public.yaml
if ! ln "$TEMP" "$DEST"; then
  printf 'Could not write backup without overwriting an existing file: %s\n' "$DEST" >&2
  exit 1
fi
printf '%s\n' "$DEST"

