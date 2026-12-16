# Control Room

The control, organization and configuration center for a Home Assistant dashboard, with a maintenance utility
built in.

Control Room manages a dashboard you already have, in place. It stays a normal dashboard: Home Assistant's own
editor keeps working. Control Room adds:

- **The Control Room Center**, a sidebar page for administrators:
  - **Overview:** the dashboard at a glance, what needs attention, and quick actions.
  - **Organizer:** views, sections and cards as a tree; search the whole config; reorder views and cards; edit a
    card's config; delete a card.
  - **Maintenance:** drift, renames (fixed automatically), missing entities, new devices, parked tiles (synced with
    one click), a template check (errors, slow templates, scans of every state), the baseline, and dashboard backups
    you can restore.
  - **Cards & packs:** Control Room card libraries (built in and your own), third-party card packs such as Mushroom
    (with versions and updates from the Marketplace), and a gallery that previews every card available.
  - **Settings** and **Diagnostics** (every module, its contract, and live traffic through the coordinator).
- **`sensor.control_room_maintenance`**, kept current without opening anything. Its state is the drift count; the
  details are in its attributes.
- **Actions** for automations: `control_room.scan` and `control_room.backup_dashboard`.
- **Card libraries:** a card SDK so you can build your own cards that work on any dashboard, plus two built-in
  cards: `cr-maintenance-card` and `cr-level-frame`. The level frame gives any card, Mushroom's included, ISA-101
  colours.

Every change the Center makes to the dashboard is checked against what's there now, backed up first, and saved
through Home Assistant's own dashboard API.

## Requirements

Home Assistant 2026.11 or newer.

## Install

**Option A: copy the folder.** Copy `custom_components/control_room` into your Home Assistant's
`/config/custom_components/`, using the Samba share or Studio Code Server's upload. Then restart Home Assistant.

**Option B: from the Marketplace.** Once this repository is on GitHub, go to Settings → Marketplace → ⋮ → Custom
repositories, add the repository as an *Integration*, install **Control Room**, and restart.

Then go to **Settings → Devices & services → Add integration → Control Room** and pick the dashboard to manage (for
example `control-room`). **Control Room Center** appears in the sidebar.

## First run

1. Open **Control Room Center → Maintenance**.
   - If your dashboard has a hand-kept self-check card (the one with the `refs`, `known` and `synced` lists),
     press **Import from legacy card**.
   - Otherwise, press **Accept current state** once the dashboard looks right.
2. Press **Check templates**. Errors, slow templates and scans of every state are listed with links into the
   Organizer.
3. Add the maintenance card to the dashboard: `type: custom:cr-maintenance-card`.
4. Optional: in **Cards & packs**, press **Load packs into this page** to preview your Mushroom cards and the rest.

The new check runs alongside any self-check you already have and never edits it.
[docs/MAINTENANCE.md](docs/MAINTENANCE.md) explains how to switch over.

## How it's built

All of the frontend is ES modules with no build step. Each kind of action belongs to one **service** (Home
Assistant's connection, the dashboard, backups, settings, libraries, packs, cards, maintenance, notifications,
navigation). Services, pages and card libraries never call each other. Everything goes through one **coordinator**,
which:

- checks each module's contract (the actions it provides and requires, and the events it emits and listens to);
- refuses anything outside a contract;
- traces every request.

A test fails the build if any module imports another. Details are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md),
and every action is listed in [docs/ACTIONS.md](docs/ACTIONS.md).

- [The maintenance utility](docs/MAINTENANCE.md)
- [Card libraries and card packs](docs/CARD-LIBRARIES.md)
- [Library template](examples/library-template)

## What it changes, and privacy

- **Its own files:** `.storage/control_room.settings`, `.storage/control_room.maintenance`, dashboard backups in
  `/config/control_room/backups/`, and your libraries in `/config/control_room/libraries/`. All of them are in Home
  Assistant's backups.
- **The managed dashboard:** only when you apply something in the Center, and always after a backup.
- **Network:** none. Nothing leaves Home Assistant.
- **Access:** the Center and every command except `control_room/info` are for administrators. The maintenance card
  shows other users the counts only.

## Development

```sh
npm install                      # Lit and esbuild, only to rebuild frontend/vendor/lit.js
sh dev/test.sh                   # architecture check, JS unit tests, Python tests
sh dev/test.sh e2e               # plus a real Home Assistant in headless Chrome
```

`dev/test.sh` expects a Python 3.14 virtualenv with `homeassistant` and `pytest-homeassistant` of the same version.
Point it at one with `CR_VENV=/path/to/venv`.

## Credits

Design and concept: **ToolAndDieGuy**. Built by Claude Opus 5.5.

## License

MIT
