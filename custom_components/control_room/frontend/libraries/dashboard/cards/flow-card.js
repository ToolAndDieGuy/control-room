// cr-flow: something that moves through steps (water through a heater, power into the house), drawn in the order it
// happens, with each step's value and what's moving right now.
//
//   type: custom:cr-flow
//   title: Hot water
//   steps:
//     - { name: Inlet, icon: mdi:water, entity: sensor.inlet }
//     - { name: Burner, icon: mdi:fire, entity: sensor.gas, flows_above: 0, idle: Idle }     blue while above 0
//     - { name: Outlet, entity: sensor.outlet, high_warning: 140 }
//     - { name: Loop, entity: sensor.loop, flows_when: binary_sensor.pump }                  blue while the pump runs
//
// A step that flows is blue, and so is the line that leads on from it; one out of its limits is amber or red.

import { PackCard, css, html, nothing } from "../kit/card.js";
import { items } from "../kit/entities.js";
import { decimal, entity, form, icon, limits, list, text } from "../kit/form.js";
import { isNumeric, isOffline, stateParts, stateText, valueText } from "../kit/format.js";
import { judge, normalRange, stateLevel } from "../kit/levels.js";
import { isOn } from "../kit/on.js";
import { outlook } from "../models/outlook.js";

export class FlowCard extends PackCard {
  static defaults = { steps: [] };

  static getStubConfig(hass) {
    const found = Object.keys(hass?.states ?? {}).filter((id) => id.startsWith("sensor.") && isNumeric(hass.states[id])).slice(0, 3);
    return { title: "Process", steps: found.map((id, i) => ({ name: ["In", "Working", "Out"][i], entity: id })) };
  }

  static getConfigForm() {
    return form([
      text("title", "Title"),
      list("steps", "Steps, in the order it happens", [
        { ...text("name", "Name"), required: true },
        entity("entity", "Its value"),
        icon("icon", "Icon"),
        entity("flows_when", "Moving while this is on"),
        decimal("flows_above", "Or while its value is above"),
        text("idle", "Say this when it isn't moving"),
        ...limits,
      ]),
    ]);
  }

  load() {
    const ids = items(this.config.steps)
      .map((step) => step.entity)
      .filter((id) => id && isNumeric(this.hass.states[id]));
    if (ids.length) this.pull("_series", "history.trend", { entities: ids, hours: 6 });
  }

  _step(step) {
    const state = step.entity ? this.state(step.entity) : null;
    const offline = Boolean(step.entity) && isOffline(state);
    const value = isNumeric(state) ? Number(state.state) : NaN;
    const gauged = step.flows_when || (step.flows_above !== undefined && step.flows_above !== "");
    const flows = step.flows_when ? isOn(this.state(step.flows_when)) : gauged ? value > Number(step.flows_above) : false;
    const judged = Number.isFinite(value) ? judge(value, step) : { level: state ? stateLevel(state).level : "normal", side: null };
    const resting = gauged && !flows && Boolean(step.idle);
    const way = Number.isFinite(value) && !resting ? outlook(this._series?.[step.entity] ?? [], value).direction : "steady";
    const parts = !state ? { value: flows ? "Moving" : (step.idle ?? "Idle"), unit: "" } : resting ? { value: step.idle, unit: "" } : offline ? { value: "—", unit: "" } : stateParts(this.hass, state);
    const range = normalRange(step);
    return { step, state, flows, offline, level: offline ? "warning" : judged.level, way, parts, why: offline ? "Not reporting" : judged.side ? `normal ${judged.side === "high" ? "up to" : "from"} ${valueText(this.hass, state, range[judged.side === "high" ? 1 : 0])}` : "" };
  }

  render() {
    if (!this.config || !this.hass) return nothing;
    const steps = items(this.config.steps).map((step) => this._step(step));
    if (!steps.length) return this.quiet("mdi:arrow-right-thin", "No steps yet", "Edit this card to add them in order");
    const arrows = { rising: "mdi:arrow-top-right-thin", falling: "mdi:arrow-bottom-right-thin" };
    return html`<ha-card>
      ${this.head()}
      <div class="flow">
        ${steps.map(
          ({ step, state, flows, level, way, parts, why }) => html`<button
            class="step ${level !== "normal" ? level : flows ? "on" : "normal"} ${flows ? "flows" : ""}"
            title=${state ? `${step.name}: ${stateText(this.hass, state)}` : step.name}
            .press=${{ tap: () => this.details(step.entity ?? step.flows_when) }}
          >
            ${this.icon(step.icon, { state })}
            <span class="name">${step.name}</span>
            <span class="value">${parts.value}${parts.unit ? html`<small>${parts.unit}</small>` : nothing}${arrows[way] ? html`<ha-icon .icon=${arrows[way]}></ha-icon>` : nothing}</span>
            ${why ? html`<span class="why">${why}</span>` : nothing}
          </button>`,
        )}
      </div>
    </ha-card>`;
  }

  static styles = [
    ...PackCard.styles,
    css`
      .flow {
        display: grid;
        grid-auto-flow: column;
        grid-auto-columns: minmax(0, 1fr);
      }
      .step {
        position: relative;
        display: grid;
        justify-items: center;
        align-content: start;
        gap: 2px;
        padding: 6px 2px 8px;
        border: 0;
        border-radius: var(--in);
        background: none;
        color: var(--primary-text-color);
        font: inherit;
        min-width: 0;
      }
      .step.on .icon,
      .step.warning .icon,
      .step.alarm .icon {
        background: var(--level);
        color: #fff;
      }
      .step:not(:last-child)::after {
        content: "";
        position: absolute;
        top: 23px;
        left: calc(50% + 24px);
        width: calc(100% - 48px);
        height: 2px;
        border-radius: 1px;
        background: var(--line);
      }
      .step.flows:not(:last-child)::after {
        background: var(--cr-advisory);
      }
      .name {
        color: var(--quiet);
        font-size: 0.75rem;
        max-width: 100%;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .value {
        font-size: 1rem;
        font-weight: 500;
        --mdc-icon-size: 15px;
      }
      .value ha-icon {
        color: var(--quiet);
      }
      .why {
        font-size: 0.6875rem;
        color: var(--level);
        text-align: center;
      }
      @container (max-width: 420px) {
        .value {
          font-size: 0.8125rem;
        }
      }
    `,
  ];
}
