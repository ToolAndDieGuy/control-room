# Home in 3D

A Control Room card library with one card, `custom:home-3d-card`: the home as a cutaway 3D model with its lights and
other devices in place. Version 0.11.0. It opens on an invented stand-in house until the card is given a `plan`.

## Install

Control Room 0.4.0 and later has it built in: only step 3 is needed. For an older one:

1. Copy this folder to `/config/control_room/libraries/home-3d/`.
2. In **Control Room Center → Settings → Advanced**, press **Look for new libraries**, then refresh the browser.
3. Add the card, either way round:
   - **A tab in the control room dashboard:** a new view of type *Panel (single card)* holding `type: custom:home-3d-card`.
   - **Its own dashboard:** Settings → Dashboards → Add dashboard, with the same view.

With nothing else configured it shows the stand-in house, and puts your devices in any room whose name matches one of
your Home Assistant areas.

## Keep the real floor plan out of this folder

Control Room serves library files without a login. Put the plan and the device list in the card's configuration, which
Home Assistant only gives to people who are signed in.

## Configuration

```yaml
type: custom:home-3d-card
plan:            # see sample/plan.js for a whole one
  unit: ft       # ft, in, m or cm; text such as 12'6" always works
  cut: 4         # how high the walls are drawn
  levels:        # the top floor first
    - id: ground
      name: Ground floor
      height: 9
      rooms:
        - {id: kitchen, name: Kitchen, area: kitchen, floor: tile, at: [[0, 0], [16, 0], [16, 14], [0, 14]]}
        - {id: patio, name: Patio, outdoor: true, floor: stone, at: [[4, -10], [27, -10], [27, 0], [4, 0]]}
      walls:
        - {from: [0, 0], to: [40, 0], t: 0.5, openings: [{at: 3, w: 5, type: window, sill: 3.4}, {at: 11, w: 3, id: patio_door}]}
devices:
  - {entity: light.example, room: kitchen, at: [8.7, 7.4, 5.5]}     # feet from the plan's corner, then height
  - {entity: binary_sensor.example_door, opening: patio_door}       # swings that door in the model
  - {entity: switch.example_relay, room: patio, kind: light}        # a switch that feeds a light
auto_place: true   # the rest go in the room of their area
hide: []           # entities never to show
alarms: sensor.control_room_alarms      # your alarm list, the Alarms card's sensor; false for none
alarm_rooms: {Freezers: basement, Updates: false}   # by system or entity, where the device doesn't say it; false is nowhere
upkeep:            # jobs that come round, counted as on Control Room's Upkeep card
  - {entity: counter.filter_days, done: script.filter_done, name: Furnace filter, room: basement}
  - {entity: sensor.next_service, soon_days: 30}     # also `full: 100` or `empty: 30` for a level
bins: {day: thursday, room: patio, at: [8, -4]}      # also `every: 2` with `from: 2026-12-31`, a list of days, `name`,
                   # `holidays: true` (a day late in a week with a US holiday, or a list of dates)
weather: weather.home    # false for none; the first weather entity by itself
power_total: sensor.home_power
low_battery: 20
realistic: home-3d # your own pictures of the rooms, in /config/control_room/private/home-3d (see The realistic look)
drawer: [summary, attention, todo, talk, rooms]      # this is the usual; see The drawer
music: {players: [media_player.example], bar: true}  # left out: every Music Assistant speaker; false for none
talk: {everywhere: media_player.example_group}       # left out: every speaker that can; false for none. See Speaking live
effects: true      # false: nothing moves by itself
wall: false        # true: start as a wall screen
wake: false        # act: the first touch of a resting wall screen already works what it lands on; else it only wakes the screen
height: 640px      # only in a sections view; a panel view fills the screen
```

- x runs right and y runs down the drawing. An opening's `at` is its distance along the wall from `from`.
- `area` is a Home Assistant area id; without it, a room matches an area of the same name.
- Rooms outside are `outdoor: true`. Mark one that stands well apart from the house, such as a shed, `away: true`: the picture stays
  close on the house, and a sign at its edge leads there. It is drawn when its level is picked, not when all levels are shown.
- Opening types: door, slider, window, garage.
- `fixtures` on a level are lights that Home Assistant can't switch, such as ones on a pull chain: `- at: [8, 5]`, with a `name` if you
  like. They are drawn, have no dot and aren't counted. Give one an `entity`, or the level a
  `fixtures_entity` for all of them, when they are wired to a switch that Home Assistant knows: they then light up with it.
- Floors: wood, tile, carpet, concrete, stone, deck, ground. Optional per level: `furniture` (boxes; `shape: roof` for a gable roof, `shape: round` for a tank, `z` to raise one) and `stairs` (`down: true` for a flight that leads down, `rise` for how high the drawn part climbs).
- Kinds: light, lock, door, window, garage, climate, temperature, motion, leak, smoke, camera, media, fan, cover, power,
  switch, sensor. Without `kind` it comes from the entity. A `switch` whose name says light, lamp, sconce or christmas
  is taken for a light: a guess to correct with `kind: switch` or `hide`.
- `north` on the plan is the compass bearing its top points to (0 is north). With it the sun falls through the right windows and
  the rain blows the right way.
- Lamps, fans, locks, doors and the rest are models in the picture (`view/models.js`), shaped after the light's symbol, on the nearest
  wall, the floor or under the ceiling. Each that can be worked has a dot. `dot: false` on a device takes its dot away, `dot: true`
  gives one to a thing that is only read. Symbols come only while editing.
- `card` on a device makes its card your own: `card: {show: [switch, brightness], also: [sensor.example]}`. `show` is what it has, in
  your order, and `also` adds other entities to it. The editor lists what each device's card can show.
- `also: [[x, y, z], ...]` on a light puts more lamps on the same switch, such as one on each side of a driveway. Each works them all.
- A door with an `id` follows its sensor, lock or opener: it swings, slides or rolls up. One without an `id` (up to 3.3 ft wide) stands open; a
  tap swings it in the picture only. `color` on an opening is the colour of its door, and `doors: {color}` on the
  plan that of all hinged ones.
  `type: gap` is a way through without a door or casing, `glass: true` a door with a pane, and `trim` on the plan the colour of the
  casings and window frames inside the house.
- What a room looks like: `color` and `floor` for its floor, `walls: {color, surface}` for its walls (`inside` on one wall for that
  wall alone), `shape: soft` for padded furniture, `surface: rug` and `surface: studs`; stairs take a `color` and `open: true`.
- `ground: false` on an upper floor leaves out the flat ground, so it can stand among the roofs of the floor below: `roof` (with
  `ends: {color, surface}` for its gables) and `slope` furniture, which may start below the floor (a negative `z`).
- A ceiling fan with a light in it is one entry: `{entity: light.x, fan: fan.x, room: ..., at: ...}`. It has one dot, and
  its card works both.
- A light's symbol follows its name (chandelier, vanity, string lights, lamp, porch, island and so on); `icon` picks another:
  light, ceilingLight, fanLight, pendant, chandelier, recessed, track, tube, sconce, vanity, lamp, floorLamp, deskLamp, strip, string, tree,
  outdoor, postLamp or flood. A fixture takes `icon` too.
- A ceiling fan on an ordinary switch is a fixture with `fan: true`: it is drawn and stays still.
- Kind `machine` is anything that runs: `runs_above: 20` for a power reading, `running: [Running]` for a word, else "on". It can also
  have `watts`, `temperature` with `high_warning` and `high_alarm`, `plug`, `alarm` (entities), and `blades: [x, y, height, radius]` for a
  fan that turns while it runs.
- `loads: true` on a washer or dryer read from its power shows a basket when a load is done, at `basket: [x, y]`. It reads the last 20
  hours of history to tell.
- A room's temperature is its thermostat's, else that of the first thermometer placed in it. `temperature: sensor.x` on the room in
  the plan picks another one placed there. A thermometer that belongs to a machine never stands for the room.
- `bulk: false` keeps a device out of everything that switches several at once ("all off", a room's number). So is a switch that was
  placed by itself and only sounds like a light by its name: list it under `devices` to include it.
- Kind `power` is a circuit. Give any device `watts` to show it in the Power view; `part_of: <circuit>` keeps it from counting twice.
- Light groups are left out when they list their members, since the members are shown.

## Changing the picture

Administrators can edit it with the pencil on the picture, with **Move or change** in a device's menu, or on the **3D home** page of the
Control Room Center (0.4.0 or later). Tap a symbol to change it, drag it to move it (or nudge it with the arrow keys). You can add a
device, a light without a switch or a reminder, tie a symbol to another entity, choose its symbol, name, height, whether it has a dot and
what its card shows, and take it out again. The drawer is changed there too. There is undo and redo. **Save** writes the card back to its dashboard after making a backup, and refuses when the
dashboard was changed somewhere else in the meantime.

The same in the configuration, for each entry of `devices`: `icon` (a symbol's name), `tap: toggle | ask` (`ask`: its switch has to be held), `kind`, `name`,
`room`, `at`, `opening`, `reach` (how far a light shines, in feet).

## Using it

**Views** (the button with the eye): isometric from each corner, angled from the front or the rear, top down, and Free drag. The front is
the bottom of your drawing. In all but Free drag the angle is locked: dragging moves the picture, and a pinch or the wheel zooms, nothing
else. Each screen remembers its own view.

A drag or a pinch may begin on a dot. Free drag works like a map on a phone: two fingers pinch to zoom, twist to turn, and both
slide up or down to tilt. With a mouse, dragging with the right button (or with Shift or Ctrl) turns and tilts. A pinch on the picture
never zooms the page; on the list beside it, it can.

**Dots** mark what can be worked. Press one, or the thing itself, and its own card opens, with what it can do: on and off, brightness,
warmth and color, a fan's speeds and direction, playing, volume and source, a thermostat's modes, a cover's position, a timer to turn it
off, since when and by whom, and Details. What lets someone in, moves something heavy or stops equipment has to be held: unlocking, the
garage door, a machine's plug. Temperatures and power show as numbers in their views, and only trouble gets a marker.

**Music** from Music Assistant has a tab of its own in the drawer: every speaker with its volume, which speakers play together, and your
favorites and a search. While something plays, a bar along the bottom has the player and its volume.

A room with an alarm is outlined and marked with it; the marker opens the same choices as the alarm list, and an alarm quieted in
one is quiet in both. A small grey marker means something to do there: a job that is due, laundry, bins, a silent device, a low battery.

The **wall screen** button fills the screen with the picture and a clock. A minute after the last touch it goes back to the whole
house, and it dims from 10 at night to 6 in the morning. Adding `?wall` to the address starts it that way.

Nothing is drawn while nothing changes. Fans and weather stop when the card is out of sight or the device asks for reduced motion.

## Ground that isn't flat, and the yard

With `grade` on the plan the ground slopes, the foundation shows where the ground falls away, and a cellar stands in cut earth:

```yaml
plan:
  grade:
    points: [[0, 30, -1], [80, 30, -0.5], [80, 0, -1], [0, 0, -9]]   # x, y and the height there, from that floor's level
    foundation: {color: "#a5a49e", surface: poured}
    yard:                                                            # optional: adds a Yard button
      at: [[-40, -80], [200, 230]]
      paths: [{at: [[58, 38], [78, 38], [78, 80], [58, 80]], surface: concrete}]
```

- The ground is a smooth surface through the points, so give it one wherever you know the height, and a few at the edges of the yard.
- `depth` on a lower level is how far its floor lies below the one above. Its outside doors and windows then show under that floor too;
  `h` on an opening is its height.
- `foot: [[0, -1], [6.5, -3]]` on a wall sets how high the foundation reaches from there on; else a strip of it shows above the ground.
- `shape: tree` and `shape: pine` are trees. `ground: true` on a piece of furniture counts its height from the ground below it. Outdoor
  rooms lie on the ground, except a `deck`. Devices keep their height from the floor.

## The drawer

The drawer holds readings and what concerns the whole home; a single thing is worked from its card. `drawer` is a list, in your order:

- `summary` (lights on, everything off), `attention` (trouble), `todo` (jobs, laundry, bins), `talk`, `rooms`.
- `{entity: sensor.example, name: Well, graph: true}`: a reading, a switch, or a button for a scene or script. `confirm: true`: it has to
  be held.
- `{card: {type: tile, entity: ...}}`: any dashboard card.

## Speaking live

**Speak to the home** sends your voice to the speakers of one room, several or the whole home while you speak. Nothing is recorded or kept.
Music that was playing goes on afterwards, and the volume goes back.

- A browser only gives a page the microphone over **https**, so open Home Assistant at an https address.
- Speakers fetch the sound from Home Assistant's own address (Settings, System, Network), so they must be able to reach it.
- It isn't a phone call: a speaker collects a little sound before it plays. About a second in a browser on the same machine; speakers
  differ, so try yours.
- One talk lasts at most 5 minutes and stops when the page closes. While it lasts the sound is at an address with a long random name that
  needs no login, since speakers can't log in; it is gone when the talk ends.

Options of `talk`: `speakers` (a list; else every speaker that can), `everywhere` (a speaker group for the whole home, so that all play in
step) with `covers` (the speakers in it), and `volume` in percent for the talk.

## The realistic look

With `realistic: <folder>` the picture gets a button (on a phone it is under "Choose a view") that shows the rooms as realistic
pictures in 3D. Each room's light was worked out beforehand, one picture for each lamp and one for daylight, and the card adds them
up: lamps still switch, dim and change colour. Every screen remembers whether it is on.

The files show what your home looks like inside, so they don't belong in this library. Put them in
`/config/control_room/private/<folder>/`, which Control Room only hands out to someone who is logged in. They are made outside
Home Assistant (3D models with baked light); the card only shows them. The folder holds:

- `index.json`: `rooms` (each set of pictures and the plan's rooms it shows), `lamps` (name, room and place of each lamp in them)
  and `open` (rooms whose floor has a hole for stairs). A light of yours works the nearest lamp in its room, up to 6 feet away.
- a folder for each set: `room.json` (shape, materials), `light_*.webp` and `env_*.webp` (the light and what is mirrored, for
  daylight and each lamp), and smaller `h_` and `q_` copies for phones and whole floors.
- the surfaces, `<name>.webp` and `h_<name>.webp`.

What to know: doors and fans stand still in this look, and a room's pictures don't change
when you move furniture or lamps in the editor. Rooms without pictures keep the ordinary look. If a device can't draw it, the card
says why and goes back to the ordinary look.

## Colours

Grey is normal, as in the rest of Control Room: blue is open, unlocked or running, amber a warning, red an alarm. Lights are the
exception and glow in their own colour.

## Other people's work in here

three.js 0.187.0 (MIT, `vendor/LICENSE-three.txt`); icon outlines from Material Design Icons (Apache 2.0).

## Looks

`surface` on a piece of `furniture` draws it as `planks`, `tile`, `carpet`, `concrete`, `grass`, `siding`, `battens`, `brick`, `ribs`,
`shingles`, `blocks`, `lattice`, `louvers` or `poured` (a poured concrete wall); `shape` is `box`, `round`, `roof`, `bush`, `tree`, `pine` or `slope` (a slanted roof that
rises from the floor towards `up: north | south | east | west`, for a room under the roof). A level can have `ground: {color, surface}` for what lies
around it and `siding: {color, surface}` for the outside of its walls, `inside: {color, surface}` for the inside, and a room its own `color`.
