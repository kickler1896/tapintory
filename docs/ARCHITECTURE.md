# Architecture

Tapintory is a local-first web application designed to run beside Spoolman on a Raspberry Pi or Linux server.

```text
Phone or desktop browser
        │ HTTPS
        ▼
Tailscale Serve / trusted reverse proxy
        │ localhost HTTP
        ▼
Tapintory (Node.js) ───── Spoolman
        │                     │
        │                     └─ filament products and physical spools
        ├─ Tapintory SQLite database
        │  owner, sessions, settings, favorites, orders, migrations
        ├─ Snapmaker U1 / SpoolLink (optional)
        └─ SpoolmanSync + Home Assistant (optional Bambu bridge)
```

## Data ownership

Spoolman is the source of truth for filament products, physical spools, weights, and locations. Tapintory stores app-specific state and configuration in its own SQLite database. Printer services remain authoritative for their live hardware state.

## Network boundary

The public Compose file binds both HTTP services to localhost. Remote phone access should terminate HTTPS through Tailscale Serve or a trusted reverse proxy. Spoolman remains private because it does not provide Tapintory's owner authentication.

## Failure boundaries

Inventory remains usable when optional printer adapters are offline. Actions validate their destination and return a recoverable error instead of silently pretending hardware changed. Database schema migrations run once and are recorded. Automatic daily backups and installation archives cover different recovery levels.

## NFC format

Tags store an HTTPS URL that identifies one physical roll. They do not store the complete inventory record or printer credentials. Rewriting the tag changes its destination; it does not erase the roll from inventory.
