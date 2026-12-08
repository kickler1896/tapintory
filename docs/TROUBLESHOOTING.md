# Troubleshooting

Start with **Settings → System health**. Optional printer integrations may be unavailable while inventory and NFC features continue working.

## The phone cannot open Tapintory

Use the HTTPS Tailscale address, not the Raspberry Pi's local IP, when the phone is away from the same Wi-Fi. Confirm Tailscale is connected on both devices. On the Pi, verify `tailscale serve status` and that Tapintory reports healthy locally.

## NFC opens the wrong place or does nothing

Make sure the tag contains the current `PUBLIC_BASE_URL` and the physical roll identifier. If the address changed, open that roll in Tapintory and write the tag again. Remove thick metal-backed mounts or test the loose tag; metal can interfere with NFC unless the tag is designed for it.

## NFC writing is unavailable

Use a compatible Android phone and browser, open Tapintory over HTTPS, enable NFC, keep the screen unlocked, and approve the browser prompt. iPhone web browsers do not currently expose the same NFC-writing interface.

## A printer is unavailable

Open the printer's edit screen and run its connection check. Verify its address from the Raspberry Pi, not only from a desktop computer. A busy or unreachable printer should not prevent inventory changes; move the roll manually only if the physical action already occurred.

## A Bambu printer is missing or its settings do not update

Open the Bambu setup or edit screen and test the connection. Follow the result for the affected service.

- **SpoolmanSync is unreachable.** Check the service address and confirm both containers can reach each other. A service name requires a shared Docker network.
- **SpoolmanSync is reachable with no Bambu printers.** Check whether Home Assistant shows the printer and its filament inputs. Then check discovery in SpoolmanSync.
- **Spoolman instances differ or could not be confirmed.** Compare the Spoolman address configured in each service. On a shared network, different addresses can point to the same instance. Confirm the same physical roll and ID appear on both sides before assigning.
- **The assignment saved but the printer settings did not update.** Confirm the Home Assistant URL and token if you configured direct updates. Check whether the printer model and firmware accept the Home Assistant filament action. You can keep tracking the assigned roll and enter the material settings on the printer or in Bambu Studio.

If a Bambu printer disappears after rebuilding an advanced installation that uses SpoolmanSync’s saved Home Assistant connection, confirm `compose.override.yaml` still includes the required volume and network. Recreate Tapintory with `docker compose up -d --no-deps tapintory`. See the [Bambu setup guide](INSTALL.md#connect-a-bambu-printer) for the supported connection paths.

## Inventory shows duplicate submissions

Refresh once and search for the product before adding it again. Tapintory blocks common double taps, but a browser retry after a network interruption can make the result unclear. Restore only if the inventory is actually wrong.

## Restore or upgrade failed

Do not delete the data folders. The upgrade script attempts to restart the previous runtime image after an update failure. If a migration ran, use a verified stopped-service backup for data recovery. See [INSTALL.md](INSTALL.md) for the safe restore command. If asking for help, share logs with passwords, access tokens, Tailscale hostnames, and public addresses removed.
