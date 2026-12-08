# Tapintory

**Tap a spool. Know your inventory.**

Tapintory is a phone-first filament manager for tracking physical rolls, remaining weight, storage, NFC tags, and printer destinations.

The self-hosted Docker installation includes Spoolman, owner authentication, and automatic application backups.

## Current features

- Grouped inventory with physical-roll counts and locations
- Search by brand, color, material, and location
- NFC tag writing and tap-to-open roll pages on supported Android devices
- Storage, archive, favorites, and automatic reorder list
- Individual remaining-weight tracking
- Optional Snapmaker U1 tool-changer integration
- Optional Bambu filament assignment through SpoolmanSync and Home Assistant
- Responsive installable web app

## Architecture

Tapintory uses Spoolman as its inventory engine and adds a mobile workflow and optional printer adapters. The app is a small Node.js service with a browser-based interface and a local SQLite database for favorites and orders.

## Install on a Raspberry Pi or Linux server

With Git and Docker Compose v2 installed, run:

```sh
git clone https://github.com/kickler1896/tapintory.git tapintory && ./tapintory/scripts/install.sh
```

Both services listen on localhost by default. Follow the [installation guide](docs/INSTALL.md) to create the owner account on a headless server and set up HTTPS for your phone.

## Development

Use Node.js 22 and a reachable Spoolman instance. From the checkout, set `SPOOLMAN_URL` to your development Spoolman server:

```sh
mkdir -p data
SPOOLMAN_URL=http://127.0.0.1:7912 APP_DB_PATH=./data/tapintory-dev.db npm start
```

Open `http://127.0.0.1:3100` and use this development server on a trusted network. Run `npm run release:check` for the test and syntax checks. Integration tests use isolated mock services.

## Upgrade safely

```sh
./scripts/upgrade.sh
```

The upgrader refuses to overwrite uncommitted source changes, makes a complete installation backup, saves the running Tapintory image, pulls updates when a Git origin exists, rebuilds, and waits for the health check. If the update fails, the upgrader attempts to restart the previous Tapintory image. Keep the pre-upgrade backup for database recovery.

## Configuration

Only `SPOOLMAN_URL` is required. Printer integrations are optional and remain hidden when they are not configured.

Add printers from **Printers → Add printer**. See the setup guides for [Bambu](docs/INSTALL.md#connect-a-bambu-printer), [Snapmaker U1](docs/INSTALL.md#connect-a-snapmaker-u1), and [manual printers](docs/INSTALL.md#set-up-a-manual-printer). Bambu assignments use SpoolmanSync. Provide Home Assistant credentials to Tapintory if you also want it to try sending material settings to the printer.

For environment-based configuration, use `SPOOLMANSYNC_URL` for assignments and `HA_URL` with `HA_ACCESS_TOKEN` for optional printer updates. Existing advanced installations can use [the SpoolmanSync database override](docs/INSTALL.md#existing-spoolman-or-advanced-installation).

The installer stores data in `data/tapintory` and `data/spoolman`. The advanced Compose setup uses the `tapintory-data` named volume. Existing installations can retain another named volume with `TAPINTORY_DATA_VOLUME`, set `TAPINTORY_DATA_EXTERNAL=true`, and retain its database filename with `APP_DB_PATH`.

Do not expose the raw HTTP ports directly to the public internet. Use Tailscale Serve or a trusted HTTPS reverse proxy. Spoolman has no built-in authentication and remains localhost-only in the public Compose file.

## Backups and migrations

Settings can download a full JSON backup, create an immediate server backup, or preview and merge a restore. Tapintory writes a daily backup under the persistent data volume and retains the latest 14. Owner passwords, sessions, and Home Assistant tokens are intentionally excluded. Database changes are recorded in `schema_migrations` and applied once.

## Project status

Tapintory is preparing for its first public beta. Review the changelog before each upgrade and keep the generated backup archives until the upgraded installation has been verified.

## Documentation

- [User guide](docs/USER_GUIDE.md) — everyday inventory, NFC, archive, favorites, and printer workflows
- [Installation and recovery](docs/INSTALL.md) — first installation, upgrades, backups, and restores
- [Printer support](docs/SUPPORT.md) — what is automatic, assisted, or manual
- [Troubleshooting](docs/TROUBLESHOOTING.md) — common problems and safe fixes
- [Privacy](PRIVACY.md) and [security](SECURITY.md) — local data, network access, and reporting issues
- [Architecture](docs/ARCHITECTURE.md) — components, data ownership, and integration boundaries
- [Contributing](CONTRIBUTING.md) — local checks and pull-request expectations

The [0.1.0 release notes](docs/releases/0.1.0.md) summarize the first public-ready feature set. The [release checklist](RELEASE_CHECKLIST.md) records the remaining publication decisions.

## License

Tapintory is free software licensed under the [GNU Affero General Public License version 3](LICENSE). You may use, study, share, and modify it under that license. Modified versions offered to users over a network must also offer those users the corresponding source.
