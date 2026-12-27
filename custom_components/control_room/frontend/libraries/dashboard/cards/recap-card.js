// cr-recap: since you last looked: which alarms came and went, what opened and ran, what others noted or got done.
// It knows when you were last here (you, not the screen), and hides itself when there's nothing to tell.
//
//   type: custom:cr-recap
//   alarms: sensor.control_room_alarms
//   entities: [cover.garage_door, lock.front_door, { entity: binary_sensor.engine, name: Generator }]
//   at_most: 72                       hours it looks back at most

import { PackCard, html, nothing } from "../kit/card.js";
import { isAway, items, nameOf, ownSensor, startsOf } from "../kit/entities.js";
import { count, entity, form, list, row, text, yes } from "../kit/form.js";
import { HOUR, ago, long, plural, when } from "../kit/format.js";
import { happened } from "../kit/happened.js";
import { isOn } from "../kit/on.js";
import { cameAndWent, readAlarms } from "../models/alarms.js";
import { cameOn, visit } from "../models/visit.js";

const KEY = "visit";

export class RecapCard extends PackCard {
  static properties = { ...PackCard.properties, _from: { state: true }, _dismissed: { state: true } };
  static defaults = { title: "Since you last looked", alarms: "sensor.control_room_alarms", at_most: 72, hide_empty: true };
  static home = true;

  static getStubConfig(hass) {
    const found = Object.keys(hass?.states ?? {}).filter((id) => /^(cover|lock)\./.test(id));
    return { entities: found.slice(0, 4).map((id) => ({ entity: id })) };
  }

  static getConfigForm() {
    return form([
      text("title", "Title"),
      entity("alarms", "Alarm list", { domain: "sensor" }),
      list("entities", "Also tell when these opened, ran or came on", row()),
      count("at_most", "Looks back at most", { min: 1, max: 240, unit: "h" }),
      yes("hide_empty", "Hide the card when there's nothing to tell"),
    ]);
  }

  async load() {
    if (this._from === undefined) {
      this._from = null;
      const stored = await this.cr.request("mine.get", { key: KEY }).catch(() => null);
      const { from, store } = visit(stored, Date.now());
      this._from = from;
      this._store = store;
      this._written = 0;
    }
    if (!this._store) return;
    // still here: move "last seen" along, but not every minute
    if (Date.now() - this._written > 5 * 60000) {
      this._written = Date.now();
      this._store = { ...this._store, last: Date.now() };
      this.cr.request("mine.set", { key: KEY, value: this._store }).catch(() => {});
    }
    if (!this._from || this._dismissed) return;
    const hours = Math.min(Number(this.config.at_most) || 72, Math.max(1, Math.ceil((Date.now() - this._from) / HOUR)));
    if (this.config.alarms) this.pull("_rows", "history.items", { entity: this.config.alarms, hours });
    const ids = items(this.config.entities).map((item) => item.entity);
    const own = ownSensor(this.hass);
    if (own) ids.push(own);
    if (ids.length) this.pull("_states", "history.states", { entities: ids, hours });
  }

  _dismiss() {
    this._dismissed = true;
    this._store = { last: Date.now(), from: Date.now() };
    this.cr.request("mine.set", { key: KEY, value: this._store }).catch(() => {});
  }

  _lines(from) {
    const lines = [];
    const now = new Set(readAlarms(this.state(this.config.alarms)).items.map((item) => item.key));
    for (const record of this._rows ? cameAndWent(this._rows, { starts: startsOf(this._states?.[ownSensor(this.hass)]) }) : []) {
      if (!record.times || (record.last ?? 0) < from) continue;
      const still = now.has(record.key);
      lines.push({
        t: (still && record.came) || record.last,
        order: record.p,
        icon: record.icon,
        level: still ? record.level : "normal",
        name: record.system,
        text: html`${record.message} <span class="note">${record.times > 1 ? `${record.times} times` : still ? "still there" : `for ${record.stays < 60000 ? "under a minute" : long(record.stays)}`}</span>`,
        press: record.view ? { tap: () => this.page(record.view) } : record.entity ? { tap: () => this.details(record.entity) } : null,
      });
    }
    for (const item of items(this.config.entities)) {
      if (isAway(this.hass, item.entity)) continue;
      const state = this.state(item.entity);
      const found = cameOn(this._states?.[item.entity] ?? [], (s) => isOn({ entity_id: item.entity, state: s, attributes: {} }), from);
      if (!found.times) continue;
      const on = { cover: "open", lock: "unlocked", person: "home", climate: "heat", vacuum: "cleaning" }[item.entity.split(".")[0]] ?? "on";
      lines.push({
        t: found.last,
        order: 4,
        icon: item.icon,
        state,
        level: "normal",
        name: nameOf(this.hass, item.entity, item.name),
        text: `${happened(this.hass, state, on)} ${found.times === 1 ? when(found.last, this.hass) : `${found.times} times, last ${when(found.last, this.hass)}`}${found.now ? ", and still is" : ""}`,
        press: { tap: () => this.details(item.entity) },
      });
    }
    for (const entry of this.home.journal) {
      const t = Date.parse(entry.at);
      if (t < from || (entry.user_id && entry.user_id === this.hass.user?.id)) continue;
      lines.push({ t, order: 5, icon: entry.kind === "done" ? "mdi:check" : entry.kind === "missed" ? "mdi:timer-alert-outline" : "mdi:note-text-outline", level: entry.kind === "missed" ? "advisory" : "normal", name: entry.text, text: entry.by ? `by ${entry.by.split(" ")[0]}` : "", press: null });
    }
    return lines.sort((a, b) => a.order - b.order || b.t - a.t);
  }

  render() {
    if (!this.config || !this.hass) return nothing;
    const from = this._from;
    const lines = from && !this._dismissed ? this._lines(Math.max(from, Date.now() - this.config.at_most * HOUR)) : [];
    if (this.config.hide_empty) this.hide(!lines.length);
    if (!lines.length) return this.quiet("mdi:check-circle-outline", from ? "Nothing happened since" : "Welcome", from ? ago(from) : "Next time, this says what happened in between");
    return html`<ha-card>
      ${this.head({ side: html`<span title=${when(from, this.hass)}>${ago(from)}</span>${this.button("Got it", { tap: () => this._dismiss() })}` })}
      <div class="rows">
        ${lines.slice(0, 12).map((line) => this.row({ icon: line.icon, state: line.state, level: line.level, name: line.name, text: line.text, press: line.press, end: line.order < 4 ? html`<span class="since">${ago(line.t)}</span>` : nothing }))}
      </div>
      ${lines.length > 12 ? html`<div class="note">and ${plural(lines.length - 12, "more thing")}</div>` : nothing}
    </ha-card>`;
  }
}
