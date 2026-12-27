// cr-next: what happens next, in order: schedules, timers, set times, dates and calendars together, with everything
// you've put on a timer from a card ("off at 11:42 PM") and a way to call it off.
//
//   type: custom:cr-next
//   title: Coming up
//   days: 14                         how far it looks ahead
//   show: 6                          the rest folds
//   entities:
//     - { entity: schedule.hot_water, name: Morning hot water }
//     - { entity: input_datetime.robot_restart, name: Litter robot restarts }
//     - sensor.generator_next_exercise
//     - calendar.family
//     - sun.sun

import { PackCard, html, nothing } from "../kit/card.js";
import { items, listed, nameOf } from "../kit/entities.js";
import { count, form, include, list, row, text } from "../kit/form.js";
import { ahead, clock, day, daysAway, when } from "../kit/format.js";
import { upcoming } from "../models/next.js";

const ICONS = { timer: "mdi:timer-outline", schedule: "mdi:calendar-clock", calendar: "mdi:calendar", sun: "mdi:weather-sunset", input_datetime: "mdi:clock-outline", sensor: "mdi:clock-outline" };

export class NextCard extends PackCard {
  static properties = { ...PackCard.properties, _all: { state: true } };
  static defaults = { title: "Coming up", days: 14, show: 6 };
  static home = true;

  static getStubConfig(hass) {
    const found = Object.keys(hass?.states ?? {}).filter((id) => /^(schedule|calendar|timer)\./.test(id));
    return { title: "Coming up", entities: ["sun.sun", ...found.slice(0, 4)].filter((id) => hass?.states?.[id]).map((entity) => ({ entity })) };
  }

  static getConfigForm() {
    return form(
      [
        text("title", "Title"),
        list("entities", "Things with a time", row()),
        include(),
        count("days", "Looks ahead", { min: 1, max: 365, unit: "days" }),
        count("show", "How many show before folding", { min: 1, max: 50 }),
      ],
      { entities: "Schedules, timers, dates, set times, calendars, the sun, or any sensor that is a time." },
    );
  }

  render() {
    if (!this.config || !this.hass) return nothing;
    const entries = listed(this.hass, { ...this.config, entities: items(this.config.entities) }).map((item) => ({ item, state: this.state(item.entity) }));
    const found = upcoming(entries, { days: Number(this.config.days) || 14 }).map(({ item, state, next }) => ({
      key: item.entity,
      at: next.at,
      icon: item.icon || ICONS[item.entity.split(".")[0]] || "mdi:clock-outline",
      name: next.message && item.entity.startsWith("sun.") ? next.message : nameOf(this.hass, item.entity, item.name),
      text: next.what ? next.what : next.message && !item.entity.startsWith("sun.") ? next.message : nothing,
      state,
    }));
    const timed = this.home.later.map((item) => ({ key: item.id, at: Date.parse(item.at), icon: "mdi:timer-outline", name: item.name, text: item.by ? `set by ${item.by.split(" ")[0]}` : nothing, later: item }));
    const all = [...found, ...timed].sort((a, b) => a.at - b.at);
    if (!all.length) return this.quiet("mdi:calendar-blank-outline", "Nothing coming up", `in the next ${this.config.days} days`);
    const show = Number(this.config.show) || 6;
    const shown = this._all || all.length <= show + 1 ? all : all.slice(0, show);
    return html`<ha-card>
      ${this.head({ side: nothing })}
      <div class="rows">
        ${shown.map((entry) =>
          this.row({
            icon: entry.icon,
            level: entry.later ? "advisory" : "normal",
            name: entry.name,
            text: entry.text,
            end: html`<span class="since">${daysAway(entry.at) === 0 ? html`${clock(entry.at, this.hass)}, ${ahead(entry.at)}` : daysAway(entry.at) < 7 ? when(entry.at, this.hass) : `${day(entry.at, this.hass)}, ${ahead(entry.at)}`}</span>`,
            press: entry.later ? null : { tap: () => this.details(entry.key) },
            acts: entry.later ? this.button("Cancel", { tap: () => this.ask("later.cancel", { id: entry.later.id }) }, { cls: "plain" }) : nothing,
          }),
        )}
      </div>
      ${shown.length < all.length || this._all ? html`<button class="more" .press=${{ tap: () => (this._all = !this._all) }}>${this._all ? "Show fewer" : `${all.length - shown.length} more`}</button>` : nothing}
    </ha-card>`;
  }
}
