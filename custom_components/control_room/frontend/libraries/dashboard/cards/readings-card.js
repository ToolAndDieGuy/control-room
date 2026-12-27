// cr-readings: what's measured, against what's normal. A number alone doesn't say whether it's fine; here each one
// carries its limits, its last day, and, when it's heading for a limit, about when it gets there.
//
//   type: custom:cr-readings
//   title: Air
//   layout: cells                       with a little graph each; or list: one line each; or range: on its normal range
//   fold_normal: true                   only what's out of range or heading there; the rest folded ("12 normal")
//   entities:
//     - entity: sensor.co2
//       high: 1000                      normal up to 1000: blue above it, amber from 1500, red from 2500
//       high_warning: 1500
//       high_alarm: 2500
//     - entity: sensor.bassinet
//       states: [{ state: baseline, text: Running, level: advisory }, { state: timeout, level: alarm }]
//     - { entity: sensor.leak, quiet_after: 360 }      says so when nothing new came for six hours
//   include: [{ device_class: humidity }]              and what these rules find

import { PackCard, css, html, nothing } from "../kit/card.js";
import { gaugeBar, sparkline } from "../kit/draw.js";
import { isAway, listed, nameOf, shortName } from "../kit/entities.js";
import { LEVEL_OPTIONS, choose, count, exclude, form, include, limits, list, row, text, yes } from "../kit/form.js";
import { ago, ahead, isNumeric, isOffline, isTime, partsBeside, rangeText, span, stateParts, stateText, valueText } from "../kit/format.js";
import { hasLimits, judge, normalRange, rank, stateLevel } from "../kit/levels.js";
import { lowHigh, outlook } from "../models/outlook.js";

const LONG = 24; // letters that fit at the end of a line

export class ReadingsCard extends PackCard {
  static properties = { ...PackCard.properties, _all: { state: true } };
  static defaults = { layout: "cells", hours: 24, graph: true };

  static getStubConfig(hass) {
    const found = Object.keys(hass?.states ?? {}).filter((id) => id.startsWith("sensor.") && isNumeric(hass.states[id]) && hass.states[id].attributes.unit_of_measurement);
    return { entities: found.slice(0, 4).map((entity) => ({ entity })) };
  }

  static getConfigForm() {
    return form(
      [
        text("title", "Title"),
        choose("layout", "Shown as", [
          ["cells", "Cells with a little graph"],
          ["list", "One line each"],
          ["range", "On their normal range"],
        ]),
        list(
          "entities",
          "Readings",
          row(
            ...limits,
            list("states", "What its states mean", [
              { ...text("state", "State"), required: true },
              text("text", "Say instead"),
              choose("level", "Colour", LEVEL_OPTIONS),
            ]),
            count("quiet_after", "Say so when nothing new came for", { max: 100000, unit: "min" }),
          ),
        ),
        include(),
        exclude(),
        yes("fold_normal", "Only show what isn't normal"),
        count("columns", "Cells in a row (0: as many as fit)", { max: 8 }),
        yes("graph", "With a little graph of each"),
        count("hours", "Graph covers", { min: 1, max: 240, unit: "h" }),
      ],
      { entities: "Give a reading its normal limits and it colours itself, and says when it's heading out of them." },
    );
  }

  get _items() {
    return listed(this.hass, this.config).filter((item) => !isAway(this.hass, item.entity));
  }

  load() {
    const ids = this._items.map((item) => item.entity).filter((id) => isNumeric(this.hass.states[id]));
    if (ids.length) this.pull("_series", "history.trend", { entities: ids, hours: this.config.hours });
  }

  /** Everything said about one reading. */
  _read(item) {
    const state = this.state(item.entity);
    const out = {
      item,
      state,
      name: item.name || (item.found && this.config.title ? shortName(nameOf(this.hass, item.entity), this.config.title) : nameOf(this.hass, item.entity)),
      level: "normal",
      said: "",
      series: null,
      heading: false,
    };
    if (!state || isOffline(state)) {
      return { ...out, offline: true, parts: { value: "—", unit: "" }, said: state?.state === "unknown" ? "No value yet" : this.silence(state) };
    }
    const still = Number(item.quiet_after) > 0 && Date.now() - Date.parse(state.last_updated ?? state.last_changed) > item.quiet_after * 60000;
    if (still) Object.assign(out, { level: "warning", said: `Nothing new for ${span(Date.now() - Date.parse(state.last_updated ?? state.last_changed))}` });
    if (isNumeric(state)) {
      const value = Number(state.state);
      const known = this._series?.[item.entity] ?? [];
      const series = known.length ? [...known, [Date.now(), value]] : known;
      const judged = judge(value, item);
      const next = outlook(series, value, item);
      const day = lowHigh(series);
      Object.assign(out, { value, series, judged, day, parts: stateParts(this.hass, state), direction: next.direction });
      if (still) return out;
      out.level = judged.level;
      if (judged.level !== "normal") {
        const [low, high] = normalRange(item);
        out.said = judged.side === "high" ? `High, normal up to ${valueText(this.hass, state, high)}` : `Low, normal from ${valueText(this.hass, state, low)}`;
      } else if (next.reaches) {
        out.heading = true;
        out.said = `${valueText(this.hass, state, next.reaches.at)} in about ${span(next.reaches.inMs)}`;
      } else if (day && day.high > day.low) {
        out.said = rangeText(this.hass, state, day.low, day.high);
        out.parts = partsBeside(this.hass, state, day.low, day.high);
      }
      return out;
    }
    const meant = stateLevel(state, item.states);
    if (!still) out.level = meant.level;
    if (isTime(state)) {
      const at = Date.parse(state.state);
      return { ...out, parts: { value: at > Date.now() ? ahead(at) : ago(at), unit: "" }, said: out.said || stateText(this.hass, state) };
    }
    return { ...out, parts: { value: meant.text || stateText(this.hass, state), unit: "" }, said: out.said || `for ${this.forHow(state).replace("now", "under a minute")}`, words: true };
  }

  _press(read) {
    return { tap: () => this.details(read.item.entity) };
  }

  _arrow(read) {
    const icon = { rising: "mdi:arrow-top-right-thin", falling: "mdi:arrow-bottom-right-thin" }[read.direction];
    return icon ? html`<ha-icon class="way" .icon=${icon} title=${read.direction}></ha-icon>` : nothing;
  }

  _value(read) {
    return html`<span class="value ${read.words ? "" : "big"}">${read.parts.value}<span class="tail">${read.parts.unit ? html`<small>${read.parts.unit}</small>` : nothing}${this._arrow(read)}</span></span>`;
  }

  _cell(read) {
    const graph = this.config.graph && read.series?.length > 1;
    return html`<div class="cell reading ${read.level} ${read.offline ? "offline" : ""} ${read.heading ? "heading" : ""}">
      <button class="hit" .press=${this._press(read)}>
        <span class="top">${this.icon(read.item.icon, { state: read.state })}<span class="text stack"><b>${read.name}</b>${this._value(read)}</span></span>
        <span class="msg">${read.said}</span>
        ${graph ? sparkline(read.series, { range: normalRange(read.item), level: read.level, hours: this.config.hours }) : nothing}
      </button>
    </div>`;
  }

  _line(read) {
    const sentence = read.words && !read.offline && String(read.parts.value).length > LONG;
    if (sentence) return this.row({ icon: read.item.icon, state: read.state, level: read.level, name: read.name, text: html`<span class="says">${read.parts.value}</span> ${read.said}`, press: this._press(read) });
    return this.row({
      icon: read.item.icon,
      state: read.state,
      level: read.level,
      offline: read.offline,
      name: read.name,
      text: html`<span class=${read.heading ? "heads" : ""}>${read.said}</span>`,
      end: html`${this.config.graph && read.series?.length > 1 ? html`<span class="mini">${sparkline(read.series, { range: normalRange(read.item), level: read.level, hours: this.config.hours })}</span>` : nothing}${this._value({ ...read, words: true })}`,
      press: this._press(read),
    });
  }

  _range(read) {
    if (read.value === undefined) return this._line(read);
    const [low, high] = normalRange(read.item);
    const ends = [read.day?.low, read.day?.high, read.value, low, high, read.item.low_alarm, read.item.high_alarm].map(Number).filter(Number.isFinite);
    const lo = Number.isFinite(Number(read.item.min ?? NaN)) ? Number(read.item.min) : Math.min(...ends);
    const hi = Number.isFinite(Number(read.item.max ?? NaN)) ? Number(read.item.max) : Math.max(...ends);
    const room = read.item.min === undefined ? (hi - lo) * 0.08 : 0;
    return html`<div class="row ranged ${read.level}">
      <button class="hit" .press=${this._press(read)}>
        <span class="line"><span class="text"><b>${read.name}</b> <span class="msg ${read.heading ? "heads" : ""}">${read.said}</span></span>${this._value({ ...read, words: true })}</span>
        ${gaugeBar(read.value, { min: lo - room, max: hi + room, range: [low, high], low: read.day?.low ?? null, high: read.day?.high ?? null })}
      </button>
    </div>`;
  }

  render() {
    if (!this.config || !this.hass) return nothing;
    const all = this._items.map((item) => this._read(item));
    const odd = all.filter((read) => read.offline || read.heading || rank(read.level) > 0);
    const fold = this.config.fold_normal && !this._all;
    const shown = fold ? odd : all;
    const wrong = all.filter((read) => rank(read.level) > 0);
    const side = all.some((read) => hasLimits(read.item)) || wrong.length ? (wrong.length ? this.counts([{ level: wrong.map((r) => r.level).sort((a, b) => rank(b) - rank(a))[0], text: `${wrong.length} not normal` }]) : "All normal") : nothing;
    const draw = { list: (r) => this._line(r), range: (r) => this._range(r) }[this.config.layout];
    const width = this.config.columns ? `--cell-width:calc(${100 / this.config.columns}% - 6px)` : "";
    const rest = all.length - odd.length;
    return html`<ha-card>
      ${this.config.title ? this.head({ side }) : nothing}
      ${all.length ? nothing : this.row({ icon: "mdi:gauge-empty", name: "No readings chosen", text: "Edit this card to add some" })}
      ${
        fold && !odd.length && all.length
          ? this.row({ icon: "mdi:check-circle-outline", name: "All normal", text: `${all.length} readings` })
          : draw
            ? html`<div class="rows">${shown.map(draw)}</div>`
            : html`<div class="cells" style=${width}>${shown.map((read) => this._cell(read))}</div>`
      }
      ${
        this.config.fold_normal && rest
          ? html`<button class="more" aria-expanded=${this._all ? "true" : "false"} .press=${{ tap: () => (this._all = !this._all) }}>${this._all ? "Show less" : `${rest} normal · show`}</button>`
          : nothing
      }
    </ha-card>`;
  }

  static styles = [
    ...PackCard.styles,
    css`
      .reading .hit {
        display: flex;
        flex-direction: column;
        align-items: stretch;
        gap: 4px;
        padding: 10px;
      }
      .top {
        display: flex;
        align-items: center;
        gap: 10px;
      }
      .top b {
        color: var(--quiet);
        font-weight: 400;
        font-size: 0.8125rem;
      }
      .reading.warning b,
      .reading.alarm b {
        color: var(--primary-text-color);
      }
      .reading .value {
        display: block;
        white-space: normal;
        overflow-wrap: anywhere;
      }
      .says {
        color: var(--primary-text-color);
        margin-inline-end: 6px;
      }
      .tail {
        display: inline-block; /* a long unit goes to the next line whole */
        white-space: nowrap;
      }
      .reading .value:not(.big) {
        font-weight: 500;
      }
      .reading > .hit > .msg {
        font-size: 0.75rem;
        min-height: 1.35em;
      }
      .reading .spark {
        margin-top: auto;
      }
      .way {
        --mdc-icon-size: 16px;
        color: var(--quiet);
        margin-inline-start: 2px;
        vertical-align: baseline;
      }
      .heading .msg,
      .heads {
        color: var(--cr-advisory);
      }
      .mini {
        flex: none;
        width: 88px;
      }
      .row .value {
        min-width: 64px;
        text-align: end;
      }
      .ranged .hit {
        display: block;
        padding: 8px 12px;
      }
      .line {
        display: flex;
        gap: 12px;
        align-items: baseline;
      }
      @container (max-width: 420px) {
        .mini {
          width: 56px;
        }
      }
    `,
  ];
}
