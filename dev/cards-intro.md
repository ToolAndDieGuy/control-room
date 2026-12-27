<!-- Written by dev/gen-cards.mjs from the cards themselves (and dev/cards-intro.md). Don't edit it here. -->

# The dashboard cards

Cards made for the Control Room dashboard. They come with Control Room, so they update with it, and they work on any
dashboard. Add one from the Board (**+**), from Home Assistant's own card picker (search for "Control Room"), or as
YAML. Every one of them has a settings form.

<!-- index -->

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
