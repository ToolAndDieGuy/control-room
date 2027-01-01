# Control Room

The control, organization and configuration center for a Home Assistant dashboard, with a maintenance utility
built in.

Control Room manages a dashboard you already have, in place. It stays a normal dashboard: Home Assistant's own
editor keeps working. Control Room adds:

- **The Control Room Center**, a sidebar page for administrators:
  - **Board:** your dashboard, drawn with its own live cards. Click a card to edit, move, resize, duplicate or delete
    it, or drag it somewhere else; press **+** to add one. Nothing on the Board switches a device. Beside it is the
    **to-do list**: entities that no longer exist, renames, new devices, tiles that should hide or show, and cards
    with an error. Each has a button that fixes it, and cards that need fixing carry a **Fix** badge.
  - **Cards:** every card on the dashboard by type, and every card you could add (Home Assistant's own, Control
    Room's, your packs such as Mushroom), each drawn before you add it.
  - **Settings:** which dashboard, what counts as to do, colours; and **Advanced** for reviewed devices, card
    libraries and packs, and what's going on inside.
- **`sensor.control_room_maintenance`**, kept current without opening anything. Its state is the drift count; the
  details are in its attributes.
- **Actions** for automations: `control_room.scan` and `control_room.backup_dashboard`.
- **27 cards made for the dashboard**, in one calm style. They find their own entities, check that a command really
  worked, know what's normal, and need no templates: alarms you can quiet, a checked "lock up", readings that say when
  they'll pass a limit, upkeep, batteries with the weeks they have left, and more. See
  [the dashboard cards](docs/DASHBOARD-CARDS.md).
- **Your home in 3D:** a model drawn from your floor plan, with every light and device in place. Press a dot
  for that thing's own card, play music, speak live to a room, and edit the picture in the Center. See [its README](custom_components/control_room/frontend/libraries/home-3d/README.md).
- **Card libraries:** a card SDK so you can build your own cards that work on any dashboard. The built-in core library
  has `cr-maintenance-card` and `cr-level-frame`, which gives any card, Mushroom's included, ISA-101 colours.

![Some of the cards, in a made-up house](docs/images/cards.png)

Every change the Center makes to the dashboard is checked against what's there now, backed up first, saved
through Home Assistant's own dashboard API, and offered back with **Undo**.

## Requirements

Home Assistant 2026.11 or newer.

## Install

**From the Marketplace:** go to Settings → Marketplace → ⋮ → Custom repositories, add this repository as an
*Integration*, install **Control Room**, and restart.

**By hand:** copy `custom_components/control_room` into your Home Assistant's `/config/custom_components/`, using the
Samba share or Studio Code Server's upload. Then restart Home Assistant.

Then go to **Settings → Devices & services → Add integration → Control Room** and pick the dashboard to manage (for
example `control-room`). **Control Room Center** appears in the sidebar.

## First run

1. Open **Control Room Center**. The Board shows your dashboard, with the to-do list beside it (on a phone, switch
   between **To do** and **Board** at the top).
2. The list starts with every device you haven't reviewed. Put the ones you want on the dashboard, and press
   **Not for the dashboard** for the rest. To start from a clean list instead, go to **Settings → Advanced** and press
   **Mark everything as reviewed**, or **Use the old self-check's list** if your dashboard has a hand-kept self-check
   card (the one with the `refs`, `known` and `synced` lists).
3. Add the to-do card to the dashboard if you like: `type: custom:cr-maintenance-card`.

The new check runs alongside any self-check you already have and never edits it.
[docs/MAINTENANCE.md](docs/MAINTENANCE.md) explains how to switch over.

## How it's built

All of the frontend is ES modules with no build step. Each kind of action belongs to one **service** (Home
Assistant's connection, the dashboard, backups, settings, libraries, packs, cards, maintenance, notifications,
navigation, control, history, timed actions and so on). Services, pages and card libraries never call each other. Everything goes through one **coordinator**,
which:

- checks each module's contract (the actions it provides and requires, and the events it emits and listens to);
- refuses anything outside a contract;
- traces every request.

A test fails the build if any module imports another. Details are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md),
and every action is listed in [docs/ACTIONS.md](docs/ACTIONS.md).

- [The maintenance utility](docs/MAINTENANCE.md)
- [The dashboard cards](docs/DASHBOARD-CARDS.md)
- [Card libraries and card packs](docs/CARD-LIBRARIES.md)
- [Library template](examples/library-template)

## What it changes, and privacy

- **Its own files:** `.storage/control_room.settings`, `.storage/control_room.maintenance`, `.storage/control_room.home`
  (quieted alarms, the log and timed actions), dashboard backups in
  `/config/control_room/backups/`, your libraries in `/config/control_room/libraries/`, and your
  own files for the cards in `/config/control_room/private/`, only for who is logged in. All of them are in Home
  Assistant's backups.
- **The managed dashboard:** only when you apply something in the Center, and always after a backup.
- **Network:** none. Nothing leaves Home Assistant.
- **Access:** the Center and everything that changes the dashboard are for administrators. The dashboard's cards are for
  everyone who can log in: anyone may quiet an alarm, write in the log or set a timer, and a timed action runs with that
  person's own rights.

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
