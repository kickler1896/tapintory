#!/bin/sh
set -eu

ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
cd "$ROOT"

say() { printf '%s\n' "$1"; }
fail() { printf 'Tapintory setup stopped: %s\n' "$1" >&2; exit 1; }

command -v docker >/dev/null 2>&1 || fail "Docker is required. Install Docker Engine and try again."
docker compose version >/dev/null 2>&1 || fail "Docker Compose v2 is required."
docker info >/dev/null 2>&1 || fail "Start Docker and make sure this account can access it."

umask 077

if [ ! -f .env ]; then
  cp .env.public.example .env
  if [ "$(id -u)" -ne 0 ]; then
    printf '\nHOST_UID=%s\nHOST_GID=%s\n' "$(id -u)" "$(id -g)" >> .env
  fi
  say "Created .env with safe local-only defaults."
else
  say "Keeping the existing .env file."
fi

mkdir -p data/tapintory data/spoolman releases/backups
chmod 700 data/tapintory data/spoolman releases/backups


say "Checking the Compose configuration..."
docker compose -f compose.public.yaml config >/dev/null

say "Downloading Spoolman and building Tapintory..."
docker compose -f compose.public.yaml pull spoolman
docker compose -f compose.public.yaml up -d --build

attempt=0
until docker compose -f compose.public.yaml exec -T tapintory node -e 'Promise.all(["http://127.0.0.1:3100/api/health", "http://spoolman:8000/api/v1/health"].map(url => fetch(url, {signal: AbortSignal.timeout(2000)}))).then(results => process.exit(results.every(r => r.ok) ? 0 : 1)).catch(() => process.exit(1))' >/dev/null 2>&1; do
  attempt=$((attempt + 1))
  [ "$attempt" -lt 30 ] || { docker compose -f compose.public.yaml logs --tail=80; fail "Tapintory or Spoolman did not become healthy."; }
  sleep 2
done

say ""
say "Installation directory: $ROOT"
say "Tapintory is running at http://127.0.0.1:3100"
if command -v tailscale >/dev/null 2>&1; then
  say "For secure phone access, run: tailscale serve --bg 3100"
fi
say "Open Tapintory to create the owner account and finish guided setup."
say "Future updates: ./scripts/upgrade.sh"

