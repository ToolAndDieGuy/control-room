// cr-controls: buttons that tell the truth. Each says what a tap does (Start, Run, Turn on), then "Turning off…" until the
// light is really off, or that it never answered. Hold one for its menu: off in 30 minutes, brightness, who switched it.
//
//   type: custom:cr-controls
//   title: Quick actions
//   all_off: true                                  a button to hold that turns off everything here that's on
//   entities:
//     - light.kitchen
//     - { entity: script.reboot_tv, confirm: true }                        only works held down
//     - { entity: script.pause_ads, data: { minutes: 5 } }                 what its script is given
//     - { entity: switch.heater, watts: sensor.heater_power }              shows what it draws while on
//     - entity: media_player.bedroom                                       a start and stop of its own:
//       name: Sleep sounds
//       start: script.sleep_sounds
//       confirm_off: true                                                  starts with a tap, ends in its menu, held
//       on_when: { attribute: media_content_id, contains: Thunderstorm }
//   include: [{ domain: light, area: porch }]

import { PackCard, html, nothing } from "../kit/card.js";
import { allOff, control, controlStyles, itemOn, runs } from "../kit/controls.js";
import { isAway, listed, nameOf, shortName } from "../kit/entities.js";
import { count, entity, exclude, field, form, include, list, row, text, yes } from "../kit/form.js";

const WORKS = ["light", "switch", "fan", "script", "scene", "button", "cover", "lock", "media_player", "input_boolean", "automation", "climate", "humidifier", "input_button", "siren", "vacuum", "valve"];

export const controlFields = row(
  yes("confirm", "Has to be held (reboots, doors, anything you'd regret)"),
  yes("confirm_off", "Only ending it has to be held"),
  entity("watts", "Shows this power reading while on", { domain: "sensor" }),
  entity("start", "Started by this script instead", { domain: ["script", "scene", "button"] }),
  text("text_on", "Say when on"),
  text("text_off", "Say when off"),
  field("data", "What to give its script", { object: {} }),
);

export class ControlsCard extends PackCard {
  static defaults = { verbs: true };
  static home = true;

  static getStubConfig(hass) {
    const found = Object.keys(hass?.states ?? {}).filter((id) => /^(light|switch|fan)\./.test(id) && !hass.entities?.[id]?.entity_category);
    return { entities: found.slice(0, 4).map((id) => ({ entity: id })) };
  }

  static getConfigForm() {
    return form(
      [
        text("title", "Title"),
        list("entities", "Controls", controlFields),
        include(),
        exclude(),
        yes("all_off", "A button that turns everything here off"),
        yes("verbs", "Each says what a tap does (Start, Run, Turn on)"),
        count("columns", "Cells in a row (0: as many as fit)", { max: 8 }),
      ],
      { all_off: "It has to be held, and it checks that each one really went off." },
    );
  }

  get _items() {
    return listed(this.hass, this.config)
      .filter((item) => WORKS.includes(String(item.entity).split(".")[0]))
      .filter((item) => !isAway(this.hass, item.entity));
  }

  render() {
    if (!this.config || !this.hass) return nothing;
    const items = this._items;
    const on = items.filter((item) => !runs(item.entity) && !item.entity.startsWith("automation.") && itemOn(this.state(item.entity), item));
    const switches = items.some((item) => !runs(item.entity) && !item.entity.startsWith("automation."));
    const off =
      this.config.all_off && on.length
        ? this.button("All off", { hold: () => allOff(this, on), confirm: true, tap: this.hint("turn everything here off") }, { icon: "mdi:power" })
        : nothing;
    const width = this.config.columns ? `--cell-width:calc(${100 / this.config.columns}% - 6px)` : "";
    return html`<ha-card>
      ${this.config.title || off !== nothing ? this.head({ side: html`${switches ? (on.length ? `${on.length} on` : "All off") : nothing}${off}` }) : nothing}
      ${items.length ? nothing : this.row({ icon: "mdi:gesture-tap-button", name: "Nothing to work", text: "Edit this card to add controls" })}
      <div class="cells" style=${width}>
        ${items.map((item) => control(this, item, { words: this.config.verbs, name: item.name || (item.found && this.config.title ? shortName(nameOf(this.hass, item.entity), this.config.title) : undefined) }))}
      </div>
    </ha-card>`;
  }

  static styles = [...PackCard.styles, controlStyles()];
}
