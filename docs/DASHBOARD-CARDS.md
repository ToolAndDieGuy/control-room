<!-- Written by dev/gen-cards.mjs from the cards themselves (and dev/cards-intro.md). Don't edit it here. -->

# The dashboard cards

Cards made for the Control Room dashboard. They come with Control Room, so they update with it, and they work on any
dashboard. Add one from the Board (**+**), from Home Assistant's own card picker (search for "Control Room"), or as
YAML. Every one of them has a settings form.

| Card | What it's for |
|---|---|
| [Situation](#cr-situation) | The top of the page: the time, how the house is in one line, the weather, who's home and what's running. |
| [Since you last looked](#cr-recap) | What came and went since you were last here: alarms, doors, jobs done, notes. Hides itself when there's nothing. |
| [Alarms](#cr-alarms) | Every alarm, worst first, with the button that fixes it. Hold one to quiet it; what came and went is kept underneath. |
| [Systems](#cr-systems) | One cell for each part of the house: what it's doing, and whatever is wrong with it. |
| [Section heading](#cr-heading) | A section's title that knows how its section is. |
| [Controls](#cr-controls) | Buttons that say whether it worked. Hold one for a timer, brightness, or who switched it last. |
| [On right now](#cr-on-now) | Everything that's on, room by room: since when, by whom, and one tap to end it. |
| [Room](#cr-room) | A whole room on one card, found from its area: climate, lights, doors and the rest. |
| [Doors and locks](#cr-entry) | Doors, locks and the garage in one place, with a checked “lock up”. |
| [Climate](#cr-climate) | Thermostats with when they'll reach their target and how long they've run. |
| [Weather](#cr-weather) | The days ahead on one scale, and what to know in time, in your own words if you like. |
| [Readings](#cr-readings) | Numbers with their normal range, where they're heading and when they'd pass a limit. |
| [Trend](#cr-trend) | Graphs with limits drawn in, the period before behind them, and the numbers written out. Or bars for each day. |
| [When it ran](#cr-runtime) | Every start and stop over the day, with how often and how long in words. |
| [Table](#cr-table) | A table that needs no template: rows by rule, bars, shares, costs, changes and totals. Tap a heading to sort. |
| [Flow](#cr-flow) | Steps in a line, moving where something flows: the grid to the house, the burner to the tap. |
| [Machines](#cr-machine) | Freezers, pumps and the like: running or not, whether that's usual, and their alarm's button. |
| [Settings](#cr-settings) | Helpers and automations to adjust, checked when set, with a way back to the usual value. |
| [Coming up](#cr-next) | Schedules, timers, dates and calendars in one order, with everything put on a timer from a card. |
| [Upkeep](#cr-upkeep) | Jobs that come round: when each is due, who did it last, and one button that does all of “done”. |
| [Batteries](#cr-batteries) | The ones to change first, and about how long the others have left. |
| [Not reporting](#cr-health) | Devices that went quiet and for how long; reload them or put them away from here. |
| [Updates](#cr-updates) | What can be updated, installed with a backup first; what you skipped, and what waits for a restart. |
| [Dependency chain](#cr-chain) | What depends on what: where to start when several things fail at once. |
| [Functions](#cr-functions) | Your Functions Board: how each function stands, pausing one for a while, and its versions. |
| [Log](#cr-log) | What happened, in words, together with notes and jobs done. Something that keeps flipping is one line. |
| [Note](#cr-note) | Words that fold away, and stay folded for you. Live values need no template. |

Pictures, from a made-up house: [the top of the page](images/cards-top.png), [doing things](images/cards-do.png),
[numbers](images/cards-numbers.png), [machines and heat](images/cards-machines.png),
[looking after it](images/cards-care.png), [weather, log and the rest](images/cards-more.png).

## What they have in common

- **Grey is normal.** Blue means something is running or worth knowing, amber means look at it soon, red means now. A
  card that has nothing to say stays quiet, and some hide themselves.
- **A button says whether it worked.** "Turning off…" stays until Home Assistant reports the light off. If that never
  comes, the line says "Didn't respond" and a tap tries again.
- **Tap, hold, and hold to confirm.** A tap does the usual thing. Holding opens the rest: timers, brightness, who
  changed it and when. What shouldn't happen by accident (unlocking, installing, restarting, turning everything off)
  only works while you hold its button until it has filled.
- **Timers live in Home Assistant.** "Off in 30 minutes" and "pause until 7 AM" happen even when no page is open, and
  after a restart. They're listed on the *Coming up* card, where they can be called off.
- **Shared between screens.** An alarm someone quieted, a note, a job logged as done: every phone and tablet shows the
  same. Quieting only changes what the dashboard shows; alerts Home Assistant sends still go out.
- **How long is really how long.** Home Assistant starts counting again when it restarts. These cards look at its
  history instead.
- **No templates.** Nothing here makes Home Assistant render anything. The past comes from its own statistics, asked for
  once for the whole page and kept for a few minutes.

### Limits

Any number can have limits. Between `low` and `high` is normal; the rest is optional.

| | |
|---|---|
| `low_alarm`, `low_warning`, `low` | red, amber and blue at or below |
| `high`, `high_warning`, `high_alarm` | blue, amber and red at or above |

For words, use `states`: `[{ state: timeout, level: alarm, text: Timed out }]`, with a level of `normal`, `advisory`
(blue), `warning` (amber) or `alarm` (red).

### Finding entities by rule

Most cards take `entities` (a fixed list), `include` (rules), or both. Rules are read again when devices change, so a new
sensor that fits is on the card by itself. Within a rule everything must fit; a list means any of them. `exclude` takes
the same rules and leaves out what they find.

```yaml
include:
  - { domain: light, area: kitchen }          # by kind and room
  - { label: watched }                        # by label (on the entity or its device)
  - { integration: zwave_js, device_class: battery }
  - { match: "sensor.*_node_status" }         # by its id, with * for anything
exclude:
  - { entity: light.led_ring }
```

A rule about a kind or a room leaves out settings and diagnostics; one about a label, an integration, a device class or
an id finds them too.

## Card by card

### cr-situation

**Situation.** The top of the page: day and time, how the house is in one line, the weather, the sun, who's home, and what's running. Everything on it opens something.

```yaml
type: custom:cr-situation
alarms: sensor.control_room_alarms
page: overview  # where the state of the house leads
weather: weather.home
temperature: sensor.outside  # your own reading
people: [person.alex, { entity: person.sam, name: Dad }]  # everyone Home Assistant can place, when you don't say
running:  # said only while it's true
  - { entity: binary_sensor.engine, name: Generator running, icon: mdi:engine }
  - { entity: sensor.power_source, state: Generator, name: On generator power, level: warning }
  - { entity: sensor.washer_power, above: 50, name: Laundry }  # while it's over 50, with its value
  - { entity: sensor.crib, state: [level1, level2], show_state: true }  # what it says, instead of for how long
```

<details><summary>Every setting</summary>

| Setting | |
|---|---|
| `clock` | Day and time. Usually `true`. |
| `alarms` | Alarm list. Usually `sensor.control_room_alarms`. |
| `page` | Page the state of the house opens (e.g. overview). |
| `weather` | Weather. |
| `temperature` | Your own temperature outside. |
| `sun` | Next sunrise or sunset. Usually `true`. |
| `people` | People (empty: everyone it can place). Each: `entity`, `name`. |
| `no_people` | Leave people out. |
| `running` | Say when this is going on. Shown only while it's true: for how long, or its value when it's about a number. Each: `entity`, `name`, `icon`; `state` while it says (empty: while it's on); `above` or while its value is above; `show_state` with what it says, instead of for how long; `level` colour: `advisory` (for your information (blue)), `warning` (warning (amber)), `alarm` (alarm (red)). |
| `facts` | Always say these. Each: `name`, `entity`; `state` that say (on, open, 0; empty: that report); `zero` say this when there are none; `exclude` but never count; [rules](#finding-entities-by-rule). |

</details>

### cr-recap

**Since you last looked.** Since you last looked: which alarms came and went, what opened and ran, what others noted or got done. It knows when you were last here (you, not the screen), and hides itself when there's nothing to tell.

```yaml
type: custom:cr-recap
alarms: sensor.control_room_alarms
entities: [cover.garage_door, lock.front_door, { entity: binary_sensor.engine, name: Generator }]
at_most: 72  # hours it looks back at most
```

<details><summary>Every setting</summary>

| Setting | |
|---|---|
| `title` | Title. Usually `Since you last looked`. |
| `alarms` | Alarm list. Usually `sensor.control_room_alarms`. |
| `entities` | Also tell when these opened, ran or came on. Each: `entity`, `name`, `icon`. |
| `at_most` | Looks back at most. Usually `72`. |
| `hide_empty` | Hide the card when there's nothing to tell. Usually `true`. |

</details>

### cr-alarms

**Alarms.** Every alarm, warning and advisory from one sensor, one line each, worst first.

```yaml
type: custom:cr-alarms
entity: sensor.control_room_alarms  # its `items` attribute is the list, described below
max_advisories: 6  # more than this fold behind "Show N more"
history: true  # what came and went in the last day, folded underneath
buttons:  # the usual fix, on the line itself
  - { system: Mailbox, text: Got it, entity: input_boolean.mail_waiting, to: "off" }
```

Tap a line to open its page. Hold it for the rest: its details, where it is in the 3D home (when there is one), and quieting it on the dashboard until it clears or for a while (alerts Home Assistant sends still go out). One that keeps coming and going is called out.

The alarm sensor is one of your own: its state is how many alarms there are, and its `items` attribute lists them, each with `p` (1 alarm, 2 warning, 3 advisory), `sys` and `msg` (its name and text), `icon`, `entity` (what to show when it's held), `view` (the page to open: `power`, or a full path), `since` (an ISO time) and `k` (a name for the check behind it that stays the same while the text changes; without one, the text itself is used).

<details><summary>Every setting</summary>

| Setting | |
|---|---|
| `title` | Title. |
| `entity` | Alarm list. Usually `sensor.control_room_alarms`. |
| `max_advisories` | Advisories to show before folding the rest. Usually `6`. |
| `history` | Show what came and went in the last day. Usually `true`. |
| `buttons` | Buttons that fix it. A button at the end of matching lines, like “Got it” on Mailbox. Each: `entity`; `system` on lines about (e.g. Mailbox); `text` button text; `to` does what: `off` (turn it off), `on` (turn it on), `toggle` (switch it), `press` (press it), `run` (run it), `lock` (lock it), `close` (close it), `open` (open it), `stop` (stop it), `reset` (reset it); `confirm` has to be held. |

</details>

### cr-systems

**Systems.** The house at a glance, one cell for each part of it: what it's doing, and whatever is wrong with it.

```yaml
type: custom:cr-systems
alarms: sensor.control_room_alarms
systems:
  - name: Power
    icon: mdi:transmission-tower
    page: power  # tapping opens it; what the alarm list says about that page colours the cell
    alarms: [Power, Generator]  # or: only what these are called in the alarm list
    running: [binary_sensor.engine]  # blue while any of these is on
    facts: [sensor.utility_voltage, { domain: light, state: "on", name: lights on }]  # a state, or how many fit
  - { name: Journal, icon: mdi:timeline-text-outline, page: journal, note: Alerts and events }  # only a way there
```

The colour comes from the alarm list, so every limit is written down once, and a cell can never disagree with it.

<details><summary>Every setting</summary>

| Setting | |
|---|---|
| `title` | Title. |
| `alarms` | Alarm list. Usually `sensor.control_room_alarms`. |
| `systems` | Systems. A cell turns amber or red when the alarm list has something for its page. Each: `name`, `icon`; `page` page it opens (e.g. power); `facts` what to say about it (each: `name`, `entity`; `state` that say (on, open, 0; empty: that report); `zero` say this when there are none; `exclude` but never count; [rules](#finding-entities-by-rule)); `running` blue while one of these is on; `alarms` only alarms named (empty: all of its page); `note` say this, when there's nothing to measure. |
| `columns` | Cells in a row (0: as many as fit). |

</details>

### cr-heading

**Section heading.** A section's title that knows how its section is: what the alarm list says about it, and a fact or two.

```yaml
type: custom:cr-heading
title: Hot water
icon: mdi:water-boiler
page: water  # tapping opens it
systems: [Navien, Recirc]  # its alarms, by the names they have in the alarm list
facts: [sensor.loop_estimate, { domain: light, state: "on", name: lights on }]
```

<details><summary>Every setting</summary>

| Setting | |
|---|---|
| `title` | Title. |
| `icon` | Icon. |
| `page` | Page it opens. |
| `systems` | Alarms about. The names they have in the alarm list: Power, Garage, Batteries. Empty: everything of its page. |
| `facts` | What to say about it. Each: `name`, `entity`; `state` that say (on, open, 0; empty: that report); `zero` say this when there are none; `exclude` but never count; [rules](#finding-entities-by-rule). |
| `alarms` | Alarm list. Usually `sensor.control_room_alarms`. |

</details>

### cr-controls

**Controls.** Buttons that tell the truth. Each says what a tap does (Start, Run, Turn on), then "Turning off…" until the light is really off, or that it never answered. Hold one for its menu: off in 30 minutes, brightness, who switched it.

```yaml
type: custom:cr-controls
title: Quick actions
all_off: true  # a button to hold that turns off everything here that's on
entities:
  - light.kitchen
  - { entity: script.reboot_tv, confirm: true }  # only works held down
  - { entity: script.pause_ads, data: { minutes: 5 } }  # what its script is given
  - { entity: switch.heater, watts: sensor.heater_power }  # shows what it draws while on
  - entity: media_player.bedroom  # a start and stop of its own:
    name: Sleep sounds
    start: script.sleep_sounds
    confirm_off: true  # starts with a tap, ends in its menu, held
    on_when: { attribute: media_content_id, contains: Thunderstorm }
include: [{ domain: light, area: porch }]
```

<details><summary>Every setting</summary>

| Setting | |
|---|---|
| `title` | Title. |
| `entities` | Controls. Each: `entity`, `name`, `icon`; `confirm` has to be held (reboots, doors, anything you'd regret); `confirm_off` only ending it has to be held; `watts` shows this power reading while on; `start` started by this script instead; `text_on` say when on; `text_off` say when off; `data` what to give its script. |
| `include` | Also find by itself. Each: [rules](#finding-entities-by-rule). |
| `exclude` | But never these. Each: `entity`; [rules](#finding-entities-by-rule). |
| `all_off` | A button that turns everything here off. It has to be held, and it checks that each one really went off. |
| `verbs` | Each says what a tap does (Start, Run, Turn on). Usually `true`. |
| `columns` | Cells in a row (0: as many as fit). |

</details>

### cr-on-now

**On right now.** Everything that's on, room by room: for how long, by whom, and one tap to end it.

```yaml
type: custom:cr-on-now
title: On right now
long_after: 6  # on for more than six hours: said in blue ("since 2:10 PM")
entities: [switch.string_lights]  # besides what the rules find
include: [{ domain: [light, fan] }, { domain: media_player }]  # what it finds when you don't say
exclude: [{ entity: light.led_ring }]
```

<details><summary>Every setting</summary>

| Setting | |
|---|---|
| `title` | Title. Usually `On right now`. |
| `entities` | Also watch these. Each: `entity`, `name`, `icon`. |
| `include` | Look for (empty: lights, fans, TVs and speakers). Each: [rules](#finding-entities-by-rule). |
| `exclude` | But never these. Each: `entity`; [rules](#finding-entities-by-rule). |
| `long_after` | Call it long after. Usually `6`. |
| `by_room` | Room by room. Usually `true`. |
| `hide_empty` | Hide the card when everything is off. |

</details>

### cr-room

**Room.** A room that keeps itself up to date. Choose the area and its lights, fans, plugs, blinds and thermostat are here, with its temperature, humidity and doors in the title; a device added to the area is here at once.

```yaml
type: custom:cr-room
area: kitchen
folded: true  # only what's on, until you tap the title
entities: [{ entity: light.island, name: Island }]  # first, and the way you say
hide: [{ entity: light.led_ring }, { match: "switch.*_led" }]
temperature: sensor.kitchen_temperature  # when the area has more than one
```

Holding "3 on" turns the room off: its lights, fans and players, and what you listed yourself. A plug it found by itself stays on, since it could be a freezer's.

<details><summary>Every setting</summary>

| Setting | |
|---|---|
| `area` | Room. Everything you'd work in this room is found by itself, and stays current as devices come and go. |
| `title` | Name (empty: the room's). |
| `icon` | Icon (empty: the room's). |
| `folded` | Only show what's on until the title is tapped. |
| `entities` | These first, and with your own names. Each: `entity`, `name`, `icon`; `confirm` has to be held (reboots, doors, anything you'd regret); `confirm_off` only ending it has to be held; `watts` shows this power reading while on; `start` started by this script instead; `text_on` say when on; `text_off` say when off; `data` what to give its script. |
| `hide` | Leave out. Each: `entity`; [rules](#finding-entities-by-rule). |
| `temperature` | Temperature from. |
| `humidity` | Humidity from. |
| `carbon_dioxide` | CO₂ from. |
| `page` | Page the title opens (empty: folds). |
| `columns` | Cells in a row (0: as many as fit). |

</details>

### cr-entry

**Doors and locks.** Every way in, and one button that secures them all and checks that they are.

```yaml
type: custom:cr-entry
title: Entry points
entities:
  - { entity: lock.front_door, battery: sensor.front_door_battery }
  - { entity: cover.garage_door, blocked_by: binary_sensor.safety_eye }  # won't close while that's on
  - { entity: binary_sensor.kitchen_slider, left_open: 20 }  # amber after 20 minutes open
lock_up: true
```

"Hold to lock up" locks every lock and closes every door it can, watches each until it's done, and says which one isn't: a deadbolt that jammed, a door you have to close by hand. Unlocking and opening always have to be held.

<details><summary>Every setting</summary>

| Setting | |
|---|---|
| `title` | Title. Usually `Entry points`. |
| `entities` | Doors, locks and windows. Each: `entity`, `name`, `icon`; `left_open` amber when open for; `blocked_by` can't close while this is on (a safety eye); `battery` its battery. |
| `lock_up` | A button that locks and closes everything. Usually `true`. |
| `left_open` | Amber when open for (unless a line says otherwise). Usually `15`. |

</details>

### cr-climate

**Climate.** Each thermostat in one line of sight: where it is, where it's going, and about when it gets there.

```yaml
type: custom:cr-climate
title: Comfort
entities:
  - entity: climate.house
    temperature: sensor.hall_temperature  # its history gives "68° in about 25 min"
    working: binary_sensor.blower  # and this one how long it ran today
    off_by: 3  # amber when it's 3 degrees off for its mode
```

The target follows your taps at once and is sent when you stop, and it says so if the thermostat never took it.

<details><summary>Every setting</summary>

| Setting | |
|---|---|
| `title` | Title. |
| `entities` | Thermostats. Each: `entity`, `name`, `icon`; `temperature` room temperature (its history says when the target is reached); `working` on while it runs (says how long today); `off_by` amber when this many degrees off. |

</details>

### cr-weather

**Weather.** The days ahead on one scale, and what to know in time: "Low of 11° on Tuesday", in your own words if you like ("Hard freeze: check the coop heater"). What it is right now can come from your own sensors.

```yaml
type: custom:cr-weather
entity: weather.home
temperature: sensor.outside_temperature  # your own reading, instead of the service's
days: 5
sun: true  # sunrise, sunset and how long it's light
heads_up:  # hard frost, heat, snow, heavy rain and strong wind when you don't say
  - { when: low, below: 10, text: "Check the coop heater", level: warning }
```

<details><summary>Every setting</summary>

| Setting | |
|---|---|
| `entity` | Weather. |
| `title` | Title. |
| `temperature` | Your own temperature outside. |
| `humidity` | Your own humidity outside. |
| `days` | Days ahead. Usually `5`. |
| `hours` | The next hours too. Usually `true`. |
| `sun` | Sunrise and sunset. |
| `heads_up` | Point out. Empty: hard frost, heat, snow, heavy rain and strong wind. Each: `when`; `below` is at or below; `above` is at or above; `text` in your words (empty: ours); `level` colour: `advisory` (for your information (blue)), `warning` (warning (amber)), `alarm` (alarm (red)). |

</details>

### cr-readings

**Readings.** What's measured, against what's normal. A number alone doesn't say whether it's fine; here each one carries its limits, its last day, and, when it's heading for a limit, about when it gets there.

```yaml
type: custom:cr-readings
title: Air
layout: cells  # with a little graph each; or list: one line each; or range: on its normal range
fold_normal: true  # only what's out of range or heading there; the rest folded ("12 normal")
entities:
  - entity: sensor.co2
    high: 1000  # normal up to 1000: blue above it, amber from 1500, red from 2500
    high_warning: 1500
    high_alarm: 2500
  - entity: sensor.bassinet
    states: [{ state: baseline, text: Running, level: advisory }, { state: timeout, level: alarm }]
  - { entity: sensor.leak, quiet_after: 360 }  # says so when nothing new came for six hours
include: [{ device_class: humidity }]  # and what these rules find
```

<details><summary>Every setting</summary>

| Setting | |
|---|---|
| `title` | Title. |
| `layout` | Shown as: `cells` (cells with a little graph), `list` (one line each), `range` (on their normal range). Usually `cells`. |
| `entities` | Readings. Give a reading its normal limits and it colours itself, and says when it's heading out of them. Each: `entity`, `name`, `icon`; `states` what its states mean (each: `state`; `text` say instead; `level` colour: `normal` (normal (grey)), `advisory` (for your information (blue)), `warning` (warning (amber)), `alarm` (alarm (red))); `quiet_after` say so when nothing new came for; [limits](#limits). |
| `include` | Also find by itself. Each: [rules](#finding-entities-by-rule). |
| `exclude` | But never these. Each: `entity`; [rules](#finding-entities-by-rule). |
| `fold_normal` | Only show what isn't normal. |
| `columns` | Cells in a row (0: as many as fit). |
| `graph` | With a little graph of each. Usually `true`. |
| `hours` | Graph covers. Usually `24`. |

</details>

### cr-trend

**Trend.** How things went, with what's normal drawn in and the day before to hold it against.

```yaml
type: custom:cr-trend
title: Living room air
hours: 24  # buttons for 6 hours, a day, a week and a month
compare: true  # starts with the period before drawn behind it
show: lines  # or bars: how much each day (a meter that counts up)
days: 14  # for bars
price: sensor.kwh_price  # for bars: what it costs, an entity or a number for each unit
figure: min  # for bars: each day's lowest (what a house always uses), or mean, or max; also per entity
entities:
  - { entity: sensor.co2, name: CO₂, high: 1000, high_warning: 1500 }  # its limits are drawn
  - sensor.bedroom_temperature
shade: { entity: binary_sensor.fan, name: Fan on }  # grey behind the lines while it's on
```

Readings with different units never share a scale: each unit gets its own chart, one under the other, over the same hours. Numbers for every line (now, lowest, highest, average) stand below, so nothing needs a pointer to be read.

<details><summary>Every setting</summary>

| Setting | |
|---|---|
| `title` | Title. |
| `show` | Shows: `lines` (how it went (lines)), `bars` (how much each day (bars)). Usually `lines`. |
| `entities` | Readings. Readings with different units get a chart each, over the same hours. Each: `entity`, `name`, `icon`; `figure` each bar is: `min` (the day's lowest), `mean` (the day's average), `max` (the day's highest); [limits](#limits). |
| `include` | Also find by itself. Each: [rules](#finding-entities-by-rule). |
| `hours` | Starts with: `6` (6 h), `24` (24 h), `168` (7 days), `720` (30 days). Usually `24`. |
| `days` | Days of bars. Usually `14`. |
| `figure` | Each bar is: nothing (what a meter counted that day, or the highest), `min` (the day's lowest), `mean` (the day's average), `max` (the day's highest). |
| `price` | Price of a unit, for bars. |
| `compare` | Start with the period before behind it. |
| `shade` | Grey behind while this is on. With: `entity`, `name`. |
| `height` | Height of each chart. Usually `150`. |

</details>

### cr-runtime

**When it ran.** When things ran: every start and stop as a bar over the day, with how often and how long in words.

```yaml
type: custom:cr-runtime
title: Pumps
hours: 24  # with buttons for a day and a week
entities:
  - binary_sensor.pump
  - { entity: input_select.mode, counts: [Charging, Heating] }  # the states that count as running
  - { entity: sensor.gateway, states: [{ state: offline, level: warning }] }  # and what others mean
```

<details><summary>Every setting</summary>

| Setting | |
|---|---|
| `title` | Title. |
| `entities` | What to follow. Each: `entity`, `name`, `icon`; `counts` counts as running when it says (empty: on); `states` colour these states (each: `state`; `level` colour: `normal` (normal (grey)), `advisory` (for your information (blue)), `warning` (warning (amber)), `alarm` (alarm (red))). |
| `include` | Also find by itself. Each: [rules](#finding-entities-by-rule). |
| `hours` | Starts with: `24` (24 h), `168` (7 days). Usually `24`. |

</details>

### cr-table

**Table.** A table that needs no template. Rows are entities (chosen, or found by rules so new ones join by themselves); columns say what to show of each; tap a heading to sort by it.

```yaml
type: custom:cr-table
title: Where it goes
entities:
  - { name: Server rack, entity: sensor.rack_power, entity2: sensor.rack_energy_today }
columns:
  - { name: Now, show: bar, total: sum }
  - { name: Share, show: share }
  - { name: Today, of: entity2, total: sum }
  - { name: Cost, of: entity2, times: sensor.price, before: $, decimals: 2, total: sum }
sort: Now
```

Rows by rule, and columns from their sister entities:

```yaml
type: custom:cr-table
title: Z-Wave nodes
include: [{ match: "sensor.*_node_status" }]
trim: " Node status"  # left out of their names
columns:
  - { name: State }
  - { name: Last seen, find: _node_status, replace: _last_seen, show: since }
  - { name: Last ran, attribute: last_triggered, show: since }  # an attribute's time
```

A column shows the value, a bar, its share of the total, how long ago (since), a little graph (trend), how much it changed over `days` (change) or who changed it (who). Limits on a column colour the rows outside them.

<details><summary>Every setting</summary>

| Setting | |
|---|---|
| `title` | Title. |
| `entities` | Rows. Each: `name`, `entity`; `entity2` second entity; `entity3` third entity; `entity4` fourth entity. |
| `include` | Rows found by themselves. Each: [rules](#finding-entities-by-rule). |
| `exclude` | But never these. Each: `entity`; [rules](#finding-entities-by-rule). |
| `trim` | Leave this out of the names. |
| `columns` | Columns. Give a column limits and rows outside them are marked. Each: `name`, `decimals`; `show` shows: `value` (the value), `bar` (the value with a bar), `share` (its share of the total), `since` (how long ago), `trend` (A little graph of the last day), `change` (how much it changed), `who` (who changed it); `of` of the row's: `entity`, `entity2` (second entity), `entity3` (third entity), `entity4` (fourth entity); `find` or its id with this part…; `replace` …swapped for this; `attribute` an attribute instead of the state; `times` multiplied by (a price); `before` written before it ($); `after` written after it; `total` at the bottom: `sum` (the sum), `average` (the average); `states` what its states mean (each: `state`; `text` say instead; `level` colour: `normal` (normal (grey)), `advisory` (for your information (blue)), `warning` (warning (amber)), `alarm` (alarm (red))); [limits](#limits). |
| `sort` | Sorted by (a heading; empty: as listed). |
| `descending` | Biggest first. Usually `true`. |
| `fold_normal` | Only show rows that aren't normal. |
| `days` | “How much it changed” looks back. Usually `30`. |

</details>

### cr-flow

**Flow.** Something that moves through steps (water through a heater, power into the house), drawn in the order it happens, with each step's value and what's moving right now.

```yaml
type: custom:cr-flow
title: Hot water
steps:
  - { name: Inlet, icon: mdi:water, entity: sensor.inlet }
  - { name: Burner, icon: mdi:fire, entity: sensor.gas, flows_above: 0, idle: Idle }  # blue while above 0
  - { name: Outlet, entity: sensor.outlet, high_warning: 140 }
  - { name: Loop, entity: sensor.loop, flows_when: binary_sensor.pump }  # blue while the pump runs
```

A step that flows is blue, and so is the line that leads on from it; one out of its limits is amber or red.

<details><summary>Every setting</summary>

| Setting | |
|---|---|
| `title` | Title. |
| `steps` | Steps, in the order it happens. Each: `name`, `entity`, `icon`; `flows_when` moving while this is on; `flows_above` or while its value is above; `idle` say this when it isn't moving; [limits](#limits). |

</details>

### cr-machine

**Machines.** A machine that runs and rests, watched the way you'd watch it: is it running, for how long, how often, and is that what it usually does? It learns "usual" from Home Assistant's own history of the week before.

```yaml
type: custom:cr-machine
title: Freezers
entities:
  - entity: binary_sensor.freezer_running  # on while it runs (or a power sensor, with runs_above: 10)
    name: Freezer
    temperature: sensor.freezer_temperature  # with limits: high_warning, high_alarm, ...
    high_warning: 10
    high_alarm: 20
    power: switch.freezer_plug  # amber when this isn't on
    alarm: input_boolean.freezer_alarm  # red while on, with a button that acknowledges it
    reason: input_text.freezer_reason  # said beside the alarm
    pause: input_boolean.freezer_maintenance  # a switch for working on it
    longest_run: 720  # amber when it has run longer than this (minutes)
    longest_rest: 360  # amber when it hasn't run for this long
```

<details><summary>Every setting</summary>

| Setting | |
|---|---|
| `title` | Title. |
| `entities` | Machines. Each: `entity`, `name`, `icon`; `runs_above` for a power sensor: it's running above; `temperature` its temperature (or another reading); `power` its plug: should be on; `alarm` its alarm: on means trouble; `reason` what the alarm is about; `pause` maintenance switch; `longest_run` amber when it runs longer than; `longest_rest` amber when it rests longer than; [limits](#limits). |

</details>

### cr-settings

**Settings.** Numbers, choices, switches and times you set, with a way back.

```yaml
type: custom:cr-settings
title: Recirculation
locked: true  # nothing changes until you tap Change (it locks itself again after two minutes)
review: true  # several changes at once: they wait, marked "100 → 105", until you Apply or Discard them
entities:
  - { entity: input_number.call_below, usual: 100, note: Lower saves gas; higher is hot sooner }
  - input_select.mode
  - automation.morning
  - input_datetime.restart_time
```

One that isn't at its usual value says so and offers to put it back; tap its name to see what it was before, and when it was changed, from Home Assistant's own history.

<details><summary>Every setting</summary>

| Setting | |
|---|---|
| `title` | Title. |
| `entities` | Settings. Each: `entity`, `name`, `icon`; `usual` its usual value; `note` what it's for, in a few words; `step` one tap changes it by (empty: its own). |
| `include` | Also find by itself. Each: [rules](#finding-entities-by-rule). |
| `locked` | Locked until you tap Change. |
| `review` | Collect changes, then apply them together. For settings that belong together: nothing is sent until you press Apply. |

</details>

### cr-next

**Coming up.** What happens next, in order: schedules, timers, set times, dates and calendars together, with everything you've put on a timer from a card ("off at 11:42 PM") and a way to call it off.

```yaml
type: custom:cr-next
title: Coming up
days: 14  # how far it looks ahead
show: 6  # the rest folds
entities:
  - { entity: schedule.hot_water, name: Morning hot water }
  - { entity: input_datetime.robot_restart, name: Litter robot restarts }
  - sensor.generator_next_exercise
  - calendar.family
  - sun.sun
```

<details><summary>Every setting</summary>

| Setting | |
|---|---|
| `title` | Title. Usually `Coming up`. |
| `entities` | Things with a time. Schedules, timers, dates, set times, calendars, the sun, or any sensor that is a time. Each: `entity`, `name`, `icon`. |
| `include` | Also find by itself. Each: [rules](#finding-entities-by-rule). |
| `days` | Looks ahead. Usually `14`. |
| `show` | How many show before folding. Usually `6`. |

</details>

### cr-upkeep

**Upkeep.** Jobs that come round, the next one first: when it's due, when it was last done and by whom, and one button that does the whole of "done" (runs your reset, checks that it took, writes it in the log).

```yaml
type: custom:cr-upkeep
title: Upkeep
entities:
  - { entity: counter.furnace_filter, done: script.furnace_filter_done, name: Furnace filter }  # days left
  - { entity: sensor.litter_drawer, full: 100, name: Litter drawer }  # says when it will be full
  - { entity: sensor.litter_level, empty: 30 }  # and when this will be down to 30
  - { entity: input_datetime.vpn_paid, name: VPN, soon_days: 30 }  # a date
include: [{ label: reminders, domain: counter }]
```

Without `done`, a counter is simply set back to its start.

<details><summary>Every setting</summary>

| Setting | |
|---|---|
| `title` | Title. Usually `Upkeep`. |
| `entities` | Jobs. A counter of days left, a date, or a level that fills or runs out. Each: `entity`, `name`, `icon`; `done` “Done” runs this (empty: sets the counter back); `what` what to do, in a few words; `full` it fills up: due at; `empty` it runs out: due at; `every` comes round every; `soon_days` blue this many days before. |
| `include` | Also find by itself. Each: [rules](#finding-entities-by-rule). |
| `fold` | Only show what's due or coming up; fold the rest. |

</details>

### cr-batteries

**Batteries.** The ones to change, first; and about how long the others have, from how fast each has really drained.

```yaml
type: custom:cr-batteries
title: Batteries
low: 20  # amber at or below
critical: 10  # red at or below
show: 4  # this many always; the rest folded
exclude: [{ integration: mobile_app }]  # phones are left out unless you say otherwise
```

It finds every battery in Home Assistant by itself. "I changed it" writes the date in the log, so next time it says how long the last one lasted.

<details><summary>Every setting</summary>

| Setting | |
|---|---|
| `title` | Title. Usually `Batteries`. |
| `low` | Amber at or below. Usually `20`. |
| `critical` | Red at or below. Usually `10`. |
| `show` | How many always show. Usually `4`. |
| `entities` | Also these. Each: `entity`, `name`, `icon`. |
| `include` | Look for (empty: every battery). Each: [rules](#finding-entities-by-rule). |
| `exclude` | Leave out (empty: phones and watches). Each: `entity`; [rules](#finding-entities-by-rule). |

</details>

### cr-health

**Not reporting.** What isn't reporting. First what must never go quiet; everything else that's silent (a TV that's off, a mug on the shelf) is one line you can open. One entry for a device, or for a whole integration, with how long it's really been gone (from its history: a restart doesn't start the count again) and what to do about it.

```yaml
type: custom:cr-health
title: Not reporting
watched: watched  # the label of what must never go quiet (on a device or any of its entities)
away: parked  # the label of what's put away: left out, and mentioned for two days when it's back
exclude: [{ integration: mobile_app }]
partly: true  # also devices of which only some entities are missing (many always have a few)
```

Tap a line for its options: reload its integration, open its device, or put it away (that hides its tiles too).

<details><summary>Every setting</summary>

| Setting | |
|---|---|
| `title` | Title. Usually `Not reporting`. |
| `watched` | Label of what must never go quiet. On a device or any of its entities. These show in amber; the rest stays one line. Usually `watched`. |
| `away` | Label of what's put away. Usually `parked`. |
| `exclude` | Leave out (empty: phones and watches). Each: `entity`; [rules](#finding-entities-by-rule). |
| `partly` | Also list devices of which only a part is missing. Many devices always have a few that never report. |
| `hide_empty` | Hide the card when everything watched reports. |

</details>

### cr-updates

**Updates.** What can be updated, from which version to which, installed from here with a backup first; what you skipped (which Home Assistant otherwise hides), and what still waits for a restart, with the restart.

```yaml
type: custom:cr-updates
title: Updates
backup: true  # make a backup first, wherever the update can
exclude: [{ entity: update.zigbee_bridge }]  # it finds every update by itself
```

<details><summary>Every setting</summary>

| Setting | |
|---|---|
| `title` | Title. Usually `Updates`. |
| `backup` | Make a backup first, wherever that's possible. Usually `true`. |
| `hide_empty` | Hide the card when everything is up to date. |
| `include` | Look for (empty: every update). Each: [rules](#finding-entities-by-rule). |
| `exclude` | But never these. Each: `entity`; [rules](#finding-entities-by-rule). |

</details>

### cr-chain

**Dependency chain.** What depends on what, in order, so a pile of alarms points at the one to fix first.

```yaml
type: custom:cr-chain
title: Dependency chain
alarms: sensor.control_room_alarms
layers:
  - { name: Power, icon: mdi:transmission-tower, alarms: [Power, Generator, UPS], facts: [sensor.utility_voltage] }
  - { name: Internet, icon: mdi:web, alarms: [Internet] }
```

Each layer only works if the ones before it do. When the power is out, everything after it alarms too: the card says "Start with Power" and greys the rest as its doing. Tap a layer for what it says about itself.

<details><summary>Every setting</summary>

| Setting | |
|---|---|
| `title` | Title. |
| `alarms` | Alarm list. Usually `sensor.control_room_alarms`. |
| `layers` | Layers, first things first. Each layer needs the ones before it. The first one in trouble is where to start. Each: `name`, `icon`; `alarms` its alarms are named; `facts` what to say about it (each: `name`, `entity`; `state` that say (on, open, 0; empty: that report); `zero` say this when there are none; `exclude` but never count; [rules](#finding-entities-by-rule)); `page` page it opens. |

</details>

### cr-functions

**Functions.** Your Functions Board from the dashboard: how each function stands, pausing one for a while (it resumes by itself, page open or not), its versions, and what's odd about it. New functions appear by themselves.

```yaml
type: custom:cr-functions
title: Functions
only: [navien, freezer_alarms]  # just these (their labels on the board); one makes a single line
names: [{ function: navien, name: Hot water, icon: mdi:water-boiler }]
show: all  # or troubled: only what's paused, failing or missing something
```

Tap a function for its options; hold it to open its board.

<details><summary>Every setting</summary>

| Setting | |
|---|---|
| `title` | Title. |
| `only` | Only these functions (empty: all of them). By label, as in the address of its board: /functions/navien |
| `show` | Show: `all` (every function), `troubled` (only paused ones and ones with trouble). Usually `all`. |
| `names` | Your own names and icons. Each: `name`, `icon`; `function` function (its label). |

</details>

### cr-log

**Log.** What happened, in words: doors, locks, lights and whatever else you follow, together with the notes people write here and the jobs they log as done. Something that keeps flipping is one line with a count.

```yaml
type: custom:cr-log
title: Perimeter
hours: 24
entities: [cover.garage_door, lock.front_door]  # or rules under include; none at all: only the notes
notes: true  # shows the operator log, with a line to write in it
show: 12
```

Tap an entry for its details; a note of your own can be taken off again.

<details><summary>Every setting</summary>

| Setting | |
|---|---|
| `title` | Title. |
| `entities` | Follow these. Leave this empty for a card of notes only. Each: `entity`, `name`, `icon`. |
| `include` | Also find by itself. Each: [rules](#finding-entities-by-rule). |
| `exclude` | But never these. Each: `entity`; [rules](#finding-entities-by-rule). |
| `hours` | Looks back. Usually `24`. |
| `show` | How many show before folding. Usually `12`. |
| `notes` | With the notes people write, and a line to write one. Usually `true`. |

</details>

### cr-note

**Note.** Words that stay out of the way: a note that folds to its title, and stays folded for you on every device. Live values need no template: "The loop is at [[sensor.loop_estimate]]".

```yaml
type: custom:cr-note
title: How recirculation decides
icon: mdi:information-outline
folded: true  # starts folded, until you open it
text: |
  It runs when someone comes near and the loop is under [[input_number.call_below]].
  - **Bath mode** holds it hot for an hour
  - [Its settings](/control-room/recirc)
```

<details><summary>Every setting</summary>

| Setting | |
|---|---|
| `title` | Title. |
| `icon` | Icon. Usually `mdi:information-outline`. |
| `text` | Text. **Bold**, - lists, [links](/path), and live values: [[sensor.name]] |
| `folded` | Starts folded (each person's choice is remembered). |
| `level` | Colour: `normal` (normal (grey)), `advisory` (for your information (blue)), `warning` (warning (amber)), `alarm` (alarm (red)). |

</details>
