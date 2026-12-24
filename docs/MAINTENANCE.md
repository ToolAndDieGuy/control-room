# The maintenance utility

The hand-run **"Update Control Room"** procedure, built in. The integration's engine keeps the report current
without anyone opening the Center. The **Board** shows it as a to-do list beside the dashboard, and each item has a
button that does it.

| Hand-run step | Built in |
|---|---|
| Read the self-check (drift count) | `sensor.control_room_maintenance`: state = drift, counts in the attributes |
| Fix renamed refs | "X has a new entity id" → **Update**. Home Assistant reports every rename, and Control Room also remembers each referenced entity's registry id, so a rename made while it wasn't running is caught too. The ids are rewritten everywhere, templates included. |
| Removed entities | "X no longer exists" → **Replace** (likely replacements are suggested) or **Remove from the dashboard**. The cards that used it carry a **Fix** badge on the Board. |
| Add useful new devices | "New" → **Put on the dashboard** or **Not for the dashboard**. Services (add-ons, WLANs, functions) are grouped into one item, and integrations that churn devices, like Music Assistant, are left out. |
| Sync parked visibility | "Tiles should hide while put away" → one button: every card or badge whose own entity carries the parked label gets `{condition: state, entity: <itself>, state_not: [unavailable, unknown]}`, and the exact condition is removed where the label is gone. Other conditions are never touched. **Put it away**, on a card or in the list, sets the label and the condition together. |
| Re-render every template | Every template in the dashboard is rendered by Home Assistant's own engine with the card's own variables (`config`, `user`, `entity`), one at a time, within a 30 s budget. Errors become to-do items. Templates that are **slow** (over the threshold in Settings) or that **scan every state or a whole domain** (the kind that can stall Home Assistant's event loop when unbounded) are in Settings → Advanced. |
| Find cards that can freeze Home Assistant | Home Assistant limits how often a template that watches everything renders again, but not for the entities it **names**. After the templates are rendered, Control Room counts for 20 s how often each one's named entities change. If the render time times that rate takes more than a quarter of Home Assistant's time, the card becomes a to-do item and the Board shows a stand-in for it. The usual cure is to compare against a list (`select('in', unavailable_ids)`) instead of asking for each entity (`select('is_state', …)`). |
| Regenerate `refs` / `known` / `synced` | Settings → Advanced → **Mark everything as reviewed** (or **Use the old self-check's list** the first time) |
| Check for error cards view by view | The Board draws the real cards, so they show there. |

Every fix re-reads the dashboard, refuses if it changed meanwhile, **backs it up**, then saves through Home Assistant's
own API. A message offers **Undo** straight away, and **Recent changes** under the to-do list can go back further.

## When it scans

- 10 seconds after the entity, device or label registry changes (bursts are combined);
- when the managed dashboard is saved, by anyone (templates are rendered again then);
- every 15 minutes (availability);
- on request: **Check now** (in the Center or on the maintenance card), or the action `control_room.scan`.

After a restart it waits until Home Assistant has started plus 60 seconds, so integrations still loading don't show
up as missing. Turning the automatic checks off in Settings leaves only the on-request ones.

## What counts

`drift = missing + renamed + new devices + parked tiles to hide + parked tiles to show`. This is the same
definition as the old helper's count (with renames split out of "missing"). Template errors are reported separately.
The Center's to-do list includes them, and groups background services into one item, so its count can differ. Unavailable entities are information, not drift. Parked entities, disabled
ones and your ignore lists (integrations, domains, labels, entity patterns) are left out of them.

## The sensor

`sensor.control_room_maintenance` (unit `items`):

| Attribute | Meaning |
|---|---|
| `status` | `ok`, `attention`, `no_dashboard` or `no_config` |
| `missing`, `renamed`, `new_devices` | counts |
| `parked_to_hide`, `parked_to_show` | tiles out of sync with the parked label |
| `unavailable` | referenced entities unavailable now (after the ignore lists) |
| `template_errors`, `slow_templates` | from the last template check |
| `refs` | entities the dashboard references |
| `baseline`, `last_scan` | when |

Use it in templates as `states('sensor.control_room_maintenance') | int(0) > 0`, or with the attributes.

## Actions

```yaml
# scan now; the response holds the status and every count
action: control_room.scan
data:
  templates: true
response_variable: maintenance

# back up the managed dashboard
action: control_room.backup_dashboard
data:
  reason: nightly
```

Example: a nightly backup and template check, and a notification if upkeep has waited an hour.

```yaml
- alias: Control Room nightly upkeep
  triggers:
    - trigger: time
      at: "03:20:00"
  actions:
    - action: control_room.backup_dashboard
      data: { reason: nightly }
    - action: control_room.scan
      data: { templates: true }
- alias: Control Room needs upkeep
  triggers:
    - trigger: numeric_state
      entity_id: sensor.control_room_maintenance
      above: 0
      for: "01:00:00"
  actions:
    - action: notify.mobile_app_your_phone
      data:
        title: Control Room
        message: "{{ states('sensor.control_room_maintenance') }} item(s) need upkeep. Open the Control Room Center."
```

## Moving off the hand-kept self-check

The new check runs **alongside** the old one and changes neither: the `sensor.control_room_drift` template helper
and the self-check markdown card keep working.

1. **Import the baseline.** Settings → Advanced → **Use the old self-check's list** reads the `refs`, `known` and
   `synced` lists from your self-check card. The new check then starts exactly where the hand-run procedure left off.
2. **Compare for a while.** Both counts should agree, except that renames show up as renamed rather than missing.
3. **Switch the dashboard over.** Point the Overview advisory and the L7 template at
   `sensor.control_room_maintenance`, and replace the self-check card with `type: custom:cr-maintenance-card`. **Find
   and replace** on the Board finds every place that uses `sensor.control_room_drift`.
4. **Retire the old pieces.** Delete the template helper and the self-check card. Once the card is gone, nothing
   embeds baseline lists any more.

The self-check card is left out of the reference checks automatically: its embedded lists aren't references.
