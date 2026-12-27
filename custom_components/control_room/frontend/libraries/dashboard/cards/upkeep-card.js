// cr-upkeep: jobs that come round, the next one first: when it's due, when it was last done and by whom, and one
// button that does the whole of "done" (runs your reset, checks that it took, writes it in the log).
//
//   type: custom:cr-upkeep
//   title: Upkeep
//   entities:
//     - { entity: counter.furnace_filter, done: script.furnace_filter_done, name: Furnace filter }     days left
//     - { entity: sensor.litter_drawer, full: 100, name: Litter drawer }       says when it will be full
//     - { entity: sensor.litter_level, empty: 30 }                             and when this will be down to 30
//     - { entity: input_datetime.vpn_paid, name: VPN, soon_days: 30 }          a date
//   include: [{ label: reminders, domain: counter }]
//
// Without `done`, a counter is simply set back to its start.

import { PackCard, css, html, nothing } from "../kit/card.js";
import { shareBar } from "../kit/draw.js";
import { domainOf, isAway, listed, nameOf } from "../kit/entities.js";
import { count, decimal, entity, form, include, list, row, text, yes } from "../kit/form.js";
import { ago, date, day, dayStart, isNumeric, isOffline, isTime, plural, sentence, span, stateText } from "../kit/format.js";
import { job, urgency } from "../models/upkeep.js";

const ORDER = { due: 0, soon: 1, unknown: 2, fine: 3 };

export class UpkeepCard extends PackCard {
  static properties = { ...PackCard.properties, _all: { state: true } };
  static defaults = { title: "Upkeep" };
  static home = true;

  static getStubConfig(hass) {
    const found = Object.keys(hass?.states ?? {}).filter((id) => id.startsWith("counter."));
    return { title: "Upkeep", entities: found.slice(0, 4).map((id) => ({ entity: id })) };
  }

  static getConfigForm() {
    return form(
      [
        text("title", "Title"),
        list(
          "entities",
          "Jobs",
          row(
            entity("done", "“Done” runs this (empty: sets the counter back)", { domain: ["script", "automation", "button", "input_button", "scene"] }),
            text("what", "What to do, in a few words"),
            decimal("full", "It fills up: due at"),
            decimal("empty", "It runs out: due at"),
            count("every", "Comes round every", { max: 3650, unit: "days" }),
            count("soon_days", "Blue this many days before", { max: 365, unit: "days" }),
          ),
          { note: "entity" },
        ),
        include("Also find by itself"),
        yes("fold", "Only show what's due or coming up; fold the rest"),
      ],
      { entities: "A counter of days left, a date, or a level that fills or runs out." },
    );
  }

  get _items() {
    return listed(this.hass, this.config).filter((item) => !isAway(this.hass, item.entity));
  }

  load() {
    const levels = this._items.map((item) => item.entity).filter((id) => domainOf(id) !== "counter" && isNumeric(this.hass.states[id]) && !isTime(this.hass.states[id]));
    if (levels.length) this.pull("_series", "history.trend", { entities: levels, hours: 24 * 14, points: 340 });
  }

  _lastDone(id) {
    const entries = this.home.journal.filter((entry) => entry.about === id && entry.kind === "done");
    return entries[entries.length - 1] ?? null;
  }

  async _done(item, name) {
    this._open = undefined;
    const id = item.entity;
    const before = this.hass.states[id];
    const runs = item.done;
    let answer;
    if (runs) {
      const domain = domainOf(runs);
      answer = await this.send(runs, domain === "automation" ? "run" : domain.includes("button") ? "press" : "run", { key: id, doing: "Marking it done…" });
      // the script said yes; see that the count really went back
      if (answer.result === "done" && domainOf(id) === "counter") {
        const reset = await this.ask("control.call", { action: "homeassistant.update_entity", target: { entity_id: id }, entity: id, expect: { notStates: [before.state] }, timeoutMs: 6000 });
        if (reset?.result === "no_response" && Number(before.state) < Number(before.attributes.initial ?? 0)) {
          this._works.set(id, { text: "It ran, but the count didn't go back", level: "warning" });
          this.requestUpdate();
        }
      }
    } else if (domainOf(id) === "counter") answer = await this.send(id, "reset", { doing: "Marking it done…" });
    else answer = { result: "done" };
    if (answer.result === "done" || answer.result === "sent") {
      const entry = await this.ask("journal.add", { text: `${name}: done`, kind: "done", about: id });
      if (entry) this.say(`${name} is done`, domainOf(id) === "counter" ? () => (this.send(id, "set", { value: Number(before.state) }), this.ask("journal.remove", { id: entry.id })) : null);
    }
  }

  _due(found, item) {
    if (found.kind === "level") {
      const what = item.full !== undefined && item.full !== "" ? "full" : "down to its limit";
      if (found.days === 0) return item.full !== undefined && item.full !== "" ? "Full" : "Low";
      return found.days === null ? stateText(this.hass, this.hass.states[item.entity]) : sentence(found.at < dayStart(Date.now()) + 86400000 ? `${what} today` : `${what} in about ${plural(Math.max(1, Math.round(found.days)), "day")}`);
    }
    if (found.days === null) return "Can't tell";
    if (found.days === 0) return "Due now";
    const days = Math.ceil(found.days);
    return days <= 13 ? `${plural(days, "day")} left, ${day(found.at, this.hass)}` : `${days < 60 ? plural(days, "day") : span(days * 86400000)} left, ${date(found.at, this.hass)}`;
  }

  _options(item, found, name, state) {
    const id = item.entity;
    const last = this._lastDone(id);
    const counter = domainOf(id) === "counter";
    return html`<div class="full">
        ${item.what ? html`<b>${item.what}.</b> ` : nothing}${last ? html`Last done <b>${date(Date.parse(last.at), this.hass)}</b>${last.by ? ` by ${last.by.split(" ")[0]}` : ""}, ${ago(Date.parse(last.at))}. ` : nothing}${found.every ? `Every ${plural(Math.round(found.every), "day")}.` : ""}
        ${counter ? nothing : html` Now ${stateText(this.hass, state)}.`}
      </div>
      ${counter || item.done ? this.button("Hold: it's done", { hold: () => this._done(item, name), confirm: true, tap: this.hint(`mark ${name} as done`) }, { icon: "mdi:check", cls: "act on" }) : this.button("Log it as done", { tap: () => this._done(item, name) }, { icon: "mdi:check" })}
      ${counter ? [3, 7].map((n) => this.button(`Remind me in ${n} days`, { tap: () => ((this._open = undefined), this.send(id, "set", { value: n, doing: "Putting it off…" })) }, { icon: "mdi:clock-plus-outline" })) : nothing}
      ${this.button("Details", { tap: () => this.details(id) }, { icon: "mdi:information-outline" })}`;
  }

  render() {
    if (!this.config || !this.hass) return nothing;
    const all = this._items
      .map((item) => {
        const state = this.state(item.entity);
        const found = isOffline(state) ? job(item, null) : job(item, state, { series: this._series?.[item.entity] });
        const when = isOffline(state) ? "unknown" : urgency(found, { soonDays: item.soon_days === undefined || item.soon_days === "" ? null : Number(item.soon_days) });
        return { item, state, found, when, name: nameOf(this.hass, item.entity, item.name).replace(/\s*(counter|countdown)$/i, "") };
      })
      .sort((a, b) => ORDER[a.when] - ORDER[b.when] || (a.found.days ?? 1e9) - (b.found.days ?? 1e9) || a.name.localeCompare(b.name));
    if (!all.length) return this.quiet("mdi:wrench-clock", "No jobs yet", "Edit this card to add some");
    const due = all.filter((entry) => entry.when === "due");
    const near = all.filter((entry) => entry.when !== "fine");
    const shown = this.config.fold && !this._all ? near : all;
    const next = all.find((entry) => entry.when !== "due" && entry.found.days !== null);
    return html`<ha-card>
      ${this.head({ side: due.length ? this.counts([{ level: "warning", text: `${due.length} due` }]) : "Nothing due" })}
      ${shown.length ? nothing : this.row({ icon: "mdi:check-circle-outline", name: "Nothing due", text: next ? `Next: ${next.name}, ${this._due(next.found, next.item)}` : "" })}
      <div class="rows">
        ${shown.map(({ item, state, found, when, name }) => {
          const work = this.work(item.entity);
          const level = work?.level === "warning" || when === "due" ? "warning" : when === "soon" ? "advisory" : "normal";
          return this.row({
            icon: item.icon,
            state,
            level,
            offline: isOffline(state),
            busy: work?.level === "busy",
            name,
            text: work ? work.text : isOffline(state) ? "Not reporting" : html`${this._due(found, item)}${found.share === null ? nothing : html`<span class="used">${shareBar(found.share, level)}</span>`}`,
            press: { tap: () => this.toggleOpen(item.entity) },
            title: "Tap when it's done",
            acts: when === "due" && !work ? this.button("Done", { hold: () => this._done(item, name), confirm: true, tap: this.hint(`mark ${name} as done`) }, { cls: "act", label: `Hold to mark ${name} as done` }) : nothing,
            drawer: this._open === item.entity ? this._options(item, found, name, state) : nothing,
          });
        })}
      </div>
      ${this.config.fold && all.length > near.length ? html`<button class="more" .press=${{ tap: () => (this._all = !this._all) }}>${this._all ? "Show fewer" : `${all.length - near.length} not due · show`}</button>` : nothing}
    </ha-card>`;
  }

  static styles = [
    ...PackCard.styles,
    css`
      .used {
        display: block;
        max-width: 260px;
        margin-top: 5px;
      }
      .row .text .msg {
        display: block;
      }
    `,
  ];
}
