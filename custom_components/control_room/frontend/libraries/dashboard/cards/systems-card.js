// cr-systems: the house at a glance, one cell for each part of it: what it's doing, and whatever is wrong with it.
//
//   type: custom:cr-systems
//   alarms: sensor.control_room_alarms
//   systems:
//     - name: Power
//       icon: mdi:transmission-tower
//       page: power                          tapping opens it; what the alarm list says about that page colours the cell
//       alarms: [Power, Generator]           or: only what these are called in the alarm list
//       running: [binary_sensor.engine]      blue while any of these is on
//       facts: [sensor.utility_voltage, { domain: light, state: "on", name: lights on }]     a state, or how many fit
//
// The colour comes from the alarm list, so every limit is written down once, and a cell can never disagree with it.

import { PackCard, css, html, nothing } from "../kit/card.js";
import { items } from "../kit/entities.js";
import { count, entity, form, icon, list, text, typed } from "../kit/form.js";
import { isOn } from "../kit/on.js";
import { applyQuiet, itemsFor, readAlarms, tally } from "../models/alarms.js";
import { facts } from "../models/facts.js";

export class SystemsCard extends PackCard {
  static defaults = { alarms: "sensor.control_room_alarms", systems: [] };
  static home = true;

  static getStubConfig(hass) {
    const some = Object.keys(hass?.states ?? {}).filter((id) => id.startsWith("sensor."))[0];
    return {
      systems: [
        { name: "Power", icon: "mdi:transmission-tower", page: "power", facts: some ? [some] : [] },
        { name: "Lights", icon: "mdi:lightbulb-group-outline", facts: [{ domain: "light", state: "on", name: "on", zero: "all off" }] },
      ],
    };
  }

  static getConfigForm() {
    return form(
      [
        text("title", "Title"),
        entity("alarms", "Alarm list", { domain: "sensor" }),
        list("systems", "Systems", [
          { ...text("name", "Name"), required: true },
          icon("icon", "Icon"),
          text("page", "Page it opens (e.g. power)"),
          entity("facts", "What to say about it", { multiple: true }),
          entity("running", "Blue while one of these is on", { multiple: true }),
          typed("alarms", "Only alarms named (empty: all of its page)", [], { multiple: true }),
        ]),
        count("columns", "Cells in a row (0: as many as fit)", { max: 6 }),
      ],
      { systems: "A cell turns amber or red when the alarm list has something for its page." },
    );
  }

  _cell(system, active) {
    const mine = itemsFor(active, { page: system.page ?? null, systems: system.alarms });
    const [first] = mine.items;
    const said = facts(this.hass, system.facts, (id) => this.state(id));
    const on = items(system.running).some(({ entity: id }) => isOn(this.state(id)));
    const loud = mine.level === "warning" || mine.level === "alarm";
    return html`<div class="cell ${loud ? mine.level : on ? "on" : mine.level}">
      <button class="hit" .press=${{ tap: () => (system.page ? this.page(system.page) : first?.entity && this.details(first.entity)) }}>
        ${this.icon(system.icon || "mdi:view-dashboard-outline")}
        <span class="text stack"
          ><b>${system.name}</b>
          <span class="msg">${said.map((fact) => fact.text).join(" · ") || (first ? "" : "No facts chosen")}</span>
          ${first ? html`<span class="msg wrong ${mine.level}">${first.message}${mine.items.length > 1 ? html` <i>+${mine.items.length - 1}</i>` : nothing}</span>` : nothing}</span
        >
      </button>
    </div>`;
  }

  render() {
    if (!this.config || !this.hass) return nothing;
    const list_ = this.config.alarms ? readAlarms(this.state(this.config.alarms)) : { status: "clear", items: [] };
    const { active } = applyQuiet(list_.items, this.home.quiet);
    const width = this.config.columns ? `--cell-width:calc(${100 / this.config.columns}% - 6px)` : "--cell-width:220px";
    return html`<ha-card>
      ${this.config.title ? this.head({ side: this.counts(tally(active)) }) : nothing}
      <div class="cells" style=${width}>${(this.config.systems ?? []).map((system) => this._cell(system, active))}</div>
    </ha-card>`;
  }

  static styles = [
    ...PackCard.styles,
    css`
      .cell {
        min-height: 60px;
      }
      .wrong {
        color: var(--level) !important;
      }
      .cell.warning .wrong,
      .cell.alarm .wrong {
        color: var(--primary-text-color) !important;
        font-weight: 500;
      }
      .wrong i {
        font-style: normal;
        color: var(--quiet);
        font-weight: 400;
      }
    `,
  ];
}
