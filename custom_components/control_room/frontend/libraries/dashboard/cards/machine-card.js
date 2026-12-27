// cr-machine: a machine that runs and rests, watched the way you'd watch it: is it running, for how long, how often,
// and is that what it usually does? It learns "usual" from Home Assistant's own history of the week before.
//
//   type: custom:cr-machine
//   title: Freezers
//   entities:
//     - entity: binary_sensor.freezer_running         on while it runs (or a power sensor, with runs_above: 10)
//       name: Freezer
//       temperature: sensor.freezer_temperature       with limits: high_warning, high_alarm, ...
//       high_warning: 10
//       high_alarm: 20
//       power: switch.freezer_plug                    amber when this isn't on
//       alarm: input_boolean.freezer_alarm            red while on, with a button that acknowledges it
//       reason: input_text.freezer_reason             said beside the alarm
//       pause: input_boolean.freezer_maintenance      a switch for working on it
//       longest_run: 720                              amber when it has run longer than this (minutes)
//       longest_rest: 360                             amber when it hasn't run for this long

import { PackCard, css, html, nothing } from "../kit/card.js";
import { sparkline, strip } from "../kit/draw.js";
import { changedAt, heldSince, domainOf, isAway, items, nameOf } from "../kit/entities.js";
import { count, decimal, entity, form, limits, list, row, text } from "../kit/form.js";
import { clock, isNumeric, isOffline, long, plural, silentFor, stateParts, stateText, valueText } from "../kit/format.js";
import { judge, normalRange, rank, worst } from "../kit/levels.js";
import { isOn } from "../kit/on.js";
import { againstUsual, stretches } from "../models/runs.js";

const DAY = 86400000;
const percent = (share) => `${Math.round(share * 100)}%`;

export class MachineCard extends PackCard {
  static getStubConfig(hass) {
    const found = Object.keys(hass?.states ?? {}).filter((id) => id.startsWith("binary_sensor.") && hass.states[id].attributes.device_class === "running");
    return { entities: found.slice(0, 1).map((entity) => ({ entity })) };
  }

  static getConfigForm() {
    return form([
      text("title", "Title"),
      list(
        "entities",
        "Machines",
        row(
          decimal("runs_above", "For a power sensor: it's running above"),
          entity("temperature", "Its temperature (or another reading)", { domain: "sensor" }),
          ...limits,
          entity("power", "Its plug: should be on", { domain: ["switch", "input_boolean"] }),
          entity("alarm", "Its alarm: on means trouble", { domain: ["input_boolean", "binary_sensor", "switch"] }),
          entity("reason", "What the alarm is about", { domain: ["input_text", "sensor", "text"] }),
          entity("pause", "Maintenance switch", { domain: ["input_boolean", "switch"] }),
          count("longest_run", "Amber when it runs longer than", { max: 10080, unit: "min" }),
          count("longest_rest", "Amber when it rests longer than", { max: 10080, unit: "min" }),
        ),
      ),
    ]);
  }

  get _items() {
    return items(this.config.entities).filter((item) => !isAway(this.hass, item.entity));
  }

  load() {
    const all = this._items;
    const numbers = all.filter((item) => isNumeric(this.hass.states[item.entity]));
    const words = all.filter((item) => !numbers.includes(item)).map((item) => item.entity);
    if (words.length) this.pull("_states", "history.states", { entities: words, hours: 24 * 8 });
    if (numbers.length) this.pull("_watts", "history.trend", { entities: numbers.map((item) => item.entity), hours: 48, points: 600 });
    const temps = all.map((item) => item.temperature).filter(Boolean);
    if (temps.length) this.pull("_temps", "history.trend", { entities: temps, hours: 24 });
  }

  /** Its on and off over time; a power sensor's from its readings. */
  _past(item) {
    if (this._states?.[item.entity]) return this._states[item.entity];
    const above = Number(item.runs_above) || 5;
    return (this._watts?.[item.entity] ?? []).map(([t, v]) => ({ t, s: v > above ? "on" : "off" }));
  }

  _machine(item) {
    const state = this.state(item.entity);
    const name = nameOf(this.hass, item.entity, item.name);
    const now = Date.now();
    const offline = !state || isOffline(state);
    const metered = isNumeric(state);
    const running = !offline && (metered ? Number(state.state) > (Number(item.runs_above) || 5) : isOn(state));
    const past = this._past(item);
    const judged = past.length ? againstUsual(past, { now }) : null;
    const since = heldSince(past, metered ? (running ? "on" : "off") : state?.state, metered ? NaN : changedAt(state));
    const lasted = now - since;

    const temp = item.temperature ? this.state(item.temperature) : null;
    const reading = temp && isNumeric(temp) ? judge(Number(temp.state), item) : { level: temp && isOffline(temp) ? "advisory" : "normal" };
    const plug = item.power ? this.state(item.power) : null;
    const alarm = item.alarm ? this.state(item.alarm) : null;
    const alarmed = alarm?.state === "on";
    const paused = item.pause ? isOn(this.state(item.pause)) : false;
    const why = [];
    const tell = (level, words) => why.push({ level, words });
    if (alarmed) {
      const reason = item.reason ? this.state(item.reason)?.state : "";
      tell("alarm", reason && !["unknown", "unavailable", ""].includes(reason) ? reason : "Its alarm is on");
    }
    if (offline) tell("warning", state ? silentFor(since) : "Not reporting");
    if (plug && !isOn(plug)) tell("warning", isOffline(plug) ? "Its plug isn't reporting" : "Its plug is off");
    if (temp && reading.level !== "normal") tell(reading.level, isOffline(temp) ? "Its thermometer isn't reporting" : `${stateText(this.hass, temp)}, normal ${reading.side === "high" ? "up to" : "from"} ${valueText(this.hass, temp, normalRange(item)[reading.side === "high" ? 1 : 0])}`);
    if (running && Number(item.longest_run) > 0 && lasted > item.longest_run * 60000) tell("warning", `Running for ${long(lasted)} without a rest`);
    if (!running && !offline && Number(item.longest_rest) > 0 && lasted > item.longest_rest * 60000) tell("warning", `Hasn't run for ${long(lasted)}`);
    if (judged?.odd && !why.length) tell("advisory", `Runs ${judged.odd} than usual: ${percent(judged.now.share)} of the day, usually ${percent(judged.usual.share)}`);
    why.sort((a, b) => rank(b.level) - rank(a.level));
    const level = paused ? "advisory" : worst(why.map((w) => w.level));

    const start = now - DAY;
    const parts = stretches(past, start, now).map((part) => ({
      ...part,
      cls: part.state === "on" ? "running" : ["unavailable", "unknown"].includes(part.state) ? "gone" : "",
      title: `${part.state === "on" ? "Ran" : "Rested"} ${long(part.to - part.from)}, ${clock(part.from, this.hass)}`,
    }));
    const work = item.alarm ? this.work(item.alarm) : null;
    const series = temp ? (this._temps?.[item.temperature] ?? []) : [];
    const figures = temp && !isOffline(temp) ? stateParts(this.hass, temp) : metered ? stateParts(this.hass, state) : null;
    return html`<div class="cell machine ${level} ${offline ? "offline" : ""}">
      <button class="hit" .press=${{ tap: () => this.details(item.entity) }}>
        ${this.icon(item.icon || "mdi:cog-outline", {})}
        <span class="text stack"
          ><b>${name}</b
          ><span class="msg">${paused ? "Maintenance: not watched" : offline ? "" : `${running ? "Running" : "Resting"}${Number.isFinite(lasted) ? ` for ${long(lasted)}` : ""}`}</span></span
        >
        ${series.length > 1 ? html`<span class="mini">${sparkline(series, { range: normalRange(item), level: reading.level })}</span>` : nothing}
        ${figures ? html`<span class="value big">${figures.value}<small>${figures.unit}</small></span>` : nothing}
      </button>
      ${why.slice(0, 2).map((w) => html`<div class="why ${w.level}">${w.words}</div>`)}
      ${
        past.length
          ? html`<div class="day">
              ${strip(parts.filter((part) => part.cls), start, now)}
              <span class="note">${plural(judged.now.runs, "run")} in the last day, on ${percent(judged.now.share)}${judged.usual ? html` <span>(usually ${percent(judged.usual.share)}${judged.usual.runs >= 1 ? `, ${plural(Math.round(judged.usual.runs), "run")}` : ""})</span>` : nothing}</span>
            </div>`
          : nothing
      }
      ${
        alarmed || item.pause
          ? html`<div class="acts">
              ${alarmed && ["input_boolean", "switch"].includes(domainOf(item.alarm)) ? this.button(work ? work.text : "Acknowledge", { tap: () => this.send(item.alarm, "off", { doing: "Acknowledging…" }) }, { icon: "mdi:check", cls: "act", disabled: work?.level === "busy" }) : nothing}
              ${item.pause ? this.button(paused ? "End maintenance" : "Maintenance", { tap: () => this.send(item.pause, "toggle") }, { icon: "mdi:wrench-outline", cls: paused ? "chosen" : "plain" }) : nothing}
            </div>`
          : nothing
      }
    </div>`;
  }

  render() {
    if (!this.config || !this.hass) return nothing;
    const all = this._items;
    return html`<ha-card>
      ${this.head()}
      ${all.length ? html`<div class="cells" style="--cell-width:340px">${all.map((item) => this._machine(item))}</div>` : this.row({ icon: "mdi:cog-outline", name: "No machines chosen", text: "Edit this card to add one" })}
    </ha-card>`;
  }

  static styles = [
    ...PackCard.styles,
    css`
      .machine {
        flex-direction: column;
        align-items: stretch;
        padding-bottom: 8px;
      }
      .machine .hit {
        flex: none;
      }
      .mini {
        flex: none;
        width: 72px;
      }
      .why {
        padding: 0 10px 6px 54px;
        font-size: 0.8125rem;
        font-weight: 500;
        color: var(--level);
      }
      .machine.warning .why,
      .machine.alarm .why {
        color: var(--primary-text-color);
      }
      .day {
        padding: 0 10px;
      }
      .day .note {
        padding: 4px 0 0;
        font-size: 0.75rem;
        display: block;
      }
      .machine .acts {
        padding: 8px 10px 2px;
      }
    `,
  ];
}
