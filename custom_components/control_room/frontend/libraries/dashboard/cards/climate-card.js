// cr-climate: each thermostat in one line of sight: where it is, where it's going, and about when it gets there.
//
//   type: custom:cr-climate
//   title: Comfort
//   entities:
//     - entity: climate.house
//       temperature: sensor.hall_temperature      its history gives "68° in about 25 min"
//       working: binary_sensor.blower             and this one how long it ran today
//       off_by: 3                                 amber when it's 3 degrees off for its mode
//
// The target follows your taps at once and is sent when you stop, and it says so if the thermostat never took it.

import { PackCard, css, html, nothing } from "../kit/card.js";
import { items, nameOf } from "../kit/entities.js";
import { decimal, entity, form, list, row, text } from "../kit/form.js";
import { isOffline, long, number, sentence, silentFor, span } from "../kit/format.js";
import { isWorking } from "../kit/on.js";
import { outlook } from "../models/outlook.js";
import { runs } from "../models/runs.js";

const SETTLE_MS = 1000;
const MODES = { off: ["Off", "mdi:power"], heat: ["Heat", "mdi:fire"], cool: ["Cool", "mdi:snowflake"], heat_cool: ["Auto", "mdi:autorenew"], auto: ["Auto", "mdi:thermostat-auto"], dry: ["Dry", "mdi:water-percent"], fan_only: ["Fan", "mdi:fan"] };
const DOING = { heating: "Heating", cooling: "Cooling", idle: "Idle", off: "Off", drying: "Drying", fan: "Fan only", preheating: "Warming up", defrosting: "Defrosting" };

export class ClimateCard extends PackCard {
  constructor() {
    super();
    this._drafts = new Map(); // entity -> {temperature} | {low, high}
    this._timers = new Map();
  }

  static getStubConfig(hass) {
    return { entities: Object.keys(hass?.states ?? {}).filter((id) => id.startsWith("climate.")).slice(0, 2).map((entity) => ({ entity })) };
  }

  static getConfigForm() {
    return form([
      text("title", "Title"),
      list(
        "entities",
        "Thermostats",
        [
          { ...entity("entity", "Thermostat", { domain: "climate" }), required: true },
          ...row().slice(1),
          entity("temperature", "Room temperature (its history says when the target is reached)", { domain: "sensor" }),
          entity("working", "On while it runs (says how long today)", { domain: ["binary_sensor", "switch"] }),
          decimal("off_by", "Amber when this many degrees off"),
        ],
      ),
    ]);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    for (const timer of this._timers.values()) clearTimeout(timer);
  }

  load() {
    const all = items(this.config.entities);
    const rooms = all.map((item) => item.temperature).filter(Boolean);
    const working = all.map((item) => item.working).filter(Boolean);
    if (rooms.length) this.pull("_series", "history.trend", { entities: rooms, hours: 24 });
    if (working.length) this.pull("_states", "history.states", { entities: working, hours: 24 });
  }

  _set(id, value) {
    this._drafts.set(id, value);
    clearTimeout(this._timers.get(id));
    this._timers.set(
      id,
      setTimeout(async () => {
        await this.send(id, "set", { value: "temperature" in value ? value.temperature : value, doing: "Setting…" });
        if (this._drafts.get(id) === value) this._drafts.delete(id);
        this.requestUpdate();
      }, SETTLE_MS),
    );
    this.requestUpdate();
  }

  _stepper(item, state, key, value, label) {
    const { min_temp: min = 45, max_temp: max = 95, target_temp_step: step = 1 } = state.attributes;
    const name = nameOf(this.hass, item.entity, item.name);
    const change = (way) => {
      const draft = this._drafts.get(item.entity) ?? (key === "temperature" ? { temperature: value } : { low: state.attributes.target_temp_low, high: state.attributes.target_temp_high });
      const next = Math.min(max, Math.max(min, Math.round((Number(draft[key]) + way * step) / step) * step));
      this._set(item.entity, { ...draft, [key]: next });
    };
    return html`<span class="stepper">
      ${this.button("", { tap: () => change(-1) }, { icon: "mdi:minus", label: `${name}: ${label} down`, disabled: value <= min })}
      <span class="target"><small>${label}</small><b>${number(Number(value), this.hass, 1)}°</b></span>
      ${this.button("", { tap: () => change(1) }, { icon: "mdi:plus", label: `${name}: ${label} up`, disabled: value >= max })}
    </span>`;
  }

  _zone(item) {
    const state = this.state(item.entity);
    const name = nameOf(this.hass, item.entity, item.name);
    if (!state || isOffline(state)) {
      return html`<div class="cell zone offline">${this.row({ icon: item.icon || "mdi:thermostat", name, text: state ? silentFor(this.since(state)) : "Doesn't exist", press: { tap: () => this.details(item.entity) } })}</div>`;
    }
    const a = state.attributes;
    const draft = this._drafts.get(item.entity);
    const target = draft?.temperature ?? a.temperature;
    const both = a.target_temp_low !== undefined && a.target_temp_low !== null && target === null;
    const current = a.current_temperature ?? (item.temperature ? Number(this.state(item.temperature)?.state) : undefined);
    const series = this._series?.[item.temperature] ?? [];
    const working = isWorking(state) && state.state !== "off";
    const gap = Number.isFinite(current) && Number.isFinite(target) ? current - target : 0;
    const wrongWay = state.state === "heat" ? -gap : state.state === "cool" ? gap : Math.abs(gap);
    const off = state.state !== "off" && Number(item.off_by) > 0 && wrongWay >= Number(item.off_by);
    const work = this.work(item.entity);
    let doing = DOING[a.hvac_action] ?? (state.state === "off" ? "Off" : sentence(this.hass.formatEntityState?.(state) ?? state.state));
    if (work) doing = work.text;
    else if (off) doing = `${number(Math.abs(gap), this.hass, 1)}° ${gap < 0 ? "below" : "above"} target`;
    else if (working && series.length && Number.isFinite(target)) {
      const next = outlook(series, current, { [gap < 0 ? "high" : "low"]: target }, { window: 1.5, within: 6 });
      if (next.reaches && Math.sign(next.perHour) === Math.sign(target - current)) doing += `, ${number(target, this.hass, 1)}° in about ${span(next.reaches.inMs)}`;
    }
    const history = this._states?.[item.working];
    const ran = history?.length ? runs(history, { on: ["on"], start: Date.now() - 86400000, end: Date.now() }) : null;
    const facts = [a.current_humidity ? `${Math.round(a.current_humidity)}% humidity` : null, ran ? `ran ${long(ran.on)} in the last day` : null].filter(Boolean);
    const level = work?.level === "warning" || off ? "warning" : working ? "on" : "normal";
    return html`<div class="cell zone ${level}">
      <button class="hit" .press=${{ tap: () => this.details(item.entity) }}>
        ${this.icon(item.icon || (a.hvac_action === "cooling" ? "mdi:snowflake" : "mdi:thermostat"), { busy: work?.level === "busy" })}
        <span class="text stack"><b>${name}</b><span class="msg">${[doing, ...facts].join(" · ")}</span></span>
        <span class="big">${Number.isFinite(current) ? `${number(current, this.hass, 1)}°` : "—"}</span>
      </button>
      <div class="work">
        ${
          state.state === "off"
            ? nothing
            : both
              ? html`${this._stepper(item, state, "low", draft?.low ?? a.target_temp_low, "Heat to")}${this._stepper(item, state, "high", draft?.high ?? a.target_temp_high, "Cool to")}`
              : Number.isFinite(target)
                ? this._stepper(item, state, "temperature", target, "Target")
                : nothing
        }
        <span class="modes" role="group" aria-label=${`${name}: mode`}>
          ${(a.hvac_modes ?? []).map((mode) => {
            const [label, icon] = MODES[mode] ?? [sentence(mode), "mdi:thermostat"];
            const chosen = mode === state.state;
            return this.button("", { tap: () => !chosen && this.send(item.entity, "set", { value: { mode }, doing: `Setting ${label.toLowerCase()}…` }) }, { icon, label: chosen ? `${label} (now)` : label, cls: chosen ? "chosen" : "plain" });
          })}
        </span>
      </div>
    </div>`;
  }

  render() {
    if (!this.config || !this.hass) return nothing;
    const all = items(this.config.entities);
    return html`<ha-card>
      ${this.head()}
      ${all.length ? html`<div class="cells" style="--cell-width:330px">${all.map((item) => this._zone(item))}</div>` : this.row({ icon: "mdi:thermostat", name: "No thermostats chosen", text: "Edit this card to add one" })}
    </ha-card>`;
  }

  static styles = [
    ...PackCard.styles,
    css`
      .zone {
        flex-direction: column;
      }
      .zone.on .icon {
        background: color-mix(in srgb, var(--level) 20%, transparent);
        color: var(--level);
      }
      .zone .hit {
        flex: none;
      }
      .work {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 8px 12px;
        padding: 0 10px 10px;
      }
      .stepper {
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }
      .stepper .btn {
        width: 40px;
        min-height: 40px;
        border-radius: 20px;
      }
      .target {
        display: grid;
        justify-items: center;
        min-width: 58px;
        line-height: 1.2;
        font-variant-numeric: tabular-nums;
      }
      .target small {
        color: var(--quiet);
        font-size: 0.6875rem;
      }
      .target b {
        font-weight: 500;
        font-size: 1.0625rem;
      }
      .modes {
        display: inline-flex;
        gap: 2px;
        flex-wrap: wrap;
      }
    `,
  ];
}
