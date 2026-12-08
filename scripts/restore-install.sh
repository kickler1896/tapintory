#!/bin/sh
set -eu

ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
cd "$ROOT"
ARCHIVE=${1:-}
[ -n "$ARCHIVE" ] && [ -f "$ARCHIVE" ] || { printf 'Usage: ./scripts/restore-install.sh BACKUP.tgz\n' >&2; exit 1; }

umask 077
mkdir -p releases/backups
STAGE=$(mktemp -d "$ROOT/releases/backups/.restore.XXXXXX")
trap 'rm -rf "$STAGE"' EXIT
tar -tzf "$ARCHIVE" > "$STAGE/files"
if ! awk '
  /(^|\/)\.\.(\/|$)/ { invalid=1 }
  !/^(data(\/|$)|\.env$|VERSION$|compose\.public\.yaml$)/ { invalid=1 }
  END { exit invalid }
' "$STAGE/files"; then
  printf 'The archive contains unexpected paths.\n' >&2
  exit 1
fi
tar -xzf "$ARCHIVE" -C "$STAGE"
if [ ! -d "$STAGE/data/tapintory" ] || [ ! -d "$STAGE/data/spoolman" ] || [ ! -f "$STAGE/.env" ]; then
  printf 'The archive must contain both data directories and .env.\n' >&2
  exit 1
fi

printf 'This stops both services and replaces the installation data and .env. Type RESTORE to continue: '
read -r ANSWER
[ "$ANSWER" = "RESTORE" ] || { printf 'Restore cancelled.\n'; exit 1; }

RECOVERY=$(mktemp -d "$ROOT/releases/backups/before-restore-XXXXXX")
docker compose -f compose.public.yaml stop tapintory spoolman
if [ -d data ]; then mv data "$RECOVERY/data"; fi
if [ -f .env ]; then mv .env "$RECOVERY/.env"; fi
printf 'Previous data and configuration saved at %s\n' "$RECOVERY"

mv "$STAGE/data" data
mv "$STAGE/.env" .env
docker compose -f compose.public.yaml up -d --build
printf 'Restore started. Verify both services and inventory before removing the recovery copy.\n'
