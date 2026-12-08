# Printer and device support

Tapintory separates inventory tracking from printer control. Every printer can be represented as a location. Only integrations listed as connected can read or update a printer automatically.

| Device or workflow | Support | Notes |
| --- | --- | --- |
| Android NFC reading | Supported | Programmed tags open their specific roll page. |
| Android NFC writing | Supported where Web NFC is available | Requires HTTPS, permission, and an NTAG215-compatible tag. Browser/device support varies. |
| OpenPrintTag scanning | Supported through Spoolman 0.27.1+ and a compatible reader | OpenPrintTag uses ISO15693/NFC-V. UID matching and decoded payload scans are accepted. |
| OpenPrintTag writing | Requires compatible reader hardware | Browser-based NTAG writing remains separate; raw OpenPrintTag writing is not claimed. |
| iPhone NFC reading | Expected | Standard HTTPS tag links can open in the browser. |
| iPhone NFC writing in the web app | Not currently supported | Add inventory normally, then write with a compatible Android device. |
| Snapmaker U1 tool changer | Connected integration | Uses the configured U1/SpoolLink service and presents tool heads. Extended firmware behavior can change; test after firmware updates. |
| Bambu printers discovered by SpoolmanSync | Assisted integration | Assigns to reported AMS trays and external spool inputs. Printer-side updates depend on Home Assistant, the printer, and its firmware. |
| Printer without a connector | Manual tracking | Add it as a manual printer; Tapintory records the selected slot or printer location without controlling hardware. |

## Bambu limitation

An NTAG215 tag used by Tapintory is not a Bambu Lab RFID tag, and the AMS cannot read it as one. Tap the tag with the phone, choose the Bambu printer and filament input, then verify the assignment in SpoolmanSync. Whether a material profile appears in Bambu software depends on the configured Bambu/Home Assistant/SpoolmanSync workflow, not the NTAG215 tag itself.

## Filament settings

Tapintory tracks identity, location, and inventory. It does not automatically guarantee a printer-ready temperature or flow profile for every third-party filament. Use a tested printer preset and treat brand/material metadata as identification unless a connected integration explicitly maps it to a printer preset.

## Usage tracking capability

Moonraker job history can be imported when it contains Spoolman spool IDs. Tapintory deliberately does not deduct those records a second time. Bambu support currently synchronizes assignments; reliable automatic Bambu consumption still depends on the connected bridge exposing completed-job usage, so Tapintory labels it assignment-only rather than estimating silently.

## Support policy

The 0.1.x series is an early release intended for Raspberry Pi 5 and other 64-bit Linux Docker hosts. Back up before upgrading. Bug reports should include the Tapintory version, browser/device, printer integration type, and the redacted System health result.
