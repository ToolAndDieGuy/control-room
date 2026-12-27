// cr-heading: a section's title that knows how its section is: what the alarm list says about it, and a fact or two.
//
//   type: custom:cr-heading
//   title: Hot water
//   icon: mdi:water-boiler
//   page: water                          tapping opens it
//   systems: [Navien, Recirc]            its alarms, by the names they have in the alarm list
//   facts: [sensor.loop_estimate, { domain: light, state: "on", name: lights on }]

import { PackCard, css, html, nothing } from "../kit/card.js";
import { entity, factList, form, icon, text, typed } from "../kit/form.js";
import { applyQuiet, itemsFor, readAlarms } from "../models/alarms.js";
import { facts } from "../models/facts.js";

export class HeadingCard extends PackCard {
  static defaults = { alarms: "sensor.control_room_alarms" };
  static home = true;

  static getStubConfig() {
    return { title: "Section", icon: "mdi:view-dashboard-outline" };
  }

  static getConfigForm() {
    return form(
      [
        { ...text("title", "Title"), required: true },
        icon("icon", "Icon"),
        text("page", "Page it opens"),
        typed("systems", "Alarms about", [], { multiple: true }),
        factList(),
        entity("alarms", "Alarm list", { domain: "sensor" }),
      ],
      { systems: "The names they have in the alarm list: Power, Garage, Batteries. Empty: everything of its page." },
    );
  }

  getGridOptions() {
    return { columns: "full", rows: "auto" };
  }

  render() {
    if (!this.config || !this.hass) return nothing;
    const { title, icon: name, page, systems, alarms } = this.config;
    const { active } = applyQuiet(readAlarms(this.state(alarms)).items, this.home.quiet);
    const mine = itemsFor(active, { page: page ?? null, systems });
    const [first] = mine.items;
    const said = facts(this.hass, this.config.facts, (id) => this.state(id));
    const inside = html`${name ? html`<ha-icon .icon=${name}></ha-icon>` : nothing}<span class="title">${title}</span>
      <span class="side">${first ? html`<span class="dot ${mine.level}">${first.message}${mine.items.length > 1 ? `, and ${mine.items.length - 1} more` : ""}</span>` : nothing}${said.map((fact) => html`<span>${fact.text}</span>`)}</span>
      ${page ? html`<ha-icon class="chev" .icon=${"mdi:chevron-right"}></ha-icon>` : nothing}`;
    return page ? html`<button class="head" .press=${{ tap: () => this.page(page) }}>${inside}</button>` : html`<div class="head">${inside}</div>`;
  }

  static styles = [
    ...PackCard.styles,
    css`
      .head {
        padding: 8px 4px 2px;
        border-radius: var(--in);
      }
      .head .title {
        font-size: 1rem;
      }
      .side .dot {
        white-space: normal;
        text-align: start;
      }
      .side .dot::before {
        flex: none;
      }
    `,
  ];
}
