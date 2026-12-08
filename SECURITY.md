# Security

## Safe deployment

- Keep Tapintory and Spoolman bound to localhost as provided by `compose.public.yaml`.
- Use Tailscale Serve or a trusted HTTPS reverse proxy for phone access.
- Never expose Spoolman directly to the public internet; it does not use Tapintory's owner login.
- Use a unique owner password and protect Raspberry Pi and Tailscale accounts with strong authentication.
- Keep full installation backups private because they may contain connection tokens.
- Back up before upgrades and install host security updates regularly.

## Reporting a vulnerability

Do not publish credentials, tokens, private URLs, database files, or an exploitable vulnerability in a public issue. Use the [private vulnerability report form](https://github.com/kickler1896/tapintory/security/advisories/new) and include the affected version, impact, and enough detail to reproduce the issue.

The project does not yet promise a fixed response time. Security fixes should be released separately from unrelated features when practical.

## Supported versions

During the private beta and initial 0.1.x release, only the newest released version receives security fixes.
