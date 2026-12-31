# Card libraries and card packs

## Two kinds of cards

- **Control Room card libraries** are built on the Control Room SDK. Their cards talk to Control Room through the
  coordinator, with the permissions their manifest declares. Two ship built in and update with Control Room: **core**,
  and the **dashboard** cards. Yours live in `/config/control_room/libraries/<folder>/` and survive updates.
- **Card packs** are any third-party cards: Mushroom, auto-entities, button-card, and so on. Control Room finds them
  from your dashboard resources (whichever way they were installed). As an administrator on 2026.11+ it also matches
  them with your Marketplace installs for versions and updates. A library card can hold any pack card.

## A library

```
my-cards/
  library.json
  index.js          (the entry the loader imports)
  cards/hello-card.js
```

`library.json`:

| Field | |
|---|---|
| `id` | lowercase letters, digits and dashes; must match `createLibrary({ id })` |
| `name`, `version`, `description`, `author`, `homepage` | shown in the Center |
| `entry` | the module the loader imports (default `index.js`) |
| `cards` | `[{type, name, description, center}]`; `type` is the custom element name (it must contain a dash); `center` is optional, see [below](#an-editor-in-the-center) |
| `permissions` | the coordinator actions its cards may request (exact names or `prefix.*`; never `system.*`) |
| `listens` | the coordinator events its cards may hear (e.g. `maintenance.report`) |
| `requires_packs` | `[{id, min_version}]`, information for the Center |
| `enabled` | on or off until it's switched in the Center |

Start from `examples/library-template` (a card with a live template and a toast through the coordinator). After
adding or editing files: **Cards & packs → Rescan libraries**, then refresh the browser. Files are served under a
content hash, so browsers always get the new version.

## The SDK

```js
import { createLibrary, ControlRoomCard, html, css, nothing, unsafeCSS, TOKENS_CSS, levelName } from "/control_room/sdk.js";
```

**`createLibrary({ id })`** returns:

| | |
|---|---|
| `request(action, payload)` | ask the coordinator (only what `permissions` lists) |
| `on(event, fn)` | listen (only what `listens` lists); returns a function that stops listening |
| `defineCard(type, Class, {name, description, preview})` | define the element once and add it to Home Assistant's card picker |

**`ControlRoomCard`** (a `LitElement`, with Home Assistant's card interface already done):

| | |
|---|---|
| `this.hass`, `this.config` | Home Assistant's object and the card's config |
| `validateConfig(config)` | override: check and fill defaults; throw to show an error card |
| `this.cr` | the library handle (`this.cr.request(...)`) |
| `watchTemplate(key, template, variables)` | keeps `this.templates[key]` equal to the live result (needs `ha.subscribeTemplate`); paused while the card is off screen |
| `fireAction("tap" \| "hold" \| "double_tap")` | Home Assistant's own tap/hold actions for this card's config |
| `hassChanged(hass, old)` | override: called on every update (e.g. to pass `hass` to inner cards) |
| `getCardSize()`, `getGridOptions()` | defaults 3 and full width; override |
| `renderProblem(text)` | a small error card body |
| `isAdmin` | whether the person viewing is an administrator |

Lit is re-exported from the SDK, so libraries need no build step and no copy of Lit of their own.

### Permissions worth knowing

| Action | Use |
|---|---|
| `ha.subscribeTemplate` | live templates (`watchTemplate`) |
| `control.run`, `control.call` | run an action and hear whether it really happened (`done`, `no_response`, `failed`) |
| `ha.callService` | run a Home Assistant action without watching it |
| `history.trend`, `history.states`, `history.daily` | the past, gathered into few questions and kept for a while |
| `later.add`, `later.cancel` | do something at a set time; Home Assistant itself runs it |
| `home.state` with the event `home.changed` | quieted alarms, the log and timed actions, live |
| `cards.create` | make any card (a pack's, Home Assistant's) to hold inside yours |
| `notify.toast`, `notify.confirm` | tell or ask the person (confirm supports press-and-hold) |
| `nav.go`, `nav.openDashboard` | open a Center page or a dashboard view |
| `places.find`, `places.show`, `places.back` | where a device stands in the 3D home, open it there, and go back |
| `maintenance.scan`, `maintenance.plan`, `maintenance.syncParked` | the maintenance utility |

Everything else is listed in [ACTIONS.md](ACTIONS.md). A request outside the manifest is refused, and the Center
shows each library's permissions.

### Files of the home

A library's files are served without a login. What shows the home itself (a floor plan, pictures of rooms) goes in
`/config/control_room/private/<folder>/`, which needs one: `const answer = await this.hass.fetchWithAuth("/api/control_room/private/<folder>/<file>")`.
Only `.json`, `.webp`, `.png` and `.jpg` files are handed out.

## An editor in the Center

A card with `"center": {"label": "3D home"}` gets a page of its own in the Center, under that label. The page finds the
dashboards that hold the card, creates the card's own element with its configuration, and sets
`centerEditor = {title, save(config)}` on it. The card then shows itself ready to edit and calls `save` with a whole new
configuration. The Center checks that the dashboard hasn't changed, makes a backup and saves; `save` rejects with a
readable message when it couldn't. The built-in `home-3d` library works this way.

## Holding a pack's card

```js
static properties = { ...ControlRoomCard.properties, _inner: { state: true } };

setConfig(config) {
  super.setConfig(config);            // Home Assistant expects setConfig to return (or throw) at once
  this.cr.request("cards.create", { config: config.card }).then((card) => {
    card.hass = this.hass;
    this._inner = card;
  });
}
hassChanged(hass) { if (this._inner) this._inner.hass = hass; }
render() { return html`${this._inner ?? nothing}`; }
```

## The core library

### `custom:cr-maintenance-card`

```yaml
type: custom:cr-maintenance-card
title: Dashboard self-check        # optional
entity: sensor.control_room_maintenance   # optional
```

Everyone sees the counts. Administrators also get **Check now** and **Open to-do**, which opens the Board. It follows ISA-101: grey when all is well, blue when there's upkeep, amber when something is
missing or a template fails.

### `custom:cr-level-frame`

Wraps any card and marks it by level. Normal (grey) shows nothing; advisory is blue, warning amber and alarm red: a
bar on the left, plus a wash with `tint: true`.

```yaml
type: custom:cr-level-frame
level_template: >-
  {% set co2 = states('sensor.living_room_co2') | int(0) %}
  {{ 3 if co2 > 2500 else 2 if co2 > 1500 else 1 if co2 > 1000 else 0 }}
# or: level_entity: sensor.some_level   (0..3 or normal/advisory/warning/alarm)
#     levels: { "on": advisory, "problem": alarm }   to map other states
tint: false
card:
  type: custom:mushroom-template-card
  primary: CO2
  secondary: "{{ states('sensor.living_room_co2') }} ppm"
  icon: mdi:molecule-co2
```

The frame takes the inner card's grid size, so it drops into a sections layout like the card it holds.

## The dashboard library

The cards made for the Control Room dashboard itself (`frontend/libraries/dashboard`): alarms, controls, readings,
graphs, upkeep and the rest, 27 in all. [DASHBOARD-CARDS.md](DASHBOARD-CARDS.md) shows each one with an example.

It's an ordinary library, so it's also the best one to learn from:

| Folder | Holds |
|---|---|
| `cards/` | one file a card, with its explanation and example at the top (the docs are written from it) |
| `kit/` | what they share: the look, tap and hold, limits, words for times and numbers, finding entities, form fields |
| `models/` | what they work out (forecasts, usual behaviour, a battery's pace), without any page, so it's tested alone |

`kit/card.js` is the base class. It draws again only when an entity the card really read has changed, loads the past
while the card is in sight, and gives every command its "Turning off…" and "Didn't respond".

## Card packs in the Center

**Cards** draws every card available (Home Assistant's own, Control Room's, your libraries' and your packs'), and
**Add to the dashboard** puts one on the Board and opens its editor. Home Assistant loads card packs only when a
dashboard opens; the Center loads them itself when it needs them.

**Settings → Advanced → Card libraries and packs** lists each pack with its version and pending update (from the
Marketplace), switches your libraries on and off, and has **Look for new libraries**.
