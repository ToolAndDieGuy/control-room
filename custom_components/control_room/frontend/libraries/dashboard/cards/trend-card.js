// cr-trend: how things went, with what's normal drawn in and the day before to hold it against.
//
//   type: custom:cr-trend
//   title: Living room air
//   hours: 24                      buttons for 6 hours, a day, a week and a month
//   compare: true                  starts with the period before drawn behind it
//   show: lines                    or bars: how much each day (a meter that counts up)
//   days: 14                       for bars
//   price: sensor.kwh_price        for bars: what it costs, an entity or a number for each unit
//   figure: min                    for bars: each day's lowest (what a house always uses), or mean, or max; also per entity
//   entities:
//     - { entity: sensor.co2, name: CO₂, high: 1000, high_warning: 1500 }       its limits are drawn
//     - sensor.bedroom_temperature
//   shade: { entity: binary_sensor.fan, name: Fan on }                          grey behind the lines while it's on
//
// Readings with different units never share a scale: each unit gets its own chart, one under the other, over the same
// hours. Numbers for every line (now, lowest, highest, average) stand below, so nothing needs a pointer to be read.

import { PackCard, css, html, nothing, svg } from "../kit/card.js";
import { nearest, niceRange, niceTicks, pieces, tickDecimals, timeTicks } from "../kit/chart.js";
import { isAway, items, listed, nameOf } from "../kit/entities.js";
import { choose, count, entity, form, include, limits, list, one, row, text, yes } from "../kit/form.js";
import { DAY, HOUR, clock, date, dayStart, isNumeric, money, number, plainNumber, valueText, weekday } from "../kit/format.js";
import { LIMIT_KEYS, normalRange } from "../kit/levels.js";
import { month } from "../models/month.js";
import { stretches } from "../models/runs.js";

const RANGES = [
  [6, "6 h"],
  [24, "24 h"],
  [168, "7 days"],
  [720, "30 days"],
];
const MOST = 6; // lines with a colour of their own in one chart; the rest are drawn quietly
const LEFT = 44;
const TOP = 16;
const BOTTOM = 20;
const LIMIT_WORDS = { low_alarm: "Alarm", low_warning: "Warning", low: "Low", high: "High", high_warning: "Warning", high_alarm: "Alarm" };

const FIGURES = [
  ["", "What a meter counted that day, or the highest"],
  ["min", "The day's lowest"],
  ["mean", "The day's average"],
  ["max", "The day's highest"],
];

export class TrendCard extends PackCard {
  static properties = { ...PackCard.properties, _hours: { state: true }, _at: { state: true }, _against: { state: true }, _width: { state: true } };
  static defaults = { hours: 24, show: "lines", days: 14, height: 150 };

  static getStubConfig(hass) {
    const found = Object.keys(hass?.states ?? {}).filter((id) => id.startsWith("sensor.") && isNumeric(hass.states[id]) && hass.states[id].attributes.state_class === "measurement");
    return { title: "Trend", entities: found.slice(0, 2).map((id) => ({ entity: id })) };
  }

  static getConfigForm() {
    return form(
      [
        text("title", "Title"),
        choose("show", "Shows", [
          ["lines", "How it went (lines)"],
          ["bars", "How much each day (bars)"],
        ]),
        list("entities", "Readings", row(...limits, choose("figure", "Each bar is", FIGURES.slice(1)))),
        include(),
        choose("hours", "Starts with", RANGES.map(([h, label]) => [h, label])),
        count("days", "Days of bars", { min: 3, max: 60 }),
        choose("figure", "Each bar is", FIGURES),
        entity("price", "Price of a unit, for bars", { domain: ["sensor", "input_number", "number"] }),
        yes("compare", "Start with the period before behind it"),
        one("shade", "Grey behind while this is on", [{ ...entity("entity", "Entity", { domain: ["binary_sensor", "switch", "input_boolean", "light", "fan"] }), required: true }, text("name", "Name")]),
        count("height", "Height of each chart", { min: 80, max: 400, unit: "px" }),
      ],
      { entities: "Readings with different units get a chart each, over the same hours." },
    );
  }

  setConfig(config) {
    super.setConfig(config);
    this._hours = Number(this.config.hours) || 24;
    this._against = Boolean(this.config.compare);
  }

  connectedCallback() {
    super.connectedCallback();
    this._sizes = new ResizeObserver(([entry]) => {
      const width = Math.round(entry.contentRect.width) - 34; // the card's border and its padding, and the plot's own
      if (width > 0 && Math.abs(width - (this._width ?? 0)) > 1) this._width = width;
    });
    this._sizes.observe(this);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this._sizes?.disconnect();
  }

  get _items() {
    return listed(this.hass, this.config).filter((item) => !isAway(this.hass, item.entity));
  }

  load() {
    const ids = this._items.map((item) => item.entity);
    if (!ids.length) return;
    if (this.config.show === "bars") {
      this.pull("_daily", "history.daily", { entities: ids, days: Math.max(Number(this.config.days) || 14, 62) }); // two months, for the pace
      return;
    }
    const hours = this._hours;
    this.pull(`_h${hours}`, "history.trend", { entities: ids, hours, points: 260 });
    if (this._against) this.pull(`_b${hours}`, "history.trend", { entities: ids, hours: hours * 2, points: 520 });
    const shade = items(this.config.shade)[0];
    if (shade) this.pull(`_s${hours}`, "history.states", { entities: [shade.entity], hours });
  }

  _pick(hours) {
    this._hours = hours;
    this._at = undefined;
    this.load();
  }

  // lines --------------------------------------------------------------------------------------------------------------

  _series() {
    const now = Date.now();
    const from = now - this._hours * HOUR;
    // while a new range loads, the last one stays, faded
    const data = this[`_h${this._hours}`] ?? null;
    const before = this._against ? this[`_b${this._hours}`] : null;
    const colours = new Map();
    return {
      from,
      now,
      loading: !data,
      lines: this._items.map((item) => {
        const state = this.state(item.entity);
        const unit = state?.attributes?.unit_of_measurement ?? "";
        const used = colours.get(unit) ?? 0;
        colours.set(unit, used + 1);
        const live = isNumeric(state) ? Number(state.state) : null;
        const points = (data?.[item.entity] ?? []).filter(([t]) => t >= from);
        if (points.length && live !== null) points.push([now, live]);
        const past = (before?.[item.entity] ?? []).filter(([t]) => t < from).map(([t, v]) => [t + this._hours * HOUR, v]);
        return { item, state, unit, name: nameOf(this.hass, item.entity, item.name), slot: used < MOST ? used : -1, points, past, live };
      }),
    };
  }

  _plot(unit, lines, { from, now, shades }) {
    const width = this._width ?? 560;
    const height = Number(this.config.height) || 150;
    const inner = [LEFT, width - 6];
    const limited = lines.length === 1 ? lines[0] : null;
    const values = lines.flatMap(({ points, past }) => [...points.flatMap(([, v, lo = v, hi = v]) => (limited ? [lo, hi] : [v])), ...past.map(([, v]) => v)]);
    const drawn = limited ? LIMIT_KEYS.map((key) => [key, Number(limited.item[key])]).filter(([key, v]) => limited.item[key] !== undefined && limited.item[key] !== "" && Number.isFinite(v)) : [];
    const [vlo, vhi] = values.length ? [Math.min(...values), Math.max(...values)] : [0, 1];
    // a limit close to what was measured belongs in the picture; one far away would only squash the line
    const close = drawn.filter(([, v]) => v >= vlo - (vhi - vlo) * 0.8 && v <= vhi + (vhi - vlo) * 0.8);
    const [lo, hi] = niceRange(values, { include: close.map(([, v]) => v) });
    const ticks = niceTicks(lo, hi, height > 130 ? 4 : 3);
    const x = (t) => inner[0] + ((t - from) / (now - from)) * (inner[1] - inner[0]);
    const y = (v) => TOP + (1 - (v - lo) / (hi - lo)) * (height - TOP - BOTTOM);
    const d = (points) => points.map(([t, v], i) => `${i ? "L" : "M"}${x(t).toFixed(1)},${y(v).toFixed(1)}`).join("");
    const at = this._at;
    const [normLow, normHigh] = limited ? normalRange(limited.item) : [null, null];
    const bandTop = normHigh === null ? TOP : Math.max(TOP, y(normHigh));
    const bandBottom = normLow === null ? height - BOTTOM : Math.min(height - BOTTOM, y(normLow));
    const banded = (normLow !== null || normHigh !== null) && bandBottom > bandTop;
    // a limit's name goes at the end where the line is farther from it
    const near = (v, from2, to2) => Math.min(...lines.flatMap(({ points }) => points.filter(([t]) => t >= from2 && t <= to2).map(([, p]) => Math.abs(y(p) - (y(v) - 8)))), 999);
    const eighth = (now - from) / 8;
    const atEnd = (v) => near(v, now - eighth, now) > near(v, from, from + eighth);
    return svg`<svg class="plot" width=${width} height=${height} role="img" aria-label=${`${lines.map((l) => l.name).join(", ")}: the last ${this._hours} hours`}>
      ${banded ? svg`<rect class="normal-band" x=${inner[0]} width=${inner[1] - inner[0]} y=${bandTop} height=${bandBottom - bandTop}></rect>` : nothing}
      ${shades.map((s) => svg`<rect class="shade" x=${x(s.from)} width=${Math.max(1, x(s.to) - x(s.from))} y=${TOP} height=${height - TOP - BOTTOM}></rect>`)}
      ${ticks.map((v) => svg`<line class="grid" x1=${inner[0]} x2=${inner[1]} y1=${y(v)} y2=${y(v)}></line><text class="tick" x=${LEFT - 6} y=${y(v) + 3.5} text-anchor="end">${number(v, this.hass, tickDecimals(ticks))}</text>`)}
      ${timeTicks(from, now, inner[1] - inner[0], this.hass).map(({ t, text: label, strong }) => {
        const px = x(t);
        return svg`<text class="tick ${strong ? "strong" : ""}" x=${px} y=${height - 5} text-anchor=${px < inner[0] + 16 ? "start" : px > inner[1] - 16 ? "end" : "middle"}>${label}</text>`;
      })}
      ${close.map(([key, v]) => svg`<line class="limit" x1=${inner[0]} x2=${inner[1]} y1=${y(v)} y2=${y(v)}></line><text class="tick limit-name" x=${atEnd(v) ? inner[1] - 8 : inner[0] + 4} y=${y(v) - 4} text-anchor=${atEnd(v) ? "end" : "start"}>${LIMIT_WORDS[key]} ${plainNumber(this.hass, v)}</text>`)}
      ${limited && limited.points.length > 2 ? pieces(limited.points).map((part) => (part.length > 1 ? svg`<path class="reach" d=${`${part.map(([t, v, , up = v], i) => `${i ? "L" : "M"}${x(t).toFixed(1)},${y(up).toFixed(1)}`).join("")}${[...part].reverse().map(([t, v, down = v]) => `L${x(t).toFixed(1)},${y(down).toFixed(1)}`).join("")}Z`}></path>` : nothing)) : nothing}
      ${lines.map(({ past, slot }) => pieces(past).map((part) => (part.length > 1 ? svg`<path class="line past s${slot}" d=${d(part)}></path>` : nothing)))}
      ${lines.map(({ points, slot }) => pieces(points).map((part) => (part.length > 1 ? svg`<path class="line s${slot}" d=${d(part)}></path>` : nothing)))}
      ${lines.map(({ points, slot }) => {
        const last = points[points.length - 1];
        return last && at === undefined ? svg`<circle class="end s${slot}" cx=${x(last[0])} cy=${y(last[1])} r="4"></circle>` : nothing;
      })}
      ${at !== undefined ? svg`<line class="cross" x1=${x(at)} x2=${x(at)} y1=${TOP} y2=${height - BOTTOM}></line>` : nothing}
      ${
        at !== undefined
          ? lines.map(({ points, slot }) => {
              const point = nearest(points, at);
              return point ? svg`<circle class="end s${slot}" cx=${x(point[0])} cy=${y(point[1])} r="4"></circle>` : nothing;
            })
          : nothing
      }
    </svg>`;
  }

  _move(event, from, now) {
    const box = event.currentTarget.getBoundingClientRect();
    const share = (event.clientX - box.left - LEFT) / (box.width - LEFT - 6);
    const t = from + Math.max(0, Math.min(1, share)) * (now - from);
    if (Math.abs(t - (this._at ?? 0)) > (now - from) / 600) this._at = t;
  }

  _keys(event, from, now) {
    const way = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (event.key === "Escape") this._at = undefined;
    if (!way) return;
    event.preventDefault();
    this._at = Math.max(from, Math.min(now, (this._at ?? now) + (way * (now - from)) / 48));
  }

  _tip(lines, from, now) {
    if (this._at === undefined) return nothing;
    const width = this._width ?? 560;
    const px = LEFT + ((this._at - from) / (now - from)) * (width - LEFT - 6);
    const shown = lines
      .map((line) => ({ line, point: nearest(line.points, this._at), past: line.past.length ? nearest(line.past, this._at) : null }))
      .filter(({ point }) => point);
    const head = this._hours > 48 ? `${weekday(this._at, this.hass)} ${date(this._at, this.hass)}, ${clock(this._at, this.hass)}` : `${weekday(this._at, this.hass)} ${clock(this._at, this.hass)}`;
    return html`<div class="tip ${px > width / 2 ? "left" : ""}" style="left:${px}px" role="status">
      <span class="note">${head}</span>
      ${shown.map(
        ({ line, point, past }) =>
          html`<span class="line-key s${line.slot}"></span><b>${valueText(this.hass, line.state, point[1])}</b><span class="note">${line.name}${past ? ` (before: ${plainNumber(this.hass, past[1])})` : ""}</span>`,
      )}
    </div>`;
  }

  _figures(lines) {
    const many = lines.length > 1;
    return html`<div class="figures" role="table">
      <span class="note"></span><span class="note">Now</span><span class="note">Lowest</span><span class="note">Highest</span><span class="note avg">Average</span>
      ${lines.map(({ item, state, name, slot, points, live }) => {
        const low = points.length ? Math.min(...points.map(([, v, lo = v]) => lo)) : null;
        const high = points.length ? Math.max(...points.map(([, v, , hi = v]) => hi)) : null;
        const mean = points.length ? points.reduce((sum, [, v]) => sum + v, 0) / points.length : null;
        const cell = (v) => (v === null ? "—" : state?.attributes?.device_class === "duration" ? valueText(this.hass, state, v) : plainNumber(this.hass, v));
        return html`<button class="who" .press=${{ tap: () => this.details(item.entity) }}>${many ? html`<span class="line-key s${slot}"></span>` : nothing}<span>${name}</span></button
          ><b>${live === null ? "—" : valueText(this.hass, state, live)}</b><span>${cell(low)}</span><span>${cell(high)}</span><span class="avg">${cell(mean)}</span>`;
      })}
    </div>`;
  }

  _lines() {
    const { from, now, lines, loading } = this._series();
    const units = new Map();
    for (const line of lines) units.set(line.unit, [...(units.get(line.unit) ?? []), line]);
    const shade = items(this.config.shade)[0];
    const shaded = shade ? (this[`_s${this._hours}`]?.[shade.entity] ?? []) : [];
    const shades = stretches(shaded, from, now).filter((s) => !["off", "unavailable", "unknown", "closed", "idle"].includes(s.state));
    const empty = !loading && lines.every((line) => !line.points.length);
    return html`${[...units].map(
      ([unit, mine]) => html`<div
        class="panel ${loading ? "loading" : ""}"
        tabindex="0"
        aria-label=${`Chart of ${mine.map((l) => l.name).join(", ")}; the arrow keys read it`}
        @pointermove=${(e) => this._move(e, from, now)}
        @pointerleave=${() => (this._at = undefined)}
        @keydown=${(e) => this._keys(e, from, now)}
        @blur=${() => (this._at = undefined)}
      >
        ${unit ? html`<span class="unit">${unit}</span>` : nothing}${this._plot(unit, mine, { from, now, shades })}${this._tip(mine, from, now)}
      </div>`,
    )}
    ${empty ? html`<div class="note">Home Assistant has kept no numbers for ${lines.length === 1 ? "this" : "these"} yet.</div>` : nothing}
    ${this._figures(lines)}
    ${shade ? html`<div class="note"><span class="shade-key"></span>${(shade.name || nameOf(this.hass, shade.entity)).replace(/ on$/i, "")} on</div>` : nothing}`;
  }

  /** "December so far 812 kWh ($170), on pace for 930 kWh ($195); November was 905 kWh ($190)" */
  _month(state, { soFar, pace, last }) {
    if (soFar === null) return nothing;
    const price = Number(typeof this.config.price === "string" ? this.state(this.config.price)?.state : this.config.price);
    const said = (value) => html`<b>${valueText(this.hass, state, value)}</b>${Number.isFinite(price) && price > 0 ? ` (${money(value * price, this.hass)})` : ""}`;
    const name = (back) => new Intl.DateTimeFormat(this.hass.locale?.language, { month: "long" }).format(new Date(new Date().getFullYear(), new Date().getMonth() - back, 15));
    return html`<span class="month">${name(0)} so far ${said(soFar)}${pace === null ? nothing : html`, on pace for ${said(pace)}`}${last === null ? nothing : html`; ${name(1)} was ${said(last)}`}</span>`;
  }

  // bars ---------------------------------------------------------------------------------------------------------------

  _bars() {
    const days = Number(this.config.days) || 14;
    const width = this._width ?? 560;
    const height = Number(this.config.height) || 150;
    return this._items.map((item) => {
      const state = this.state(item.entity);
      const figure = item.figure || this.config.figure;
      const all = (this._daily?.[item.entity] ?? []).map((r) => ({ t: r.t, v: figure ? r[figure] : (r.change ?? r.max ?? r.state) })).filter((r) => Number.isFinite(r.v) && r.v >= 0);
      const rows = all.filter((r) => r.t > dayStart(Date.now()) - days * DAY + HOUR);
      const metered = !figure && (this._daily?.[item.entity] ?? []).some((r) => r.change !== undefined && r.change !== null);
      const name = nameOf(this.hass, item.entity, item.name);
      if (!rows.length) return html`<div class="note">${this._daily ? `Home Assistant has kept no daily figures for ${name} yet.` : "Loading…"}</div>`;
      const today = rows[rows.length - 1];
      const isToday = new Date(today.t).toDateString() === new Date().toDateString();
      const whole = isToday ? rows.slice(0, -1) : rows;
      const mean = whole.length ? whole.reduce((sum, r) => sum + r.v, 0) / whole.length : 0;
      const [lo, hi] = niceRange(rows.map((r) => r.v), { zero: true });
      const ticks = niceTicks(lo, hi, 3);
      const slot = (width - LEFT - 6) / days;
      const bar = Math.min(24, Math.max(3, slot - 3));
      const y = (v) => TOP + (1 - (v - lo) / (hi - lo)) * (height - TOP - BOTTOM);
      const x = (i) => LEFT + (days - rows.length + i + 0.5) * slot;
      const every = Math.max(1, Math.ceil(days / Math.max(2, Math.floor((width - LEFT) / 56))));
      const seen = rows[this._at];
      const top = (v, cx) => {
        const h = Math.max(0, y(0) - y(v));
        const r = Math.min(4, h, bar / 2);
        return `M${cx - bar / 2},${y(0)}v${-(h - r)}q0,${-r} ${r},${-r}h${bar - 2 * r}q${r},0 ${r},${r}v${h - r}z`;
      };
      const most = whole.length ? whole.reduce((a, b) => (b.v > a.v ? b : a)) : today;
      return html`<div class="panel" @pointerleave=${() => (this._at = undefined)}>
          <span class="unit">${this._items.length > 1 ? name : (state?.attributes?.unit_of_measurement ?? "")}</span>
          ${svg`<svg class="plot" width=${width} height=${height} role="img" aria-label=${`${name}, each of the last ${days} days`}>
            ${ticks.map((v) => svg`<line class="grid" x1=${LEFT} x2=${width - 6} y1=${y(v)} y2=${y(v)}></line><text class="tick" x=${LEFT - 6} y=${y(v) + 3.5} text-anchor="end">${number(v, this.hass, tickDecimals(ticks))}</text>`)}
            ${rows.map((r, i) => svg`<g class="bar ${r === today && isToday ? "partial" : ""} ${seen === r ? "seen" : ""}" tabindex="0" aria-label=${`${date(r.t, this.hass)}: ${valueText(this.hass, state, r.v)}`} @pointerenter=${() => (this._at = i)} @focus=${() => (this._at = i)}>
              <rect class="hit-area" x=${x(i) - slot / 2} y=${TOP} width=${slot} height=${height - TOP - BOTTOM}></rect><path d=${top(r.v, x(i))}></path></g>
              ${(rows.length - 1 - i) % every === 0 ? svg`<text class="tick" x=${x(i)} y=${height - 5} text-anchor="middle">${days > 9 ? date(r.t, this.hass) : weekday(r.t, this.hass)}</text>` : nothing}`)}
            ${mean ? svg`<line class="limit" x1=${LEFT} x2=${width - 6} y1=${y(mean)} y2=${y(mean)}></line>` : nothing}
          </svg>`}
          ${seen ? html`<div class="tip ${x(this._at) > width / 2 ? "left" : ""}" style="left:${x(this._at)}px"><span class="note">${weekday(seen.t, this.hass, "long")} ${date(seen.t, this.hass)}</span><span></span><b>${valueText(this.hass, state, seen.v)}</b><span class="note">${seen === today && isToday ? "so far" : mean ? `${Math.round(Math.abs(seen.v / mean - 1) * 100)}% ${seen.v >= mean ? "above" : "below"} average` : ""}</span></div>` : nothing}
        </div>
        <div class="note facts">
          ${isToday ? html`<span>Today so far <b>${valueText(this.hass, state, today.v)}</b></span>` : nothing}
          <span>Average <b>${valueText(this.hass, state, mean)}</b>${metered ? " a day" : ""} (dashed)</span>
          <span>${metered ? "Most" : "Highest"} <b>${valueText(this.hass, state, most.v)}</b> on ${date(most.t, this.hass)}</span>
          ${metered ? this._month(state, month(all)) : nothing}
        </div>`;
    });
  }

  render() {
    if (!this.config || !this.hass) return nothing;
    if (!this._items.length) return this.quiet("mdi:chart-line", "Nothing to draw yet", "Edit this card to add readings");
    const bars = this.config.show === "bars";
    const ranges = html`<span class="ranges" role="group" aria-label="How far back">
      ${RANGES.map(([hours, label]) => html`<button class="range ${hours === this._hours ? "chosen" : ""}" aria-pressed=${hours === this._hours ? "true" : "false"} .press=${{ tap: () => this._pick(hours) }}>${label}</button>`)}
      <button class="range ${this._against ? "chosen" : ""}" aria-pressed=${this._against ? "true" : "false"} title="Draw the period before behind it" .press=${{ tap: () => ((this._against = !this._against), this.load()) }}>Before</button>
    </span>`;
    return html`<ha-card class=${this.hass.themes?.darkMode ? "dark" : "light"}>${this.head({ side: bars ? nothing : ranges })}${bars ? this._bars() : this._lines()}</ha-card>`;
  }

  static styles = [
    ...PackCard.styles,
    css`
      /* line colours: checked for colour blindness on both themes; amber and red are never among them */
      ha-card {
        --s0: var(--primary-text-color);
        --s1: #009a7c;
        --s2: #6a4ce2;
        --s3: #008a17;
        --s4: #d9548c;
        --s5: #257de0;
        --surface: var(--ha-card-background, var(--card-background-color, #fff));
      }
      ha-card.dark {
        --s1: #00a888;
        --s2: #9887ef;
        --s3: #0aac23;
        --s4: #e24d8b;
        --s5: #338ced;
      }
      .s0 {
        --c: var(--s0);
      }
      .s1 {
        --c: var(--s1);
      }
      .s2 {
        --c: var(--s2);
      }
      .s3 {
        --c: var(--s3);
      }
      .s4 {
        --c: var(--s4);
      }
      .s5 {
        --c: var(--s5);
      }
      .s-1 {
        --c: color-mix(in srgb, var(--primary-text-color) 30%, transparent);
      }
      .panel {
        position: relative;
        touch-action: pan-y;
        border-radius: var(--in);
        padding-top: 2px;
      }
      .panel:focus-visible {
        outline: 2px solid var(--primary-color);
        outline-offset: -2px;
      }
      .loading .plot {
        opacity: 0.4;
      }
      .plot {
        display: block;
        margin: 0 8px;
        overflow: visible;
      }
      .unit {
        position: absolute;
        top: 0;
        left: 10px;
        font-size: 0.6875rem;
        color: var(--quiet);
      }
      .grid {
        stroke: var(--line);
        stroke-width: 1;
      }
      .tick {
        fill: var(--quiet);
        font-size: 11px;
        font-variant-numeric: tabular-nums;
      }
      .strong {
        fill: var(--primary-text-color);
      }
      .limit {
        stroke: var(--quiet);
        stroke-width: 1.5;
        stroke-dasharray: 6 4;
      }
      .normal-band {
        fill: color-mix(in srgb, var(--primary-text-color) 5%, transparent);
      }
      .shade {
        fill: color-mix(in srgb, var(--primary-text-color) 9%, transparent);
      }
      .reach {
        fill: color-mix(in srgb, var(--s0) 10%, transparent);
      }
      .line {
        fill: none;
        stroke: var(--c);
        stroke-width: 2;
        stroke-linejoin: round;
        stroke-linecap: round;
      }
      .line.past {
        stroke-width: 1.5;
        opacity: 0.38;
      }
      .end {
        fill: var(--c);
        stroke: var(--surface);
        stroke-width: 2;
      }
      .cross {
        stroke: var(--quiet);
        stroke-width: 1;
      }
      .bar path {
        fill: color-mix(in srgb, var(--primary-text-color) 50%, transparent);
      }
      .bar.partial path {
        fill: color-mix(in srgb, var(--primary-text-color) 24%, transparent);
      }
      .bar.seen path,
      .bar:focus path {
        fill: var(--primary-text-color);
      }
      .bar {
        outline: none;
      }
      .hit-area {
        fill: transparent;
      }
      .tip {
        position: absolute;
        z-index: 2;
        top: 0;
        margin-left: 20px;
        display: grid;
        grid-template-columns: auto auto 1fr;
        align-items: center;
        gap: 2px 8px;
        padding: 6px 10px;
        border-radius: 10px;
        background: var(--surface);
        box-shadow: 0 0 0 1px var(--line), 0 6px 18px rgba(0, 0, 0, 0.3);
        font-size: 0.8125rem;
        font-variant-numeric: tabular-nums;
        pointer-events: none;
        white-space: nowrap;
      }
      .tip.left {
        transform: translateX(calc(-100% - 24px));
      }
      .tip .note {
        padding: 0;
        font-size: 0.75rem;
      }
      .tip > .note:first-child {
        grid-column: 1 / -1;
      }
      .tip b {
        font-weight: 500;
      }
      .line-key {
        flex: none;
        width: 14px;
        height: 3px;
        border-radius: 2px;
        background: var(--c);
      }
      .shade-key {
        display: inline-block;
        width: 14px;
        height: 10px;
        margin-inline-end: 6px;
        border-radius: 2px;
        background: color-mix(in srgb, var(--primary-text-color) 16%, transparent);
      }
      .figures {
        display: grid;
        grid-template-columns: minmax(0, 1fr) repeat(4, auto);
        align-items: center;
        gap: 0 16px;
        padding: 4px 8px 4px;
        font-size: 0.8125rem;
        font-variant-numeric: tabular-nums;
        text-align: end;
        color: var(--quiet);
      }
      .figures .note {
        padding: 0;
        font-size: 0.75rem;
      }
      .figures b {
        font-weight: 500;
        color: var(--primary-text-color);
      }
      .who {
        display: flex;
        align-items: center;
        gap: 8px;
        min-height: 28px;
        padding: 0;
        border: 0;
        background: none;
        color: var(--primary-text-color);
        font: inherit;
        text-align: start;
        min-width: 0;
      }
      .who > span:last-child {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .facts {
        display: flex;
        flex-wrap: wrap;
        gap: 2px 18px;
      }
      .month {
        flex-basis: 100%;
      }
      .facts b {
        color: var(--primary-text-color);
        font-weight: 500;
      }
      .ranges {
        display: inline-flex;
        flex-wrap: wrap;
        justify-content: flex-end;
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
      @container (max-width: 420px) {
        .avg {
          display: none;
        }
        .figures {
          grid-template-columns: minmax(0, 1fr) repeat(3, auto);
          gap: 0 12px;
        }
        .range {
          padding: 2px 8px;
        }
      }
    `,
  ];
}
