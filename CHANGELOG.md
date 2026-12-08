# Changelog

## Unreleased

- Remove and restore individual discovered Bambu printers without changing inventory or other connections.

- Guide new and existing SpoolmanSync users through setup, report connection and inventory problems, and offer a first spool assignment after discovery.

- Discover Bambu printers without a model allowlist, including external spool inputs reported by SpoolmanSync.
- Record filament assignments even when Home Assistant cannot apply settings to the printer.

- Independent print preflight checks across multiple physical rolls
- Usage history with safe manual deductions and undo
- Moonraker job-history import without duplicate Spoolman deductions
- Shared UID and OpenPrintTag scan endpoint for compatible readers
- SpoolmanDB product search while adding filament

## 0.1.0 - 2026-11-23

- Owner authentication and recovery
- Guided first-run setup
- Inventory, archive, favorites, order list, and NFC workflows
- Snapmaker U1, Bambu AMS, and manual-printer management
- Settings, diagnostics, backup/restore, and database migrations
- Public Docker installer with guarded upgrades and runtime rollback
- Automated integration and release-safety tests with continuous integration

