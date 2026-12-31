# Architecture

Control Room manages an existing Home Assistant dashboard in place. It never regenerates the dashboard. Its parts:

- **Backend** (Python, `custom_components/control_room/`): storage, websocket commands, the maintenance engine and
  its sensor, card library discovery, dashboard backups, and serving the frontend.
- **Frontend** (ES modules, `custom_components/control_room/frontend/`): one **coordinator**, **services** that each
  own one kind of action, the **Center** (a sidebar panel of pages), the **card SDK**, and **card libraries**.

```mermaid
flowchart LR
  subgraph Browser tab
    L[loader.js<br/>every page] --> R[runtime<br/>composition root]
    R --> C{{coordinator}}
    C --- HA[ha service<br/>the only one with<br/>the connection]
    C --- D[dashboard]
    C --- M[maintenance]
    C --- B[backups]
    C --- S[settings]
    C --- LI[libraries]
    C --- P[packs]
    C --- CA[cards]
    C --- N[notify]
    C --- NV[nav]
    C --- PL[places]
    C --- CT[control, later,<br/>functions, updates]
    C --- HI[history]
    C --- HO[home, alarms,<br/>journal, mine]
    C --- UI[Center shell + pages]
    C --- LIB[card libraries<br/>core, yours]
  end
  HA <-->|websocket| CORE[(Home Assistant)]
  CORE --- E[maintenance engine<br/>sensor.control_room_maintenance]
  CORE --- MEM[home memory<br/>quieted alarms, log, timed actions]
```

## The coordinator

`frontend/core/coordinator.js` is the only way modules reach each other. It holds every module instance privately.
A module gets one object from it, its **ctx**:

| ctx | What it does | Allowed by |
|---|---|---|
| `ctx.request(action, payload)` | asks the module that provides `action`; resolves with its answer | `requires` |
| `ctx.emit(event, payload, {sticky})` | tells every listener; sticky keeps the last value for late listeners | `emits` |
| `ctx.on(event, fn)` | listens (exact names or `prefix.*`) | `listens` |
| `ctx.log`, `ctx.signal`, `ctx.info` | logging into the trace, abort on unregister, versions and addresses | always |
| `ctx.host` | Home Assistant's connection | the `host` capability, granted only to `ha` |

A module is a **contract plus an implementation**:

```js
export default defineModule({
  id: "dashboard",
  provides: ["dashboard.load", "dashboard.save", ...],      // exactly the keys of `actions` below, checked
  requires: ["ha.callWS", "settings.get", "backups.create"],
  emits: ["dashboard.saved"],
  create(ctx) {
    return { actions: { "dashboard.load": async (payload, call) => ..., ... }, start() {}, stop() {} };
  },
});
```

What the coordinator enforces at run time:

- **Contracts:** registration fails if the implemented actions differ from `provides` (both ways). Two modules can't
  provide the same action or share an id.
- **Access:** a request outside the caller's `requires`, an event outside `emits`, or a listener outside `listens`
  is refused (`forbidden`). Library modules get exactly their `library.json` permissions and never `system.*`.
- **Lifecycle:** a provider is started before its first request. One that fails to start makes its actions
  `unavailable` instead of hanging. Unregistering aborts the module's signal and drops its actions and listeners.
- **Limits:** every request has a timeout (30 s by default). Nested requests carry their depth, so a request loop
  stops with `depth`.
- **Errors:** everything rejects with a `CRError` (`code`, `message`). Home Assistant's own `{code, message}`
  rejections are converted, keeping its code.
- **Visibility:** every request and event is traced: who asked whom, how long it took and whether it worked.
  `system.health` lists modules that failed, requires nobody provides, and listeners nothing emits. The Center's
  Advanced page (Settings → Advanced) shows all of this live.

### Composition roots: the only files that import modules

Only three places import module files, and only to hand them to the coordinator:

| Root | Registers |
|---|---|
| `core/runtime.js` | the services (granting `host` to `ha` only) |
| `panel/control-room-panel.js` | the Center's pages, as each is first opened |
| the loader (`/api/control_room/loader.js`) | the enabled card libraries, with the permissions from their manifests |

### Checked in the tests too

`dev/check-boundaries.mjs` (run by `dev/tests/js/boundaries.test.mjs`) fails the build if:

- a service imports anything but core helpers (contracts, util, transforms, describe, edits, queue, tokens, dialog), such as another
  service, the coordinator or the runtime;
- a page, or a part of the Board, imports a service, the coordinator or the runtime;
- a card library imports anything outside its own folder except the SDK;
- anything but `services/ha.js` touches Home Assistant's connection (`callWS`, `callService`, `connection`, ...),
  anything but `services/dashboard.js` saves a dashboard, anything but `services/notify.js` raises a toast, or
  anything but `services/nav.js` moves the browser;
- an element class defines a method that replaces a DOM method. A page method once named `remove()` replaced
  `Element.remove()`, so Lit couldn't take the page out of the document.

`docs/ACTIONS.md` is generated from the contracts (`node dev/gen-catalog.mjs`), and a test fails if it's stale.

## One runtime per tab, on every page

`/api/control_room/loader.js` is added to every frontend page (`frontend.add_extra_js_url`). It's generated on each
request and never cached. It starts the runtime and imports the enabled card libraries, so a library's cards work on
any dashboard and talk to the same coordinator as the Center. Starting is cheap: services do no work until asked.

It's under `/api/` on purpose: Home Assistant's service worker hands out every other same-origin file from its cache
first and refreshes it in the background (stale-while-revalidate), so at any other address the first page after an
update would run the previous loader. `/api/` it always fetches from the network. The old address,
`/control_room/loader.js`, still works.

Whoever has Home Assistant's `hass` object passes it on (`runtime.setHass`): the Center and every Control Room card
do this. The `ha` service is the only one that keeps it.

## Serving and caching

- Every file under `frontend/` is served from `/control_room_static/v/<digest>/`. That's a copy in Home Assistant's
  cache folder under the files' combined hash, which browsers may cache for a month. Relative imports stay under the same digest,
  so an update never mixes old and new modules, even before a restart. The copies of the last two earlier versions
  stay served too: a page that gets the previous SDK from the service worker's cache once after an update still gets
  a whole earlier version.
- The loader names every file the runtime and the built-in card libraries import (`modulepreload`), so a browser asks
  for them together instead of finding them one import after another, and each has a gzipped copy beside it. That more
  than halves the first load after an update.
- Your libraries in `/config/control_room/libraries/<folder>/` are served from
  `/control_room/lib/<id>/<digest>/...`, only from the index made when they were scanned. Nothing else on disk is
  reachable, and only listed file types are served.
- Your own files for the cards, in `/config/control_room/private/`, are served from `/api/control_room/private/<path>`. Unlike
  the addresses above this one needs a login (any user's), and it hands out only pictures and JSON from inside that folder.
- `/control_room/sdk.js` re-exports the current SDK, so libraries import one stable address.

## Writes

Only the `dashboard` service writes a dashboard, and every write:

1. reads the dashboard again and refuses if it changed since the caller read it (`conflict`), for example after an
   edit in Home Assistant's own editor;
2. backs up what's there (`/config/control_room/backups/`, the newest `backup_keep` kept);
3. saves through Home Assistant's own `lovelace/config/save`, as Home Assistant's editor does.

Fixes are pure transforms (`core/transforms.js`, covered by the tests) applied to a fresh read, then saved.

A change made by a person returns the backup it took, so the Board can offer **Undo**: that restores the backup, and
is refused if the dashboard was changed again in the meantime.

## The Board

`panel/pages/board.js` holds the state (which view, which card, what the side panel shows, the edit in progress) and
is the only part that asks the coordinator for changes. The parts in `panel/board/` draw, and tell the page what was
pressed with DOM events:

| Part | Shows |
|---|---|
| `canvas.js` | the view: sections, cards, badges, **Fix** badges, **+** slots, drag and drop, and the list form |
| `live-card.js` | one real card, made by Home Assistant's own `hui-card` as each scrolls into sight, and inert |
| `todo.js` | the to-do list, what's put away, what isn't reporting, and recent changes |
| `inspector.js`, `editor.js` | the chosen card, and its own visual editor (or its code) |
| `composer.js`, `move.js`, `section.js` | adding a device's cards, choosing a place, editing a section |
| `replace.js`, `find.js` | swapping an entity, and find and replace across the dashboard |

The thinking is in pure, tested helpers: `core/queue.js` turns the maintenance report into to-do items,
`core/edits.js` turns a move, insert or removal into edit operations, `core/recipes.js` builds a new device's cards,
and `core/describe.js` puts everything in words ("Homestead › Brooder", never `views.3.sections.1`).

## The dashboard cards

The cards in `frontend/libraries/dashboard` are a library like any other: they reach everything through the coordinator,
with the permissions in their `library.json`. What they need is done by services of its own:

| Service | Does |
|---|---|
| `control` | sends a command, then watches the entity until it has really happened: `done`, `no_response`, `unfinished` or `failed`. `core/commands.js` knows what each kind of entity needs and how it shows that it worked. |
| `history` | the past for every card on the page. What they ask within 40 ms goes out as one question, answers are kept for one to thirty minutes, and numbers come from the statistics, not the full history. |
| `later` | timed actions. The integration keeps and runs them (`home/later.py`), with the rights of the person who asked. |
| `home` | one live subscription to what the cards share (`home/memory.py`), which `alarms` (quieting), `journal` (the log) and `later` write |
| `mine` | what one person's dashboard remembers, kept with their login: their last visit, what they folded |
| `functions`, `updates` | the Functions Board's functions; updates, and what waits for a restart |

A card draws again only when an entity it read has changed. On a page of nine cards in a house of 4,000 entities, a
change that concerns none of them costs less than a tenth of a millisecond on top of Home Assistant's own work.

## Backend modules

| File | Role |
|---|---|
| `__init__.py` | setup and unload: panel, loader, sensor platform, engine, settings side effects |
| `store.py` | settings (validated as a whole) and the maintenance memory (`.storage/control_room.*`) |
| `lovelace_source.py` | the one place that reads dashboards (`LOVELACE_DATA`, exported by the dashboard integration); read only |
| `maintenance/references.py` | what a dashboard refers to (pure) |
| `maintenance/analysis.py` | the report rules (pure; the parked-tile rule matches `core/transforms.js` on a shared fixture) |
| `maintenance/engine.py` | scans on changes, renders templates, keeps the sensor current |
| `libraries.py` | finds and validates card libraries; their file index |
| `frontend_server.py` | versioned static files, the loader, the SDK address, library files |
| `backups.py` | dashboard backups on disk |
| `websocket_api.py` | `control_room/*` commands (administrators only, apart from `info`) |
| `home/memory.py` | what the cards share: quieted alarms, the operator log and timed actions (`.storage/control_room.home`) |
| `home/later.py` | runs the timed actions, also after a restart |
| `websocket_home.py` | `control_room/home`, `quiet`, `journal` and `later` commands, for everyone who can log in |
| `services.py` | the actions `control_room.scan` and `control_room.backup_dashboard` |
| `sensor.py` | `sensor.control_room_maintenance` |

## Home Assistant interfaces used

| Interface | Stability |
|---|---|
| `panel_custom.async_register_panel`, `frontend.add_extra_js_url`, websocket commands, static paths, entity platform, Store, registries and their events | public |
| `lovelace/config`, `lovelace/config/save`, `lovelace/resources` (from the frontend) | public (Home Assistant's own editor uses them) |
| `LOVELACE_DATA` (backend reads only) | exported by the dashboard integration; isolated in `lovelace_source.py` |
| `marketplace/repositories/list` | optional, for pack versions and updates (2026.11+, administrators) |
| `window.loadCardHelpers`, and the panel resolver's dashboard route to load it | frontend; used by many custom cards. The Center only needs it for previews and falls back to asking you to open a dashboard once |

## Adding a service

1. Create `frontend/services/<id>.js` with `defineModule({ id: "<id>", provides: ["<id>.verb", ...], ... })`. Its
   actions live in its own namespace (a test checks this).
2. Add it to `SERVICES` in `core/runtime.js`.
3. Add its id to `SERVICES` in `dev/gen-catalog.mjs`, then run `node dev/gen-catalog.mjs`.
4. Modules that use it add its actions to their `requires`.

## Next steps

- **Repairs:** missing references and new devices as Home Assistant repair issues, with fix flows.
- **Alarm engine:** the dashboard's own checks (`cr_alarms()` today) as a Python coordinator that writes
  `sensor.control_room_alarms`, bounded and tested.
- **Card editors:** visual editors for the two core cards (they use the YAML editor today).
- **Strategy renderer:** an optional module that generates views from "system packs" (the 2026-12-05 plan). It fits
  as one more service behind the same coordinator.
