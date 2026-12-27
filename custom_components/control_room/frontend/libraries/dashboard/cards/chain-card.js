// cr-chain: what depends on what, in order, so a pile of alarms points at the one to fix first.
//
//   type: custom:cr-chain
//   title: Dependency chain
//   alarms: sensor.control_room_alarms
//   layers:
//     - { name: Power, icon: mdi:transmission-tower, alarms: [Power, Generator, UPS], facts: [sensor.utility_voltage] }
//     - { name: Internet, icon: mdi:web, alarms: [Internet] }
//
// Each layer only works if the ones before it do. When the power is out, everything after it alarms too: the card says
// "Start with Power" and greys the rest as its doing. Tap a layer for what it says about itself.

import { PackCard, css, html, nothing } from "../kit/card.js";
import { entity, form, icon, list, text, typed } from "../kit/form.js";
import { listed, plural } from "../kit/format.js";
import { applyQuiet, readAlarms } from "../models/alarms.js";
import { chain } from "../models/chain.js";
import { facts } from "../models/facts.js";

export class ChainCard extends PackCard {
  static defaults = { alarms: "sensor.control_room_alarms", layers: [] };
  static home = true;

  static getStubConfig() {
    return {
      title: "Dependency chain",
      layers: [
        { name: "Power", icon: "mdi:transmission-tower", alarms: ["Power"] },
        { name: "Router", icon: "mdi:router-network", alarms: ["Router"] },
        { name: "Internet", icon: "mdi:web", alarms: ["Internet"] },
        { name: "Devices", icon: "mdi:devices", alarms: ["Batteries"] },
      ],
    };
  }

  static getConfigForm() {
    return form(
      [
        text("title", "Title"),
        entity("alarms", "Alarm list", { domain: "sensor" }),
        list("layers", "Layers, first things first", [
          { ...text("name", "Name"), required: true },
          icon("icon", "Icon"),
          typed("alarms", "Its alarms are named", [], { multiple: true }),
          entity("facts", "What to say about it", { multiple: true }),
          text("page", "Page it opens"),
        ]),
      ],
      { layers: "Each layer needs the ones before it. The first one in trouble is where to start." },
    );
  }

  _verdict({ start, because }, active) {
    if (!start) {
      const n = active.filter((item) => item.level === "advisory").length;
      return html`<b>Every layer is up.</b> ${n ? `${plural(n, "advisory", "advisories")}, nothing to fix first.` : ""}`;
    }
    return html`<b>Start with ${start.name}:</b> ${start.items[0].message}${because.length ? html`. ${listed(because.map((layer) => layer.name))} ${because.length === 1 ? "is" : "are"} probably down because of it.` : nothing}`;
  }

  render() {
    if (!this.config || !this.hass) return nothing;
    const { status, items } = readAlarms(this.state(this.config.alarms));
    if (status === "missing" || status === "offline") return this.quiet("mdi:help-circle-outline", "Alarm list not reporting", "The chain can't be worked out right now", "warning");
    const { active } = applyQuiet(items, this.home.quiet);
    const worked = chain(this.config.layers ?? [], active);
    const open = worked.layers[this._open];
    const said = open ? facts(this.hass, open.facts, (id) => this.state(id)) : [];
    return html`<ha-card>
      ${this.head()}
      <div class="chain" role="list">
        ${worked.layers.map(
          (layer) => html`<button
            role="listitem"
            class="layer ${layer.role === "because" ? "because" : layer.level} ${this._open === layer.index ? "open" : ""}"
            .press=${{ tap: () => this.toggleOpen(layer.index) }}
            title=${layer.name}
          >
            ${this.icon(layer.icon || "mdi:circle-outline")}<span>${layer.name}</span>
          </button>`,
        )}
      </div>
      <div class="note verdict ${worked.start?.level ?? "normal"}">${this._verdict(worked, active)}</div>
      ${
        open
          ? html`<div class="rows">
              ${open.items.map((item) =>
                this.row({ icon: item.icon, level: open.role === "because" ? "normal" : item.level, name: item.system, text: item.message, press: { tap: () => (item.view ? this.page(item.view) : this.details(item.entity)) } }),
              )}
              ${open.items.length ? nothing : this.row({ icon: "mdi:check-circle-outline", name: open.name, text: "Nothing wrong here" })}
              ${
                said.length || open.page
                  ? html`<div class="drawer"><span class="full">${said.map((fact) => fact.text).join(" · ")}</span>${open.page ? this.button(`Open ${open.name}`, { tap: () => this.page(open.page) }) : nothing}</div>`
                  : nothing
              }
            </div>`
          : nothing
      }
    </ha-card>`;
  }

  static styles = [
    ...PackCard.styles,
    css`
      .chain {
        display: grid;
        grid-auto-flow: column;
        grid-auto-columns: minmax(0, 1fr);
        padding: 4px 0;
      }
      .layer {
        position: relative;
        display: grid;
        justify-items: center;
        gap: 4px;
        padding: 6px 2px;
        border: 0;
        border-radius: var(--in);
        background: none;
        color: var(--quiet);
        font: inherit;
        font-size: 0.75rem;
        min-width: 0;
      }
      .layer > span:last-child {
        max-width: 100%;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      /* the line to the next layer */
      .layer:not(:last-child)::after {
        content: "";
        position: absolute;
        top: 23px;
        left: calc(50% + 22px);
        width: calc(100% - 44px);
        height: 2px;
        background: var(--line);
      }
      .layer.open {
        background: var(--cell);
      }
      .layer.warning .icon,
      .layer.alarm .icon {
        background: var(--level);
        color: #fff;
      }
      .layer.warning,
      .layer.alarm {
        color: var(--primary-text-color);
        font-weight: 500;
      }
      .layer.because .icon {
        background: none;
        box-shadow: inset 0 0 0 1.5px var(--cr-warning);
        color: var(--quiet);
      }
      .verdict {
        padding-bottom: 8px;
      }
      .verdict b {
        color: var(--primary-text-color);
        font-weight: 500;
      }
      .verdict.warning b,
      .verdict.alarm b {
        color: var(--level);
      }
      @container (max-width: 520px) {
        .layer > span:last-child {
          font-size: 0.625rem;
        }
        .icon {
          width: 32px;
          height: 32px;
        }
        .layer:not(:last-child)::after {
          top: 21px;
          left: calc(50% + 18px);
          width: calc(100% - 36px);
        }
      }
    `,
  ];
}
