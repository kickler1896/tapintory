# Tapintory user guide

Tapintory treats a filament product and its physical rolls as one grouped inventory item. A card can show a quantity of three without cluttering the inventory with three identical cards. Open the card to see each physical roll, its weight, and whether it is stored or loaded.

## Add filament

Open **Inventory**, choose **Add filament**, and select the brand, material, and finish. Enter the color name and choose a basic color or use the custom color wheel. New rolls default to 1000 g, but both starting and remaining weight can be typed directly.

Choose **Add to inventory** when the roll does not need a tag. Choose **Write tag and add** on a compatible Android phone to create the roll and program its NFC tag in one flow.

Product code and empty-spool weight are under **Advanced**. They are optional.

## Add or remove matching rolls

Open an inventory item and use the **+** or **−** control beside its name. New matching rolls are placed in Storage and start at the product's default full weight. Removing a roll asks which physical roll should be removed so a loaded roll is not changed accidentally.

## Use an NFC tag

Unlock an Android phone and tap the NTAG215 tag. The phone opens the exact physical roll in Tapintory. Choose an action:

- **Load on printer** — select a configured printer and, when needed, its tool head, AMS tray, external spool input, or manual slot.
- **Move to storage** — unload the roll without changing its weight.
- **Correct weight or refill** — type the measured weight, adjust it, or use quick refill to restore the product's default full weight.
- **Write NFC tag** — program or reuse a tag for the selected roll.

NFC writing requires a compatible Android browser and a secure HTTPS address. Reading a programmed web tag can work through the phone's normal NFC handling even when the browser cannot write tags.

## Printers

Open **Printers** to add, rename, edit, or remove a printer. Selecting a printer shows the rolls currently loaded in its tool heads or material slots. Tapintory shows tool heads for Snapmaker U1, AMS trays and external spool inputs reported by SpoolmanSync for Bambu, and numbered slots for manual printers.

To retire a printer, open its **Edit** panel and choose **Remove printer**. Removing a discovered Bambu printer hides it from this Tapintory installation and its assignment picker. Your rolls and upstream printer records stay in place. To make it visible again, open **Removed Bambu printers** on the Printers page and choose **Show again**.

Use the [printer setup instructions](INSTALL.md#connect-a-bambu-printer) for connected Bambu and Snapmaker printers or for manual tracking. For Bambu, check the assignment result separately from any printer settings update. If the assignment saved while the update was unavailable, enter the material settings on the printer or in Bambu Studio.

### Check a print and track usage

On **Printers**, choose **Check print** and enter the sliced grams required for each physical roll. Tapintory checks every selected roll independently and reports any shortage before printing.

Choose **Usage** to see completed Moonraker jobs and manual deductions. Moonraker records are imported for history but are not deducted again because Moonraker's Spoolman integration already performs that update. For an unsupported printer, choose **Record usage**; manual records can be undone if the wrong roll or amount was selected.

## Product lookup

While adding filament, use **Find a known product** to search the configured SpoolmanDB catalog. Selecting a result fills its manufacturer, product name, material, color, full weight, empty-spool weight, and product identifier. Review catalog values before saving because manufacturers can revise products.

## OpenPrintTag and existing tags

Tapintory continues to read and write its simple NTAG215 HTTPS links from compatible Android phones. It can also pass full OpenPrintTag scans from a compatible ISO15693/NFC-V reader to Spoolman for decoding. Full OpenPrintTag writing requires compatible reader hardware; Web NFC cannot replace that raw tag-writing hardware.

## Favorites, orders, and archive

Tap the star on an inventory card or roll page to mark a filament as a favorite. When the last usable roll of a favorite product becomes empty, Tapintory adds it to the order list. The notification-style button beside **My filament** opens that list.

Empty rolls move to **Archive** so the main inventory stays useful. From Archive, restore a roll to inventory or reuse its NFC tag for a different roll.

## Search and storage

Search matches brand, material, finish, color, and location. The **Storage** tab shows only rolls not currently loaded. **Inventory** shows the grouped, complete collection and supports editing from either tab.

## Back up your data

Open **Settings → Backups** to download a portable backup or create a server-side backup. Tapintory also makes one automatic backup per day and keeps the newest 14. Keep a downloaded copy somewhere other than the Raspberry Pi before a major upgrade.
