# Privacy

Tapintory is designed to be self-hosted. The application does not require a Tapintory cloud account, advertising service, or analytics service.

Your installation stores filament inventory, printer names and connection settings, favorites, orders, owner authentication data, and app preferences on the host you control. Optional integrations send only the requests needed for their workflows to the addresses you configure, such as Spoolman, Home Assistant, SpoolmanSync, or a printer service.

Portable backups intentionally exclude owner passwords, active sessions, and Home Assistant access tokens. Full installation archives can include the `.env` file and local databases, so treat them as sensitive and store them securely.

NFC tags contain a link to a physical roll. Anyone who can read a tag can see that link. Access to the linked page still follows the authentication and network access rules of your installation.

Tapintory has no telemetry in version 0.1.0. Review release notes before upgrading in case this policy changes. Project maintainers cannot access or recover a self-hosted installation unless its owner deliberately shares data or grants access.
