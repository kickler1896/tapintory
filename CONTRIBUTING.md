# Contributing to Tapintory

Thank you for helping make physical filament inventory simpler.

## Before opening a change

Search existing issues and describe the user problem before proposing a large feature. Keep printer-specific behavior behind an adapter so installations without that printer remain fully usable. Never add telemetry, hosted dependencies, or credential collection without an explicit design discussion.

## Local checks

Use Node.js 22 or newer. A real printer and production Spoolman database are not required for the automated suite.

```sh
npm test
npm run check
```

Tests use isolated mock services and temporary data. Add coverage for changes to authentication, migrations, backups, NFC identifiers, inventory mutations, or printer actions.

## Pull requests

Explain what changed, how it was verified, and what a phone user will notice. Include before/after screenshots for visible changes. Do not commit `.env`, databases, backup archives, tokens, or personally identifying hostnames. Keep migrations forward-safe and preserve existing data.

Contributions are submitted under the project's GNU AGPL version 3 license. Do not submit code you do not have the right to contribute.
