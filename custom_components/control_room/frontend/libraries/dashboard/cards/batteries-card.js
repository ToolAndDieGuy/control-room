// cr-batteries: the ones to change, first; and about how long the others have, from how fast each has really drained.
//
//   type: custom:cr-batteries
//   title: Batteries
//   low: 20                 amber at or below
//   critical: 10            red at or below
//   show: 4                 this many always; the rest folded
//   exclude: [{ integration: mobile_app }]          phones are left out unless you say otherwise
//
// It finds every battery in Home Assistant by itself. "I changed it" writes the date in the log, so next time it says
// how long the last one lasted.

import { PackCard, css, html, nothing } from "../kit/card.js";
import { deviceOf, domainOf, isAway, listed, nameOf } from "../kit/entities.js";
import { count, exclude, form, include, list, row, text } from "../kit/form.js";
import { ago, date, isOffline, silentFor, span } from "../kit/format.js";
import { byDate, drain, leftText } from "../models/batteries.js";

const USUAL = [{ device_class: "battery", domain: ["sensor", "binary_sensor"] }];
const PHONES = [{ integration: "mobile_app" }];

export class BatteriesCard extends PackCard {
  static properties = { ...PackCard.properties, _all: { state: true } };
  static defaults = { title: "Batteries", low: 20, critical: 10, show: 4 };
  static home = true;

  static getStubConfig() {
    return { title: "Batteries" };
  }

  static getConfigForm() {
    return form(
      [
        text("title", "Title"),
        count("low", "Amber at or below", { max: 100, unit: "%" }),
        count("critical", "Red at or below", { max: 100, unit: "%" }),
        count("show", "How many always show", { max: 50 }),
        list("entities", "Also these", row()),
        include("Look for (empty: every battery)"),
        exclude("Leave out (empty: phones and watches)"),
      ],
    );
  }

  get _items() {
    const asked = Boolean(this.config.include?.length); // asked for by rule: phones too, if the rule says so
    const config = { ...this.config, include: asked ? this.config.include : USUAL, exclude: this.config.exclude?.length ? this.config.exclude : asked ? [] : PHONES };
    const found = listed(this.hass, config).filter((item) => !isAway(this.hass, item.entity));
    // a device with a percentage and a "battery low" light needs only the percentage
    const measured = new Set(found.filter((item) => domainOf(item.entity) === "sensor").map((item) => this.hass.entities?.[item.entity]?.device_id).filter(Boolean));
    return found.filter((item) => domainOf(item.entity) === "sensor" || !measured.has(this.hass.entities?.[item.entity]?.device_id));
  }

  load() {
    const ids = this._items.map((item) => item.entity).filter((id) => domainOf(id) === "sensor");
    if (ids.length) this.pull("_daily", "history.daily", { entities: ids, days: 90 });
  }

  _name(item) {
    const own = nameOf(this.hass, item.entity, item.name);
    return item.name || own.replace(/\s*(battery( level| charge)?|akku)\s*$/i, "").trim() || own;
  }

  _read(item) {
    const state = this.state(item.entity);
    const out = { item, state, name: this._name(item), level: "normal" };
    if (isOffline(state)) {
      // its last daily figure says when it was really last heard; "last changed" starts over with every restart
      const days = this._daily?.[item.entity] ?? [];
      const heard = Math.min(days[days.length - 1]?.t ?? Infinity, Date.parse(state?.last_changed ?? Date.now()));
      return { ...out, offline: true, value: null, order: 50, said: silentFor(heard) };
    }
    if (domainOf(item.entity) === "binary_sensor") return { ...out, value: null, level: state.state === "on" ? "warning" : "normal", order: state.state === "on" ? 5 : 100, said: state.state === "on" ? "Low" : "OK" };
    const value = Number(state.state);
    if (!Number.isFinite(value)) return { ...out, value: null, order: 60, said: state.state };
    const going = drain(this._daily?.[item.entity] ?? [], value, Number(this.config.critical));
    const level = value <= Number(this.config.critical) ? "alarm" : value <= Number(this.config.low) ? "warning" : going?.daysLeft !== null && going?.daysLeft !== undefined && going.daysLeft < 21 ? "advisory" : "normal";
    return { ...out, value, level, going, order: value, said: going?.daysLeft !== null && going?.daysLeft !== undefined ? leftText(going.daysLeft) : going ? "steady" : "" };
  }

  _options(read) {
    const id = read.item.entity;
    const changes = this.home.journal.filter((entry) => entry.about === id && entry.kind === "done");
    const last = changes[changes.length - 1];
    const lasted = changes.length > 1 ? Date.parse(last.at) - Date.parse(changes[changes.length - 2].at) : null;
    const model = deviceOf(this.hass, id);
    return html`<div class="full">
        ${read.going?.daysLeft ? html`Losing ${(read.going.perDay * 7).toFixed(1)}% a week. At that pace it reaches ${this.config.critical}% around <b>${date(byDate(read.going.daysLeft), this.hass)}</b>. ` : nothing}
        ${last ? html`Changed <b>${date(Date.parse(last.at), this.hass)}</b>, ${ago(Date.parse(last.at))}${lasted ? `; the one before lasted ${span(lasted)}` : ""}. ` : nothing}
        ${model?.model ? `Device: ${[model.manufacturer, model.model].filter(Boolean).join(" ")}.` : nothing}
      </div>
      ${this.button("I changed it", { tap: () => ((this._open = undefined), this.ask("journal.add", { text: `Changed the battery: ${read.name}`, kind: "done", about: id }, "Written in the log")) }, { icon: "mdi:battery-sync-outline" })}
      ${this.button("Details", { tap: () => this.details(id) }, { icon: "mdi:information-outline" })}
      ${this.locate({ entities: [id] })}`;
  }

  _line(read) {
    const icon = read.value === null ? (read.offline ? "mdi:battery-unknown" : read.level === "warning" ? "mdi:battery-alert-variant-outline" : "mdi:battery") : read.value >= 95 ? "mdi:battery" : read.value < 10 ? "mdi:battery-outline" : `mdi:battery-${Math.round(read.value / 10) * 10}`;
    return this.row({
      icon,
      level: read.level,
      offline: read.offline,
      name: read.name,
      text: read.said,
      end: read.value === null ? nothing : html`<span class="value">${Math.round(read.value)}<small>%</small></span>`,
      press: { tap: () => this.toggleOpen(read.item.entity) },
      title: "Tap for when it was changed",
      drawer: this._open === read.item.entity ? this._options(read) : nothing,
    });
  }

  render() {
    if (!this.config || !this.hass) return nothing;
    const all = this._items.map((item) => this._read(item)).sort((a, b) => a.order - b.order || (a.going?.daysLeft ?? 1e9) - (b.going?.daysLeft ?? 1e9) || a.name.localeCompare(b.name));
    if (!all.length) return this.quiet("mdi:battery-off-outline", "No batteries found", "");
    const low = all.filter((read) => read.level === "warning" || read.level === "alarm");
    const must = all.filter((read) => read.level !== "normal" || read.offline);
    const shown = this._all ? all : all.slice(0, Math.max(Number(this.config.show) || 0, must.length));
    const rest = all.length - shown.length;
    const least = Math.min(...all.slice(shown.length).map((read) => read.value ?? 100));
    return html`<ha-card>
      ${this.head({ side: low.length ? this.counts([{ level: low.some((r) => r.level === "alarm") ? "alarm" : "warning", text: `${low.length} to change` }]) : `${all.length} OK` })}
      <div class="rows">${shown.map((read) => this._line(read))}</div>
      ${rest || this._all ? html`<button class="more" .press=${{ tap: () => (this._all = !this._all) }}>${this._all ? "Show fewer" : `${rest} more, all at ${Math.round(least)}% or better`}</button>` : nothing}
    </ha-card>`;
  }

  static styles = [
    ...PackCard.styles,
    css`
      .value {
        min-width: 44px;
        text-align: end;
        font-weight: 500;
      }
    `,
  ];
}
