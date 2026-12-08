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

## Connect a Bambu printer

Open **Printers → Add printer → Bambu Lab**. The Docker installer starts Tapintory and Spoolman. Bambu discovery also needs Home Assistant and SpoolmanSync.

### If you already use SpoolmanSync

1. Choose **I use SpoolmanSync** if prompted. Confirm your printer and its AMS trays or external spool inputs appear in SpoolmanSync.
2. Check that SpoolmanSync points to **the same Spoolman instance Tapintory uses**. Both apps need to refer to the same physical roll IDs. If you already have inventory in Spoolman, follow the [existing Spoolman setup](#existing-spoolman-or-advanced-installation) to connect Tapintory to that inventory.
3. Enter the SpoolmanSync address in the Bambu setup wizard. Run **Test connection** to check discovery, then choose **Save & discover**.

### If you are starting fresh

1. Choose **Set up SpoolmanSync** in the wizard. Install [ha-bambulab](https://github.com/greghesp/ha-bambulab) in Home Assistant and add your printer. Use the connection method supported by your model and firmware. Confirm that Home Assistant shows the printer and its filament inputs.
2. Set up [SpoolmanSync](https://github.com/gibz104/SpoolmanSync) and connect it to Home Assistant and the Spoolman instance Tapintory uses. Confirm that the printer and its inputs appear in SpoolmanSync.
3. Return to the Bambu setup wizard in Tapintory. Enter the SpoolmanSync address, test the connection, and save.

### Enable printer settings updates

You can assign rolls with just the SpoolmanSync address in Tapintory. Enable **Send filament settings through Home Assistant (optional)** and add your Home Assistant base URL and a long-lived access token from your Home Assistant profile. The Bambu integration must expose the `bambu_lab.set_filament` action, and the printer must accept it. Keep the token in Tapintory or your private local Docker configuration.

Use addresses reachable **from the Tapintory container**. For example, use a Home Assistant host address with port `8123` if that is where it listens. Inside a container, `localhost` means that container. Docker service names work when the containers share a network.

If SpoolmanSync runs in Docker on the same host as bundled Spoolman, add its container to Tapintory’s Compose network as well as its existing network. For the default clone and project name, this is normally `tapintory_default`. Declare it as an external network in the SpoolmanSync Compose file so it survives container recreation. SpoolmanSync can then use `http://spoolman:8000`. Tapintory can use the SpoolmanSync service name and its internal port on the shared network. Keep Spoolman’s published port localhost-only.

### Assign your first roll

With the printer idle, select a physical roll after discovery and choose **Choose filament input**. If you are following the first-run workshop, continue with its next step instead. If you have no rolls yet, choose **Open inventory** and add one. You can also start from any roll’s **Load on printer** action. Choose the Bambu printer and the AMS tray or external spool input holding the roll. Check the assignment in SpoolmanSync. If Tapintory reports that it sent filament settings, verify them on the printer itself. If the update is unavailable or fails, the assignment can still succeed. Set the material in Bambu Studio or on the printer as needed.

See [printer support](SUPPORT.md) for supported workflows and [troubleshooting](TROUBLESHOOTING.md#a-bambu-printer-is-missing-or-its-settings-do-not-update) if discovery or updates fail.

## Connect a Snapmaker U1

Use a supported U1 Extended Firmware release and enable **Spoolman Integration** in the firmware configuration. Set it to the same Spoolman instance Tapintory uses. In Tapintory, choose **Printers → Add printer → Snapmaker U1** and enter the printer’s Moonraker address. Select **Test connection**, then **Save printer**. The printer card shows all four tool heads and their available spool assignments.

## Set up a manual printer

Choose **Printers → Add printer** and select the printer family or **Other printer**. Enter the printer name and number of filament slots, then choose **Add manual printer**. Open a roll and choose **Load on printer** to record its location in Tapintory.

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
