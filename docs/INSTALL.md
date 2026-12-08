# Tapintory installation and recovery

## Requirements

- Raspberry Pi 5 with a 64-bit OS or a 64-bit Linux server
- Git and Docker Engine with the Docker Compose v2 plugin
- A regular Linux user that can run `docker info`
- At least 2 GB of free storage and unused local ports 3100 and 7912

## First installation

Run the following from the parent directory where Tapintory should live:

```sh
git clone https://github.com/kickler1896/tapintory.git tapintory && ./tapintory/scripts/install.sh
```

The installer uses the repository’s default branch so the Git-based updater can pull later releases. If it stops after cloning, run `./tapintory/scripts/install.sh` again from the same parent directory. It keeps your existing `.env` and data directories. On a new install, it records your user and group IDs so both containers can write to their bind mounts.

Tapintory listens at `http://127.0.0.1:3100` and bundled Spoolman at `http://127.0.0.1:7912`. Data lives under `tapintory/data/`.

## Create the owner account

On a host with a browser, open `http://127.0.0.1:3100`. For a headless host, open an SSH tunnel from your computer and leave it running:

```sh
ssh -N -L 3100:127.0.0.1:3100 USER@SERVER
```

Replace `USER@SERVER` with your SSH login, then open `http://127.0.0.1:3100` on your computer. Create the owner account before enabling remote access and save the recovery code somewhere private.

## Phone access and NFC

With Tailscale connected on the server and phone, run this on the server:

```sh
tailscale serve --bg 3100
```

Set `PUBLIC_BASE_URL` in `tapintory/.env` to the HTTPS address Tailscale displays. From the `tapintory` directory, apply it with:

```sh
docker compose -f compose.public.yaml up -d
```

Open the HTTPS address on your phone and sign in. NFC writing requires HTTPS and a supported Android browser. If you use a trusted HTTPS reverse proxy instead of Tailscale, proxy only Tapintory and use that HTTPS address as `PUBLIC_BASE_URL`. Keep Spoolman localhost-only.

## Existing Spoolman or advanced installation

The original `compose.yaml` supports an external Spoolman network and named Tapintory volume. Copy `.env.example` to `.env`, adjust its values, and start it with `docker compose up -d --build`. Existing SpoolmanSync database access remains available through `compose.spoolmansync.yaml`.

For an installation that relies on the SpoolmanSync database volume, copy the integration file to the standard local override name once:

```sh
cp compose.spoolmansync.yaml compose.override.yaml
docker compose up -d --build
```

The local override is intentionally ignored by Git. Keeping it in the installation folder ensures ordinary rebuilds retain the read-only SpoolmanSync mount and network instead of silently disconnecting Bambu printers.

## Back up

Tapintory creates daily application backups. You can also download an application backup from Settings. To capture both databases and `.env`, stop both services before running the installation backup:

```sh
docker compose -f compose.public.yaml stop tapintory spoolman
./scripts/backup-install.sh
docker compose -f compose.public.yaml up -d
```

Archives are written under `releases/backups` unless you pass another destination. Keep them private because they include `.env`. If the backup command fails, restart the services with the last command above and check the error.

## Upgrade

```sh
./scripts/upgrade.sh
```

The command stops if the checkout has uncommitted changes. The upgrader stops both services briefly to capture the installation backup before pulling and building. If the update fails, it attempts to restart the previous Tapintory image. Database migrations can require restoring the stopped-service backup.

Spoolman is not automatically upgraded with Tapintory. This prevents an unrelated Spoolman database migration from complicating Tapintory rollback. Upgrade Spoolman separately only after reviewing its release notes and creating an installation backup.

## Restore an installation archive

```sh
./scripts/restore-install.sh releases/backups/tapintory-DATE.tgz
```

Use an archive from your own installation and check its saved `VERSION` before restoring. Run the Tapintory version that created the backup when recovering from a migration failure. The script stages and checks the archive before asking you to type `RESTORE`. It then stops both services, saves their current data and `.env` in a recovery folder, and starts the services with the restored data and settings. Git source and Compose configuration stay on the version you selected.

## Useful checks

```sh
docker compose -f compose.public.yaml ps
docker compose -f compose.public.yaml logs --tail=100 tapintory
curl -fsS http://127.0.0.1:3100/api/health
```

If Tapintory reports an integration failure, open Settings → System health. Printer integrations are optional and can be reconfigured without removing inventory.
