# Changelog

## 0.1.0 (2026-12-15)

First build.

- Control Room Center (sidebar, administrators): Overview, Organizer, Maintenance, Cards & packs, Settings, Diagnostics.
- Coordinator: contract-checked modules (provides / requires / emits / listens), access refused outside a contract,
  lazy start, timeouts, loop limit, sticky events, a live trace and a health check. Ten services, each owning one kind of
  action; the Center's pages and card libraries are modules too.
- Architecture check in the tests: no module imports another; only the gateway touches Home Assistant's connection; only
  the dashboard service saves; no element method replaces a DOM method.
- Maintenance utility: `sensor.control_room_maintenance`; renames caught from registry events and remembered registry ids
  and rewritten automatically (templates included); missing entities; new devices against a baseline; parked tiles synced
  with the label; every template rendered by Home Assistant (errors, slow, scans of every state); legacy baseline import;
  backups before every write (restore, download, delete); history.
- Card libraries: SDK (`/control_room/sdk.js`, Lit re-exported), built-in core library (`cr-maintenance-card`,
  `cr-level-frame`), your own in `/config/control_room/libraries/`, served under content hashes.
- Card packs: found from the dashboard resources and matched with the Marketplace (versions, updates); loaded into the
  Center for previews; any card can be held by a library card.
- Actions: `control_room.scan`, `control_room.backup_dashboard` (both return a response).
