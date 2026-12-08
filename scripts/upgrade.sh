#!/bin/sh
set -eu

ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
cd "$ROOT"

compose() { docker compose -f compose.public.yaml "$@"; }

command -v docker >/dev/null 2>&1 || { printf 'Docker is required.\n' >&2; exit 1; }
compose version >/dev/null
docker info >/dev/null

git rev-parse --show-toplevel >/dev/null
STATUS=$(git status --porcelain)
if [ -n "$STATUS" ]; then
  printf 'Upgrade stopped: save or commit the checkout changes first.\n' >&2
  exit 1
fi

OLD_IMAGE="tapintory-runtime-rollback:$(date -u +%Y%m%dT%H%M%SZ)"
docker image tag tapintory/tapintory:local "$OLD_IMAGE"

compose stop tapintory spoolman
if ! BACKUP=$(./scripts/backup-install.sh); then
  compose up -d --no-build
  printf 'Upgrade stopped because the installation backup failed.\n' >&2
  exit 1
fi
printf 'Created pre-upgrade backup: %s\n' "$BACKUP"

rollback() {
  printf 'Upgrade failed. Attempting to restart the previous runtime image.\n' >&2
  docker image tag "$OLD_IMAGE" tapintory/tapintory:local &&
    compose up -d --no-build || printf 'The previous runtime failed to restart.\n' >&2
  printf 'Source and database recovery may be required. Backup: %s\n' "$BACKUP" >&2
  exit 1
}

if git remote get-url origin >/dev/null 2>&1; then
  git pull --ff-only || rollback
else
  printf 'No Git origin is configured; upgrading the current source only.\n'
fi

compose config >/dev/null || rollback
compose up -d --build || rollback

attempt=0
until compose exec -T tapintory node -e 'Promise.all(["http://127.0.0.1:3100/api/health", "http://spoolman:8000/api/v1/health"].map(url => fetch(url, {signal: AbortSignal.timeout(2000)}))).then(results => process.exit(results.every(r => r.ok) ? 0 : 1)).catch(() => process.exit(1))' >/dev/null 2>&1; do
  attempt=$((attempt + 1))
  [ "$attempt" -lt 30 ] || rollback
  sleep 2
done

printf 'Tapintory %s and Spoolman are healthy. Backup: %s\n' "$(cat VERSION)" "$BACKUP"
