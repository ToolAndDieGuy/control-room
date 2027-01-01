# Changelog

## 0.6.0 (2027-01-01)

The 3D home (card 0.11.0):

- **Ground that slopes.** `grade` on the plan takes heights around the house. The foundation, a walkout and cellar windows show where the
  ground falls away, decks stand on their posts, and the basement sits in cut earth.
- **A yard.** A Yard button shows the whole lot: trees, paths, beds and what stands out there, with the dots of outdoor things only.

## 0.5.0 (2027-01-01, released as part of 0.6.0)

The 3D home (card 0.10.0):

- **Dots instead of symbols.** A dot marks each thing that can be worked. Press it, or the thing itself, and its own card opens on the
  picture. What the card shows can be chosen for each thing, and other entities can be added to it. A tap no longer switches straight away,
  and the `symbols` option is gone.
- **A drawer for readings and the whole home.** Readings with a small graph, scenes, scripts, switches and any dashboard card can be added
  to it and put in order, in the editor or with `drawer`.
- **Music.** With Music Assistant: every speaker with its volume, groups, favorites and search in a tab, and a player along the bottom
  while something plays.
- **Speak to the home, live.** Your voice goes to the speakers of a room or the whole home while you speak; nothing is recorded. It needs
  an https address for the microphone. How far behind a speaker is depends on the speaker. See the card's README.
- **The realistic look comes all at once**, instead of room by room, and a room opens right away from the whole house.
- **This update needs a restart of Home Assistant.**

## 0.4.6 (2026-12-31)

- **A realistic look for the 3D home** (card 0.9.0). With your own pictures of the rooms, a button shows a room, a floor or the whole
  house in a realistic look, by day and by night. Lamps still switch, dim and change colour. Phones get smaller pictures, each screen
  remembers its choice, and editing always shows the ordinary look. Set `realistic: <folder>` on the card; see its README for what the
  folder holds.
- **A private folder.** Files in `/config/control_room/private/` are only handed out to someone who is logged in to Home Assistant
  (`/api/control_room/private/...`): pictures and JSON, nothing else, and nothing outside the folder. Card libraries can read them
  with `hass.fetchWithAuth`.
- **This update needs a restart of Home Assistant.**

## 0.4.5 (2026-12-31)

The 3D home (card 0.8.0):

- **The things themselves, instead of round symbols.** Lamps, ceiling fans, locks, thermostats and the rest are modelled and stand in
  the picture as part of the house; tap or hold the lamp, the door or the lock itself. They light up in their own colour, and are
  drawn a little larger from further away. Symbols still come while editing, and for a value, a warning or something that doesn't
  report. `symbols: true` on the card brings them back everywhere.
- **Doors that open and close.** Panelled doors swing, sliding doors slide, garage doors roll up under the ceiling, with handles and
  locks on them. A door without a sensor opens and closes in the picture only, with a tap. `color` on an opening colours its door.
- **More than one lamp on a switch.** `also` on a light, or "Add another on this switch" in the editor: each lamp works them all.
- **One control for a ceiling fan with a light.** A light can name the fan in the same fixture. A tap switches the light, holding it
  opens the light and the fan together, and in the list the fan has a button beside the light's switch. The symbol gets a ring while
  the fan turns. In the editor: "Fan in the same fixture" on the light.
- **Symbols that look like the light.** Chandelier, ceiling light, pendant, recessed, vanity, table, floor and desk lamp, strip,
  string lights, tree, outdoor wall light, post lamp, floodlight, tube and more. A light's name picks one; the editor changes it.
  Lights without a switch have a small symbol instead of a ring, and theirs can be changed too.
- **Rooms under a roof, and poured concrete.** Floor plans can hold slanted roofs (`shape: slope`), a poured concrete surface
  (`poured`) and a look for the inside of a floor's walls (`inside`).
  An upper floor can stand among the real roofs around it instead of on flat ground (`ground: false`), and `doors: {color}` colours
  all hinged doors.
- **Rooms that look like the rooms.** Wall colours per room, a colour for casings and window frames, doorways without doors, doors with
  glass, rugs, bare studs, open stairs and padded furniture. A warning tints its room more lightly, so the room stays visible.
- **Fixed: a tap could get lost** on a room's number or a warning when something in the house changed while the finger was down.
- No restart needed: update, reload Control Room (Settings, Devices & services, Control Room, Reload), refresh the page.

## 0.4.4 (2026-12-30)

- **From an alarm to the device in the 3D home.** Open an alarm (hold it), a silent device or a battery on the dashboard and press
  **Show in the 3D home**: the 3D home opens on the right room with the device marked and the alarm open. **Back** returns to where you
  were. Nothing is switched, and the address holds nothing about your home. Something without a place in the 3D home has no button.
- No restart needed: update, reload Control Room (Settings, Devices & services, Control Room, Reload), refresh the page.

## 0.4.3 (2026-12-30)

Fixes from an outside review of 0.4.2.

- **A warning in the 3D home never switches anything.** A room that shows "!" leads to what is wrong, also in the Lights view. While
  you edit the picture nothing in the house can be switched. The first touch of a resting wall screen only wakes it, or opens the
  alarm you touched (`wake: act` for the old way). "Everything off" in a room's menu has to be held, as in the list.
- **"Off" means what you see.** With a floor chosen, the count and the button are about that floor. A switch that was placed by
  itself and only sounds like a light by its name is left out of everything that switches several at once; `bulk: false` leaves out
  any other device. When some don't respond, it says which.
- **No reassuring words about what isn't known.** A lock without a place in the picture counts, and "Closed and locked", "Nothing
  needs attention" and "0 W" no longer stand where nothing is there or nothing reports. The Entry points card no longer says
  "Locked up" while a door is silent.
- **Quieting one alarm never hides another** that differs only by a number, such as two garage doors. What is quiet now stays quiet.
- **A room has one temperature** everywhere in the 3D home, and a freezer's thermometer is no longer taken for the room's. A silent
  circuit meter no longer hides the devices under it.
- **Maintenance knows the 3D home:** it finds every entity on the card, renames them everywhere, and takes one out without losing
  the lamp or the device it belonged to.
- Restart Home Assistant after updating.

## 0.4.2 (2026-12-29)

- **The 3D home has fixed views:** isometric from each corner, angled from the front or the rear, and top down (the button with the
  eye). The angle is locked there, so dragging only moves the picture and a pinch or the wheel only zooms. **Free drag** turns and
  tilts as before. Each screen remembers its view.
- A pinch that begins on a symbol or a button over the 3D home no longer zooms the whole Home Assistant page.
- No restart needed: update, reload Control Room (Settings, Devices & services, Control Room, Reload), refresh the page.

## 0.4.1 (2026-12-29)

- **The 3D home moves like a map.** One finger, or the left mouse button, moves it, and the spot you took hold of stays under the
  finger. Two fingers zoom, turn and tilt at once, around the place you pinch. The wheel zooms to the pointer, and dragging with the
  right button turns and tilts.
- A drag or a pinch can begin on a symbol, and then doesn't switch it.
- New buttons at the edge zoom and turn. The house can't be pushed out of the picture any more, and "View from above" keeps the place
  you were looking at.
- No restart needed: update, reload Control Room (Settings, Devices & services, Control Room, Reload), refresh the page.

## 0.4.0 (2026-12-29)

- **New card: Home in 3D** (`custom:home-3d-card`), the home as a 3D model drawn from its floor plan. A tap switches a
  light, a fan or a whole room; holding anything opens a menu of what it can do. Doors, locks, temperatures, power,
  equipment, alarms, upkeep, weather and sun are in the same picture. Until you give it your own plan it shows an
  invented house. Its README has the format of the plan.
- **An editor for it in the Center**, on its own **3D home** page: add, move, rename and take out symbols, and tie each
  to an entity. It saves straight to the dashboard, after a backup, and refuses when someone else changed it meanwhile.
- **Card libraries can bring an editor to the Center:** a card with `center: {"label": "..."}` in its `library.json` gets a
  page there. See [the card library guide](docs/CARD-LIBRARIES.md).
- A copy of the `home-3d` library in `/config/control_room/libraries/` is no longer needed. The built-in one is used.
- Restart Home Assistant after updating.

## 0.3.3 (2026-12-27)

- **Buttons say what a tap does:** "Start", "Run", "Turn on", and "Stop…" or "Open…" where a menu comes first
  (`verbs: false` leaves the words out).
- **Holding a button always opens its menu, and the menu begins with what the button does.** Something with a start of
  its own, like sleep sounds on a speaker, can also be started again there while it says it's playing.
- **Something that isn't reporting no longer leaves you with nothing.** Its menu says so, and for how long, and you can
  try to start it all the same.
- "Starting…" stays until the speaker really plays, and it says so when it didn't. A start script that's still busy with
  last time is ended first: Home Assistant would ignore a second start.
- An open menu is framed together with its button, and the buttons beside it stay where they are.
- "Since you last looked" says since when for what's still going on, and a value has as many decimals as the range next
  to it.
- No restart needed for the cards: update, reload Control Room, refresh the page.

## 0.3.2 (2026-12-27)

- A restart of Home Assistant no longer fills "came and went", "since you last looked" and the log with what was only
  starting up.
- On a phone, a long alarm beside a heading takes a second line instead of widening the page.
- A table with many columns leaves its bars out before it has to scroll sideways.
- A reading that is a whole sentence goes under its name.
- States without words of their own are written like a word: "auto" is "Auto", "not_ready" is "Not ready".
- Charts of very small numbers have as many decimals as they need.
- Fixed: reloading Control Room wrote an error about an "unknown job listener" in Home Assistant's log.
- No restart needed for the cards: update, reload Control Room, refresh the page.

## 0.3.1 (2026-12-27)

What came up while moving a real dashboard to the cards.

- **Settings forms show the card as it works:** short entries are rows with their names, what's usual is switched on, and
  a setting nobody touched is saved exactly as it was. Rules and facts have their own little forms.
- **"Since when" survives a restart** everywhere: how long something has been on, open, away or silent comes from its
  history, and it says "over 2 days" when that's all that's known.
- **Safer hands:** a tap never switches a thermostat or water heater off. A room's off button leaves plugs it found by
  itself alone, and says what's still on. `confirm_off` lets something start with a tap but end only with a hold.
- Situation: people with their own names, "while its value is above", and `show_state` to say a value instead of how long.
- Systems: a cell can be just a way to a page, with a `note`.
- Controls: `data` gives a script its variables. A script, scene or device that doesn't exist says so.
- Weather: `sun` shows sunrise, sunset and how long it's light. Trend: `figure` draws each day's lowest, average or highest.
- Log: a restart isn't news any more; a long silence and its end are. Alarms: neither does a restart count as "came and
  went", and quieting one line of a check no longer quiets its others.
- Batteries found by your own rules include phones, if the rule says so.
- Fixed: durations with two numbers in a range, long units cut off, an arrow on a value that stays 0, charts of nothing
  but zeros, "Standby" and "0.0" counting as on, "1 lights on".
- On the Board, a section without a heading goes by the title of its first card.
- **No restart needed.** After updating, reload Control Room (Settings, Devices & services, Control Room, Reload) and
  refresh the page.

## 0.3.0 (2026-12-27)

- **27 cards made for the Control Room dashboard**, in one calm style: grey is normal, colour always means something.
  [Each one with an example](docs/DASHBOARD-CARDS.md).
  - *See:* situation, since you last looked, alarms, systems, section heading, readings, trend, when it ran, table, flow,
    machines, weather, dependency chain.
  - *Do:* controls, on right now, room, doors and locks, climate, settings, functions.
  - *Look after:* upkeep, batteries, not reporting, updates, coming up, log, note.
- They find their own entities by rule, so a new light or battery is there by itself, and they need no templates.
- **Buttons that tell the truth:** a command is watched until it has really happened. If a device doesn't listen, its line
  says "Didn't respond" and a tap tries again.
- **Timed actions** ("off in 30 minutes", "pause until 7 AM") run in Home Assistant itself, also after a restart.
- **Alarms can be quieted** on every screen at once, until they clear or for a while, and what came and went in the last
  day is kept. Alerts Home Assistant sends still go out.
- An **operator log:** notes from anyone in the house, and jobs logged as done.
- Every card has a settings form, on the Board and in Home Assistant's own editor. The Board offers readings, buttons and
  trends where they fit.
- Putting a device away now takes all of its entities along in one go.
- The check for missing entities also reads the new cards.
- **Restart Home Assistant once** after installing this version.

## 0.2.1 (2026-12-24)

- **Cards that can freeze Home Assistant are found and reported.** A big template that names many entities renders again,
  in full, each time one of them changes, with no limit. With sensors that change every second, that can keep Home
  Assistant busy for good. Control Room now measures this after the dashboard changes, puts such a card in To do, and
  shows a stand-in on the Board instead of drawing it.
- Tiles whose device is switched off in Home Assistant say so, instead of "Entity not found".
- Cards on the Board fill the height they're given, as on the dashboard (activity lists no longer run over).
- Text on buttons is black or white, whichever reads on the theme's main colour.
- A section's pencil no longer covers a tile that sits beside its heading.

## 0.2.0 (2026-12-23)

The Center is rebuilt around the dashboard itself.

- **The Board** replaces Overview, Organizer and Maintenance. It draws the dashboard with its own live cards: click one
  to edit it (with the card's own visual editor), move, resize, duplicate or delete it, or drag it somewhere else.
  Nothing on the Board switches a device. It works on a phone too.
- **To do**, beside the Board: each item says what's wrong in words and has a button that fixes it. Cards that need
  fixing carry a **Fix** badge. A missing entity can be replaced everywhere at once, with likely replacements suggested.
- **Adding:** a new device's cards are built for you (status tile, Mushroom tile, history graph or list) and shown in
  place before anything is saved.
- **Undo** after every change, and **Recent changes** to go back further.
- **Put it away** hides something seasonal while it's offline: the label and the tiles' conditions together.
- **Find and replace** across every view, templates included, with each place shown first.
- Sections can be added, renamed, moved and deleted.
- **Cards** draws every card you can add. **Settings** is one page in plain words; card libraries, reviewed devices and
  diagnostics moved to **Advanced**. Old addresses still lead to the right place.
- New devices: services (add-ons, WLANs, functions) are told apart from hardware and grouped into one item.
- A device dropping offline no longer adds a row to the maintenance history.
- Backups keep the full reason they were made.

## 0.1.2 (2026-12-15)

- The loader every page runs moved to `/api/control_room/loader.js` (the old address still works). Home Assistant's
  service worker hands out other same-origin files from its cache first, so the first page after an update ran the
  previous loader (seen as the runtime reporting the old version); `/api/` it always fetches from the network.
- The copies of the last two earlier versions of the frontend files stay served, so a page that gets the previous SDK
  from the service worker once after an update still gets a whole earlier version instead of missing files.

## 0.1.1 (2026-12-15)

Fixes from the first run on a real dashboard (HA 2026.12.2).

- Ids built at render time are no longer reported missing: a quoted prefix joined with `~` or `+`
  (`'sensor.storage_' ~ pool ~ '_storage_usage_percentage'`) isn't a reference, and only ids Home Assistant would accept
  count (no leading, trailing or doubled underscores). The real ids are still found by rendering the template.
- Child devices (2026.12: the endpoints of multi-channel devices, such as a Z-Wave relay's Relay 1 and Relay 2) are
  checked as devices: named after their parent, in its area unless they have their own, with its model.
- Marketplace's per-repository devices and Control Room's own device are never reported as new devices.
- Parked entities are left out of the disabled list, as they already were from the unavailable list.
- "unknown" on a button, scene, event or other stateless entity only means it was never used, so it isn't listed as
  unavailable.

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
