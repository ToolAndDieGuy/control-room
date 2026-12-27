// cr-runtime: when things ran: every start and stop as a bar over the day, with how often and how long in words.
//
//   type: custom:cr-runtime
//   title: Pumps
//   hours: 24                         with buttons for a day and a week
//   entities:
//     - binary_sensor.pump
//     - { entity: input_select.mode, counts: [Charging, Heating] }       the states that count as running
//     - { entity: sensor.gateway, states: [{ state: offline, level: warning }] }      and what others mean

import { PackCard, css, html, nothing } from "../kit/card.js";
import { timeTicks } from "../kit/chart.js";
import { strip } from "../kit/draw.js";
import { isAway, listed, nameOf } from "../kit/entities.js";
import { LEVEL_OPTIONS, choose, form, include, list, row, text } from "../kit/form.js";
import { HOUR, long, plural, stateText, when } from "../kit/format.js";
import { rank } from "../kit/levels.js";
import { isOn } from "../kit/on.js";
import { runs, stretches } from "../models/runs.js";

const RANGES = [
  [24, "24 h"],
  [168, "7 days"],
];

export class RuntimeCard extends PackCard {
  static properties = { ...PackCard.properties, _hours: { state: true } };
  static defaults = { hours: 24 };

  static getStubConfig(hass) {
    const found = Object.keys(hass?.states ?? {}).filter((id) => /^(binary_sensor|switch)\./.test(id) && ["running", "plug", "power", "motion"].includes(hass.states[id].attributes.device_class));
    return { title: "When it ran", entities: found.slice(0, 3).map((entity) => ({ entity })) };
  }

  static getConfigForm() {
    return form([
      text("title", "Title"),
      list(
        "entities",
        "What to follow",
        row(
          text("counts", "Counts as running when it says (empty: on)"),
          list("states", "Colour these states", [{ ...text("state", "State"), required: true }, choose("level", "Colour", LEVEL_OPTIONS)]),
        ),
      ),
      include(),
      choose("hours", "Starts with", RANGES),
    ]);
  }

  setConfig(config) {
    super.setConfig(config);
    this._hours = Number(this.config.hours) || 24;
  }

  get _items() {
    return listed(this.hass, this.config).filter((item) => !isAway(this.hass, item.entity));
  }

  load() {
    const ids = this._items.map((item) => item.entity);
    if (ids.length) this.pull(`_h${this._hours}`, "history.states", { entities: ids, hours: this._hours });
  }

  _counts(item, state) {
    if (item.counts) return (Array.isArray(item.counts) ? item.counts : String(item.counts).split(",")).map((s) => String(s).trim());
    const domain = item.entity.split(".")[0];
    return { cover: ["open", "opening", "closing"], lock: ["unlocked", "jammed"], media_player: ["playing", "on"], climate: ["heat", "cool", "heat_cool", "auto"], person: ["home"] }[domain] ?? (isOn(state) && !["on", "off"].includes(state?.state) ? [state.state] : ["on"]);
  }

  _line(item, from, now) {
    const state = this.state(item.entity);
    const history = this[`_h${this._hours}`]?.[item.entity];
    const name = nameOf(this.hass, item.entity, item.name);
    const wanted = this._counts(item, state);
    const mean = new Map((item.states ?? []).map((r) => [String(r.state), r.level]));
    const told = history ? runs(history, { on: wanted, start: from, end: now }) : null;
    const parts = history
      ? stretches(history, from, now)
          .map((part) => {
            const level = mean.get(part.state);
            const cls = ["unavailable", "unknown"].includes(part.state) ? "gone" : level && rank(level) > 1 ? level : wanted.includes(part.state) ? "running" : level === "advisory" ? "running" : "";
            return { ...part, cls, title: `${stateText(this.hass, { ...state, state: part.state })}, ${long(part.to - part.from)}, from ${when(part.from, this.hass)}` };
          })
          .filter((part) => part.cls)
      : [];
    const words = !told
      ? "Loading…"
      : told.runs
        ? `${plural(told.runs, "time")}, ${long(told.on)} in all (${told.share < 0.01 ? "under 1" : Math.round(told.share * 100)}%), ${told.last.going ? `${stateText(this.hass, state).toLowerCase()} now` : `last ${when(told.last.to, this.hass)}`}`
        : "Not once";
    return html`<button class="run" .press=${{ tap: () => this.details(item.entity) }}>
      <span class="line"><b>${name}</b><span class="msg">${words}</span></span>
      ${strip(parts, from, now)}
    </button>`;
  }

  render() {
    if (!this.config || !this.hass) return nothing;
    const all = this._items;
    if (!all.length) return this.quiet("mdi:chart-timeline", "Nothing to follow yet", "Edit this card to add something that goes on and off");
    const now = Date.now();
    const from = now - this._hours * HOUR;
    return html`<ha-card>
      ${this.head({
        side: html`<span class="ranges">${RANGES.map(([hours, label]) => html`<button class="range ${hours === this._hours ? "chosen" : ""}" aria-pressed=${hours === this._hours ? "true" : "false"} .press=${{ tap: () => ((this._hours = hours), this.load()) }}>${label}</button>`)}</span>`,
      })}
      <div class="rows">${all.map((item) => this._line(item, from, now))}</div>
      <div class="axis">${timeTicks(from, now, 520, this.hass).map(({ t, text: label }) => {
        const share = ((t - from) / (now - from)) * 100;
        return html`<span style="left:${share}%;transform:translateX(${share > 95 ? "-100%" : share < 4 ? "0" : "-50%"})">${label}</span>`;
      })}</div>
    </ha-card>`;
  }

  static styles = [
    ...PackCard.styles,
    css`
      .run {
        display: block;
        width: 100%;
        padding: 6px 8px;
        border: 0;
        border-radius: var(--in);
        background: none;
        color: var(--primary-text-color);
        font: inherit;
        font-size: 0.875rem;
        text-align: start;
      }
      .line {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        gap: 0 12px;
        margin-bottom: 4px;
      }
      .line b {
        font-weight: 500;
      }
      .line .msg {
        font-size: 0.8125rem;
        font-variant-numeric: tabular-nums;
      }
      .axis {
        position: relative;
        height: 18px;
        margin: 0 8px;
        font-size: 0.6875rem;
        color: var(--quiet);
        overflow: hidden;
      }
      .axis span {
        position: absolute;
        white-space: nowrap;
      }
      .ranges {
        display: inline-flex;
        gap: 2px;
      }
      .range {
        min-height: 32px;
        padding: 2px 10px;
        border: 0;
        border-radius: 16px;
        background: none;
        color: var(--quiet);
        font: inherit;
        font-size: 0.75rem;
      }
      .range.chosen {
        background: color-mix(in srgb, var(--primary-text-color) 12%, transparent);
        color: var(--primary-text-color);
      }
      @media (hover: hover) {
        .run:hover {
          background: var(--cell);
        }
      }
    `,
  ];
}
