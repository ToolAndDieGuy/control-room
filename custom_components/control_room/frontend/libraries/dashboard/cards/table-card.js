// cr-table: a table that needs no template. Rows are entities (chosen, or found by rules so new ones join by
// themselves); columns say what to show of each; tap a heading to sort by it.
//
//   type: custom:cr-table
//   title: Where it goes
//   entities:
//     - { name: Server rack, entity: sensor.rack_power, entity2: sensor.rack_energy_today }
//   columns:
//     - { name: Now, show: bar, total: sum }
//     - { name: Share, show: share }
//     - { name: Today, of: entity2, total: sum }
//     - { name: Cost, of: entity2, times: sensor.price, before: $, decimals: 2, total: sum }
//   sort: Now
//
// Rows by rule, and columns from their sister entities:
//
//   type: custom:cr-table
//   title: Z-Wave nodes
//   include: [{ match: "sensor.*_node_status" }]
//   trim: " Node status"                                                    left out of their names
//   columns:
//     - { name: State }
//     - { name: Last seen, find: _node_status, replace: _last_seen, show: since }
//     - { name: Last ran, attribute: last_triggered, show: since }        an attribute's time
//
// A column shows the value, a bar, its share of the total, how long ago (since), a little graph (trend), how much it
// changed over `days` (change) or who changed it (who). Limits on a column colour the rows outside them.

import { PackCard, css, html, nothing } from "../kit/card.js";
import { shareBar, sparkline } from "../kit/draw.js";
import { isAway, listed, nameOf, whoChanged } from "../kit/entities.js";
import { LEVEL_OPTIONS, choose, count, entity, exclude, form, include, limits, list, text, yes } from "../kit/form.js";
import { ago, isNumeric, isOffline, isTime, stateText, valueText } from "../kit/format.js";
import { judge, normalRange, rank, stateLevel, worst } from "../kit/levels.js";
import { cellEntity, cellNumber, columnSums, sortRows } from "../models/table.js";

const RIGHT = new Set(["bar", "share", "change"]);
const MANY = 14;

/** The time a "since" cell is about: its attribute's or the entity's own; null when it's how long it has been as it is. */
const moment = (state, c) => (c.attribute ? Date.parse(state?.attributes?.[c.attribute] ?? "") : isTime(state) ? Date.parse(state.state) : null);

export class TableCard extends PackCard {
  static properties = { ...PackCard.properties, _sort: { state: true }, _down: { state: true }, _search: { state: true }, _all: { state: true } };
  static defaults = { columns: [{ name: "Now", show: "value" }], descending: true, days: 30 };

  static getStubConfig(hass) {
    const found = Object.keys(hass?.states ?? {}).filter((id) => id.startsWith("sensor.") && hass.states[id].attributes.device_class === "power");
    return { title: "Table", entities: found.slice(0, 5).map((id) => ({ entity: id })), columns: [{ name: "Now", show: "bar", total: "sum" }, { name: "Share", show: "share" }], sort: "Now" };
  }

  static getConfigForm() {
    return form(
      [
        text("title", "Title"),
        list("entities", "Rows", [text("name", "Name"), { ...entity("entity", "Entity"), required: true }, entity("entity2", "Second entity"), entity("entity3", "Third entity"), entity("entity4", "Fourth entity")], { note: "entity" }),
        include("Rows found by themselves"),
        exclude(),
        text("trim", "Leave this out of the names"),
        list("columns", "Columns", [
          { ...text("name", "Heading"), required: true },
          choose("show", "Shows", [
            ["value", "The value"],
            ["bar", "The value with a bar"],
            ["share", "Its share of the total"],
            ["since", "How long ago"],
            ["trend", "A little graph of the last day"],
            ["change", "How much it changed"],
            ["who", "Who changed it"],
          ]),
          choose("of", "Of the row's", [
            ["entity", "Entity"],
            ["entity2", "Second entity"],
            ["entity3", "Third entity"],
            ["entity4", "Fourth entity"],
          ]),
          text("find", "Or its id with this part…"),
          text("replace", "…swapped for this"),
          text("attribute", "An attribute instead of the state"),
          entity("times", "Multiplied by (a price)"),
          text("before", "Written before it ($)"),
          text("after", "Written after it"),
          count("decimals", "Decimals", { max: 4 }),
          choose("total", "At the bottom", [
            ["sum", "The sum"],
            ["average", "The average"],
          ]),
          ...limits,
          list("states", "What its states mean", [{ ...text("state", "State"), required: true }, text("text", "Say instead"), choose("level", "Colour", LEVEL_OPTIONS)]),
        ]),
        text("sort", "Sorted by (a heading; empty: as listed)"),
        yes("descending", "Biggest first"),
        yes("fold_normal", "Only show rows that aren't normal"),
        count("days", "“How much it changed” looks back", { min: 2, max: 365, unit: "days" }),
      ],
      { columns: "Give a column limits and rows outside them are marked." },
    );
  }

  setConfig(config) {
    super.setConfig(config);
    this._sort = this.config.sort || null;
    this._down = this.config.descending !== false;
    this._search = "";
  }

  get _columns() {
    return (this.config.columns ?? []).filter((c) => c && typeof c === "object");
  }

  get _rows() {
    return listed(this.hass, this.config).filter((r) => r.entity && !isAway(this.hass, r.entity));
  }

  load() {
    const ask = (show) => [...new Set(this._columns.filter((c) => c.show === show).flatMap((c) => this._rows.map((r) => cellEntity(r, c))))].filter((id) => isNumeric(this.hass.states[id]));
    const trends = ask("trend");
    const changes = ask("change");
    if (trends.length) this.pull("_trends", "history.trend", { entities: trends, hours: 24, points: 48 });
    if (changes.length) this.pull("_changes", "history.daily", { entities: changes, days: Number(this.config.days) || 30 });
  }

  _name(r) {
    const name = nameOf(this.hass, r.entity, r.name);
    const trim = this.config.trim;
    return !r.name && trim ? name.replace(trim, "").trim() || name : name;
  }

  _change(id) {
    const rows = this._changes?.[id] ?? [];
    const first = rows.find((r) => Number.isFinite(r.mean ?? r.state));
    const now = Number(this.hass.states[id]?.state);
    if (!first || rows.length < 2) return null;
    const was = first.mean ?? first.state;
    return { by: now - was, share: was ? (now - was) / was : 0 };
  }

  /** What a cell is sorted by. */
  _key(r, c) {
    const id = cellEntity(r, c);
    if (c.show === "since") return -(moment(this.hass.states[id], c) ?? this.since(this.hass.states[id]));
    if (c.show === "change") return this._change(id)?.by ?? NaN;
    const n = cellNumber(this.hass.states, r, c);
    return Number.isFinite(n) ? n : isOffline(this.hass.states[id]) ? null : (this.hass.states[id]?.state ?? null);
  }

  _amount(state, c, value) {
    if (!Number.isFinite(value)) return "—";
    if (c.times || c.before || c.after || (c.decimals !== undefined && c.decimals !== "")) {
      const unit = c.times || c.before || c.after ? "" : (state?.attributes?.unit_of_measurement ?? "");
      const said = new Intl.NumberFormat(this.hass.locale?.language, { minimumFractionDigits: Number(c.decimals ?? 2), maximumFractionDigits: Number(c.decimals ?? 2) }).format(value);
      return `${c.before ?? ""}${said}${c.after ?? ""}${unit ? (unit === "%" ? "%" : ` ${unit}`) : ""}`;
    }
    return valueText(this.hass, state, value);
  }

  /** {body, level} of one cell. */
  _cell(r, c, sums) {
    const id = cellEntity(r, c);
    const state = this.state(id);
    if (c.times) this.state(c.times);
    if (!state) return { body: "—", level: "normal" };
    const show = c.show || "value";
    if (show === "since") {
      const at = moment(state, c);
      return { body: at === null ? this.forHow(state) : Number.isFinite(at) ? ago(at) : "Never", level: "normal" };
    }
    if (show === "who") return { body: whoChanged(this.hass, state) || "—", level: "normal" };
    if (isOffline(state) && !c.attribute) return { body: state.state === "unknown" ? "—" : "Not reporting", level: state.state === "unknown" ? "normal" : "warning", quiet: true };
    const value = cellNumber(this.hass.states, r, c);
    if (!Number.isFinite(value)) {
      const meant = stateLevel(c.attribute ? { ...state, state: String(state.attributes?.[c.attribute] ?? "") } : state, c.states);
      return { body: meant.text || (c.attribute ? String(state.attributes?.[c.attribute] ?? "—") : stateText(this.hass, state)), level: meant.level };
    }
    const { level } = judge(value, c);
    if (show === "share") {
      const share = sums.sum ? value / sums.sum : 0;
      return { body: html`<span class="with-bar">${shareBar(share, level)}<span>${Math.round(share * 100)}%</span></span>`, level };
    }
    if (show === "trend") return { body: html`<span class="mini">${sparkline(this._trends?.[id] ?? [], { range: normalRange(c), level })}</span>`, level };
    if (show === "change") {
      const change = this._change(id);
      if (!change) return { body: "—", level: "normal" };
      if (Math.abs(change.share) < 0.005) return { body: "steady", level: "normal", quiet: true };
      const changed = judge(change.share * 100, c).level;
      return { body: html`${change.by > 0 ? "+" : change.by < 0 ? "−" : ""}${valueText(this.hass, state, Math.abs(change.by))} <small>${Math.round(Math.abs(change.share) * 100)}%</small>`, level: changed };
    }
    const said = this._amount(state, c, value);
    if (show === "bar") {
      const most = state.attributes.unit_of_measurement === "%" ? 100 : sums.most;
      return { body: html`<span class="with-bar">${shareBar(most ? value / most : 0, level)}<span>${said}</span></span>`, level };
    }
    return { body: said, level };
  }

  _by(name) {
    if (this._sort === name) this._down = !this._down;
    else {
      this._sort = name;
      this._down = name !== "";
    }
  }

  render() {
    if (!this.config || !this.hass) return nothing;
    const columns = this._columns;
    let all = this._rows.map((r) => ({ ...r, shown: this._name(r) }));
    if (!all.length) return this.quiet("mdi:table", "No rows", this.config.include?.length ? "Nothing fits the rules" : "Edit this card to choose some");
    const sums = columns.map((c) => columnSums(this.hass.states, all, c));
    const drawn = new Map(all.map((r) => [r, columns.map((c, i) => this._cell(r, c, sums[i]))]));
    const levelOf = (r) => worst(drawn.get(r).map((cell) => cell.level));
    const odd = all.filter((r) => rank(levelOf(r)) > 0);
    const total = all.length;
    if (this._sort !== null && this._sort !== undefined) {
      const c = columns.find((column) => column.name === this._sort);
      const seen = all;
      all = sortRows(seen, c ? (r) => this._key(r, c) : (r) => r.shown, c ? this._down : this._down);
    }
    const folded = this.config.fold_normal && !this._all;
    if (folded) all = all.filter((r) => rank(levelOf(r)) > 0);
    if (this._search) all = all.filter((r) => r.shown.toLowerCase().includes(this._search.toLowerCase()));
    const heading = (name, label, right) => html`<th scope="col" class=${right ? "right" : ""} title=${label ? nothing : "Sort by name"} aria-sort=${this._sort === name ? (this._down ? "descending" : "ascending") : "none"}>
      <button aria-label=${label || "Name"} .press=${{ tap: () => this._by(name) }}>${label}${this._sort === name ? html`<ha-icon .icon=${this._down ? "mdi:arrow-down-thin" : "mdi:arrow-up-thin"}></ha-icon>` : nothing}</button>
    </th>`;
    const isRight = (c) => RIGHT.has(c.show) || Boolean(c.total) || all.some((r) => Number.isFinite(cellNumber(this.hass.states, r, c)));
    const side = odd.length ? this.counts([{ level: worst(odd.map(levelOf)), text: `${odd.length} of ${total} not normal` }]) : nothing;
    return html`<ha-card>
      ${this.config.title || side !== nothing ? this.head({ side }) : nothing}
      ${total > MANY && !folded ? html`<input class="find" type="text" placeholder=${`Find in ${total} rows`} aria-label="Find a row" .value=${this._search ?? ""} @input=${(e) => (this._search = e.target.value)} />` : nothing}
      ${
        folded && !all.length
          ? this.row({ icon: "mdi:check-circle-outline", name: "All normal", text: `${total} rows` })
          : html`<div class="scroll">
              <table class=${columns.length > 3 ? "many" : ""}>
                <thead>
                  <tr>
                    ${heading("", "", false)}${columns.map((c) => heading(c.name, c.name, isRight(c)))}
                  </tr>
                </thead>
                <tbody>
                  ${all.map((r) => {
                    const cells = drawn.get(r);
                    const level = levelOf(r);
                    return html`<tr class=${rank(level) > 1 ? level : ""} @click=${() => this.details(r.entity)}>
                      <th scope="row">${rank(level) === 1 ? html`<span class="dot advisory"></span>` : nothing}${r.shown}</th>
                      ${cells.map((cell, i) => html`<td class="${isRight(columns[i]) ? "right" : ""} ${cell.quiet ? "quiet" : ""}" data-name=${columns[i].name}>${cell.body}</td>`)}
                    </tr>`;
                  })}
                </tbody>
                ${
                  columns.some((c) => c.total) && !folded
                    ? html`<tfoot>
                        <tr>
                          <th scope="row">Total</th>
                          ${columns.map((c, i) => {
                            const like = this.hass.states[cellEntity(all[0] ?? {}, c)];
                            const value = c.total === "average" ? sums[i].sum / (sums[i].count || 1) : sums[i].sum;
                            return html`<td class=${isRight(c) ? "right" : ""}>${c.total ? this._amount(like, c, value) : ""}</td>`;
                          })}
                        </tr>
                      </tfoot>`
                    : nothing
                }
              </table>
            </div>`
      }
      ${this.config.fold_normal && total > odd.length ? html`<button class="more" .press=${{ tap: () => (this._all = !this._all) }}>${this._all ? "Show less" : `${total - odd.length} normal · show`}</button>` : nothing}
    </ha-card>`;
  }

  static styles = [
    ...PackCard.styles,
    css`
      .scroll {
        overflow-x: auto;
      }
      table {
        width: 100%;
        border-collapse: separate;
        border-spacing: 0 1px;
        font-size: 0.875rem;
        font-variant-numeric: tabular-nums;
      }
      th,
      td {
        padding: 0 8px;
        height: 34px;
        text-align: start;
        font-weight: 400;
      }
      td {
        color: var(--quiet);
        white-space: nowrap;
      }
      tbody th {
        color: var(--primary-text-color);
      }
      tbody tr {
        cursor: pointer;
      }
      tbody tr > :first-child {
        border-radius: 8px 0 0 8px;
      }
      tbody tr > :last-child {
        border-radius: 0 8px 8px 0;
      }
      .right {
        text-align: end;
      }
      thead th {
        height: 28px;
        padding: 0 4px;
        font-size: 0.75rem;
      }
      thead button {
        display: inline-flex;
        align-items: center;
        min-height: 28px;
        padding: 0 4px;
        border: 0;
        border-radius: 8px;
        background: none;
        color: var(--quiet);
        font: inherit;
        --mdc-icon-size: 14px;
      }
      tfoot th,
      tfoot td {
        border-top: 1px solid var(--line);
        color: var(--primary-text-color);
        font-weight: 500;
      }
      tr.warning > *,
      tr.alarm > * {
        background: color-mix(in srgb, var(--level) 14%, transparent);
        color: var(--primary-text-color);
      }
      .with-bar {
        display: inline-flex;
        align-items: center;
        justify-content: flex-end;
        gap: 8px;
        width: 100%;
      }
      .with-bar .share {
        flex: 0 1 90px;
      }
      .with-bar > span:last-child {
        min-width: 58px;
      }
      .mini {
        display: inline-block;
        width: 84px;
      }
      td small {
        color: var(--quiet);
      }
      .quiet {
        color: var(--quiet);
      }
      tbody .dot::before {
        margin-inline-end: 8px;
      }
      .find {
        margin: 0 8px 6px;
        width: calc(100% - 16px);
      }
      @media (hover: hover) {
        tbody tr:not(.warning):not(.alarm):hover > * {
          background: var(--cell);
        }
      }
      @container (max-width: 560px) {
        .many th,
        .many td {
          padding: 0 5px;
        }
        .many .with-bar .share {
          display: none;
        }
        .many .with-bar > span:last-child {
          min-width: 0;
        }
      }
      @container (max-width: 420px) {
        th,
        td {
          padding: 0 5px;
          font-size: 0.8125rem;
        }
        .with-bar .share {
          display: none;
        }
        .with-bar > span:last-child {
          min-width: 0;
        }
      }
    `,
  ];
}
