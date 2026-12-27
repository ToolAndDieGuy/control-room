// cr-log: what happened, in words: doors, locks, lights and whatever else you follow, together with the notes people
// write here and the jobs they log as done. Something that keeps flipping is one line with a count.
//
//   type: custom:cr-log
//   title: Perimeter
//   hours: 24
//   entities: [cover.garage_door, lock.front_door]       or rules under include; none at all: only the notes
//   notes: true                                          shows the operator log, with a line to write in it
//   show: 12
//
// Tap an entry for its details; a note of your own can be taken off again.

import { PackCard, css, html, nothing } from "../kit/card.js";
import { domainOf, isAway, listed, nameOf, ownSensor, personOf, startsOf } from "../kit/entities.js";
import { count, exclude, form, include, list, row, text, yes } from "../kit/form.js";
import { clock, dayStart, daysAway, date, isOffline, plural, sentence, stateText, weekday } from "../kit/format.js";
import { backAndForth, happened } from "../kit/happened.js";
import { byDay, entries, realChanges } from "../models/log.js";

const KINDS = { lock: "Locks", cover: "Doors", binary_sensor: "Sensors", light: "Lights", switch: "Switches", fan: "Switches", input_boolean: "Switches", automation: "Automations", script: "Automations", person: "People", device_tracker: "People", climate: "Climate" };
const DOORS = new Set(["door", "garage_door", "window", "opening", "garage"]);
const NOTE_ICONS = { note: "mdi:note-text-outline", done: "mdi:check", missed: "mdi:timer-alert-outline" };

export class LogCard extends PackCard {
  static properties = { ...PackCard.properties, _only: { state: true }, _all: { state: true } };
  static defaults = { hours: 24, show: 12, notes: true };
  static home = true;

  static getStubConfig(hass) {
    const found = Object.keys(hass?.states ?? {}).filter((id) => /^(lock|cover|person)\./.test(id));
    return { title: "Log", entities: found.slice(0, 6).map((entity) => ({ entity })) };
  }

  static getConfigForm() {
    return form(
      [
        text("title", "Title"),
        list("entities", "Follow these", row()),
        include(),
        exclude(),
        count("hours", "Looks back", { min: 1, max: 240, unit: "h" }),
        count("show", "How many show before folding", { min: 1, max: 200 }),
        yes("notes", "With the notes people write, and a line to write one"),
      ],
      { entities: "Leave this empty for a card of notes only." },
    );
  }

  get _items() {
    return listed(this.hass, this.config).filter((item) => !isAway(this.hass, item.entity));
  }

  load() {
    const ids = this._items.map((item) => item.entity);
    const hours = Number(this.config.hours) || 24;
    if (!ids.length) return;
    this.pull("_events", "history.events", { entities: ids, hours });
    this.pull("_before", "history.states", { entities: [...ids, ownSensor(this.hass)].filter(Boolean), hours });
  }

  // something it follows just changed: ask again shortly, instead of at the next minute
  hassChanged(hass, before) {
    if (!before || !this.config || !this.inSight || this._soon) return;
    if (!this._items.some(({ entity }) => hass.states[entity] !== before.states[entity])) return;
    this._soon = setTimeout(() => {
      this._soon = null;
      this.load();
    }, 5000);
  }

  _kind(entry) {
    if (entry.kind !== "event") return "Notes";
    if (DOORS.has(this.hass.states[entry.entity]?.attributes?.device_class)) return "Doors";
    return KINDS[domainOf(entry.entity)] ?? "Other";
  }

  _add(event) {
    event.preventDefault();
    const field = event.target.elements.namedItem("text");
    const said = field.value.trim();
    if (!said) return;
    field.value = "";
    this.ask("journal.add", { text: said, kind: "note" });
  }

  _note(entry) {
    const mine = entry.user_id === this.hass.user?.id || this.isAdmin;
    return this.row({
      icon: NOTE_ICONS[entry.kind] ?? "mdi:note-text-outline",
      level: entry.kind === "missed" ? "advisory" : "normal",
      cls: "note-line",
      name: entry.text,
      text: entry.by ? `by ${entry.by.split(" ")[0]}` : nothing,
      end: html`<span class="since">${clock(entry.t, this.hass)}</span>`,
      press: mine ? { tap: () => this.toggleOpen(entry.id) } : null,
      title: "Tap to take it off",
      drawer: this._open === entry.id ? this.button("Hold: take it off the log", { hold: () => ((this._open = undefined), this.ask("journal.remove", { id: entry.id })), confirm: true, tap: this.hint("take it off the log") }, { icon: "mdi:trash-can-outline" }) : nothing,
    });
  }

  _event(entry, names) {
    const state = this.state(entry.entity);
    const who = personOf(this.hass, entry.who) || (entry.by && entry.by !== entry.name ? entry.by : "");
    const name = names.get(entry.entity) || entry.name || nameOf(this.hass, entry.entity);
    const many = entry.n > 1;
    return this.row({
      state: state ? { ...state, state: entry.state ?? state.state } : null,
      icon: entry.icon ?? (state ? undefined : "mdi:circle-small"),
      level: "normal",
      offline: entry.state === "unavailable",
      name,
      text: many ? html`${backAndForth(this.hass, state)} <b class="often">${Math.ceil(entry.n / 2)} times</b>` : html`${entry.back ? `reports again, ${stateText(this.hass, { ...state, state: entry.state }).toLowerCase()}` : happened(this.hass, state, entry.state, entry.message)}${who ? html` <span class="by">by ${who}</span>` : nothing}`,
      end: html`<span class="since">${many ? `${clock(entry.first, this.hass)} – ` : ""}${clock(entry.t, this.hass)}</span>`,
      press: { tap: () => this.details(entry.entity) },
      title: "Tap for its history",
    });
  }

  render() {
    if (!this.config || !this.hass) return nothing;
    const items = this._items;
    const names = new Map(items.map((item) => [item.entity, item.name]));
    const hours = Number(this.config.hours) || 24;
    // a card of notes alone shows them all; next to events, only those of the same hours
    const since = items.length ? Date.now() - hours * 3600000 : 0;
    const ready = this._events && (this._before || this._beforeError);
    const all = entries(items.length && ready ? realChanges(this._events, this._before, startsOf(this._before?.[ownSensor(this.hass)])) : [], this.config.notes ? this.home.journal : [], { since }).filter((entry) => entry.kind !== "event" || !isOffline(this.hass.states[entry.entity]) || entry.state !== null);
    const kinds = [...new Set(all.map((entry) => this._kind(entry)))].sort((a, b) => (b === "Notes") - (a === "Notes") || a.localeCompare(b));
    const only = kinds.includes(this._only) ? this._only : null;
    const wanted = only ? all.filter((entry) => this._kind(entry) === only) : all;
    const show = Number(this.config.show) || 12;
    const shown = this._all || wanted.length <= show + 2 ? wanted : wanted.slice(0, show);
    const chip = (label, value) => html`<button class="chip ${only === value ? "chosen" : ""}" aria-pressed=${only === value ? "true" : "false"} .press=${{ tap: () => (this._only = value) }}>${label}</button>`;
    return html`<ha-card>
      ${this.head({ side: kinds.length > 1 ? html`<span class="chips" role="group" aria-label="Show only">${chip("All", null)}${kinds.map((kind) => chip(kind, kind))}</span>` : nothing })}
      ${this.config.notes ? html`<form class="write" @submit=${this._add}><input type="text" name="text" maxlength="500" autocomplete="off" placeholder="Write a note…" aria-label="Write a note" /><button class="btn" type="submit"><span>Add</span></button></form>` : nothing}
      ${
        shown.length
          ? byDay(shown, dayStart).map(
              ([day, mine]) => html`<div class="day">${daysAway(day) === 0 ? "Today" : daysAway(day) === -1 ? "Yesterday" : `${weekday(day, this.hass, "long")}, ${date(day, this.hass)}`}</div>
                <div class="rows">${mine.map((entry) => (entry.kind === "event" ? this._event(entry, names) : this._note(entry)))}</div>`,
            )
          : html`<div class="note">${items.length && !ready ? "Loading…" : sentence(items.length ? `nothing in the last ${plural(hours, "hour")}` : "no notes yet")}</div>`
      }
      ${shown.length < wanted.length || this._all ? html`<button class="more" .press=${{ tap: () => (this._all = !this._all) }}>${this._all ? "Show fewer" : `${wanted.length - shown.length} earlier`}</button>` : nothing}
    </ha-card>`;
  }

  static styles = [
    ...PackCard.styles,
    css`
      .row .hit {
        min-height: 42px;
        padding-block: 3px;
      }
      .row .icon {
        width: 30px;
        height: 30px;
        --mdc-icon-size: 18px;
      }
      .day {
        padding: 10px 8px 4px;
        font-size: 0.75rem;
        color: var(--quiet);
      }
      .often {
        color: var(--primary-text-color);
      }
      .note-line .text > b {
        font-weight: 400;
      }
      .write {
        display: flex;
        gap: 8px;
        padding: 0 8px 4px;
      }
      .write input {
        flex: 1;
        min-width: 0;
      }
      .chips {
        display: inline-flex;
        flex-wrap: wrap;
        justify-content: flex-end;
        gap: 2px;
      }
      .chip {
        min-height: 32px;
        padding: 2px 10px;
        border: 0;
        border-radius: 16px;
        background: none;
        color: var(--quiet);
        font: inherit;
        font-size: 0.75rem;
      }
      .chip.chosen {
        background: color-mix(in srgb, var(--primary-text-color) 12%, transparent);
        color: var(--primary-text-color);
      }
    `,
  ];
}
