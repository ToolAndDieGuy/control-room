// cr-room: a room that keeps itself up to date. Choose the area and its lights, fans, plugs, blinds and thermostat are
// here, with its temperature, humidity and doors in the title; a device added to the area is here at once.
//
//   type: custom:cr-room
//   area: kitchen
//   folded: true                 only what's on, until you tap the title
//   entities: [{ entity: light.island, name: Island }]      first, and the way you say
//   hide: [{ entity: light.led_ring }, { match: "switch.*_led" }]
//   temperature: sensor.kitchen_temperature                 when the area has more than one

import { PackCard, css, html, nothing } from "../kit/card.js";
import { allOff, control, controlStyles, itemOn } from "../kit/controls.js";
import { nameOf, shortName } from "../kit/entities.js";
import { area, count, entity, form, icon, list, ruleFields, text, yes } from "../kit/form.js";
import { isOffline, stateText } from "../kit/format.js";
import { isOn } from "../kit/on.js";
import { room } from "../models/room.js";
import { controlFields } from "./controls-card.js";

export class RoomCard extends PackCard {
  static properties = { ...PackCard.properties, _unfolded: { state: true } };
  static home = true;

  static getStubConfig(hass) {
    return { area: Object.keys(hass?.areas ?? {})[0] ?? "" };
  }

  static getConfigForm() {
    return form(
      [
        { ...area("area", "Room"), required: true },
        text("title", "Name (empty: the room's)"),
        icon("icon", "Icon (empty: the room's)"),
        yes("folded", "Only show what's on until the title is tapped"),
        list("entities", "These first, and with your own names", controlFields),
        list("hide", "Leave out", [entity("entity", "Entity"), ...ruleFields.filter((f) => f.name !== "area")], { title: "entity", note: "match" }),
        entity("temperature", "Temperature from", { domain: "sensor" }),
        entity("humidity", "Humidity from", { domain: "sensor" }),
        entity("carbon_dioxide", "CO₂ from", { domain: "sensor" }),
        text("page", "Page the title opens (empty: folds)"),
        count("columns", "Cells in a row (0: as many as fit)", { max: 8 }),
      ],
      { area: "Everything you'd work in this room is found by itself, and stays current as devices come and go." },
    );
  }

  check(config) {
    if (!config.area) throw new Error("cr-room needs an area");
    return config;
  }

  render() {
    if (!this.config || !this.hass) return nothing;
    const place = this.hass.areas?.[this.config.area] ?? Object.values(this.hass.areas ?? {}).find((a) => a.name === this.config.area);
    const name = this.config.title || place?.name || this.config.area;
    if (!place) return this.quiet("mdi:help-circle-outline", name, "Home Assistant has no such area");
    const found = room(this.hass, this.config);
    const now = (id) => (id ? this.state(id) : null);
    const senses = Object.entries(found.senses)
      .map(([sense, id]) => [sense, id, now(id)])
      .filter(([, , state]) => state && !isOffline(state));
    const open = found.watches.filter((id) => isOn(now(id)));
    const lit = (item) => itemOn(this.state(item.entity), item) && !["climate", "lock"].includes(item.entity.split(".")[0]);
    const on = found.controls.filter(lit);
    const shown = this.config.folded && !this._unfolded ? on : found.controls;
    const icons = { temperature: "mdi:thermometer", humidity: "mdi:water-percent", carbon_dioxide: "mdi:molecule-co2" };
    const title = { tap: () => (this.config.page ? this.page(this.config.page) : this.config.folded ? (this._unfolded = !this._unfolded) : nothing) };
    const width = this.config.columns ? `--cell-width:calc(${100 / this.config.columns}% - 6px)` : "";
    return html`<ha-card class=${shown.length ? "" : "bare"}>
      <div class="bar">
        ${this.head({
          title: name,
          icon: this.config.icon || place.icon || "mdi:floor-plan",
          press: this.config.page || this.config.folded ? title : null,
          side: html`${open.map((id) => html`<span class="sense"><ha-state-icon .hass=${this.hass} .stateObj=${this.hass.states[id]}></ha-state-icon>${shortName(nameOf(this.hass, id), place.name)}</span>`)}
          ${senses.map(([sense, , state]) => html`<span class="sense"><ha-icon .icon=${icons[sense]}></ha-icon>${stateText(this.hass, state)}</span>`)}`,
        })}
        ${
          on.length
            ? this.button(`${on.length} on`, { hold: () => allOff(this, on), confirm: true, tap: this.hint(`turn off ${name}`) }, { icon: "mdi:power", cls: "act on", label: `Hold to turn off everything in ${name}` })
            : html`<span class="since">All off</span>`
        }
      </div>
      <div class="cells" style=${width}>${shown.map((item) => control(this, item, { name: item.name || shortName(nameOf(this.hass, item.entity), place.name) }))}</div>
    </ha-card>`;
  }

  static styles = [
    ...PackCard.styles,
    controlStyles(),
    css`
      .bar {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 0 8px 8px 0;
      }
      .bare .bar {
        padding-bottom: 0;
      }
      .bar .head {
        padding-bottom: 2px;
        min-width: 0;
      }
      .sense {
        display: inline-flex;
        align-items: center;
        gap: 3px;
        --mdc-icon-size: 15px;
      }
    `,
  ];
}
