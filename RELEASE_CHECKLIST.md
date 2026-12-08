# Release checklist

## Required before the first public release

- [x] Confirm automated tests pass on Node.js 22 for the candidate with the NFC fix
- [x] Public Compose configuration uses localhost-only defaults
- [x] Fresh installation, backup, guarded upgrade, rollback, and restore workflows are documented
- [x] User guide, printer support, privacy, security, troubleshooting, and contribution guidance exist
- [x] Version and changelog are current
- [x] Select and add a project license (GNU AGPL version 3)
- [x] Add the final public repository URL to installation examples
- [ ] Configure a private security-reporting address or repository security advisories
- [ ] Capture current phone screenshots without private inventory or host details
- [ ] After publication, run the one-line install from the canonical URL on a fresh host
- [x] Verify an isolated fresh install on physical Raspberry Pi ARM64 with both health endpoints returning healthy
- [ ] Rehearse backup and restore with both databases, and upgrade and rollback with a representative existing installation. Resolve recovery failures before inviting users to upgrade
- [x] Pin the tested Spoolman image and confirm compatibility on both CPU architectures in Docker Desktop
- [x] Prepare a fresh public Git history and inspect the packaged source for credentials and runtime data
- [ ] Verify the source archive served by a running release installation
- [ ] Tag and publish the verified release with notes, source archive, and checksum after approval

## 0.1.0 rehearsal

- [x] Fresh ARM64 install on Apple Silicon Docker Desktop reported both services healthy
- [x] Linux Node.js 22 release checks passed, 34 tests total
- [x] Operator verified the installation restore with a test owner and sample spool
- [x] Verify a fresh emulated AMD64 Linux install with the pinned Spoolman image, including runtime architecture and both health endpoints
- [x] Simulate an upgrade build failure on a live ARM64 stack and verify the previous runtime returns healthy
- [ ] Confirm the sample inventory is intact after runtime rollback
- [x] Operator opened the disposable stack over Tailscale HTTPS on Android
- [x] Operator wrote a physical NFC tag on Android after the fresh-install Spoolman fix
- [x] Operator confirmed tapping the written tag opens the correct spool on Android
- [x] Reran Linux Node.js 22 release checks with the NFC fix, 34 passed

## Every release

- [ ] Update `VERSION`, `package.json`, changelog, and release notes together
- [ ] Run `npm run release:check`
- [ ] Review migrations and restore compatibility
- [ ] Verify NFC add, read, rewrite, archive, and restore on Android
- [ ] Verify manual printer flow and every changed connected adapter
- [ ] Create a full installation backup before upgrading the reference installation
- [ ] Build the source archive with `npm run release:package`
- [ ] Inspect the archive for secrets, databases, and machine-specific addresses
