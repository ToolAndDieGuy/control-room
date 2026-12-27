// cr-situation: the top of the page: day and time, how the house is in one line, the weather, the sun, who's home, and
// what's running. Everything on it opens something.
//
//   type: custom:cr-situation
//   alarms: sensor.control_room_alarms
//   page: overview                        where the state of the house leads
//   weather: weather.home
//   temperature: sensor.outside           your own reading
//   people: [person.alex, { entity: person.sam, name: Dad }]     everyone Home Assistant can place, when you don't say
//   running:                              said only while it's true
//     - { entity: binary_sensor.engine, name: Generator running, icon: mdi:engine }
//     - { entity: sensor.power_source, state: Generator, name: On generator power, level: warning }
//     - { entity: sensor.washer_power, above: 50, name: Laundry }                  while it's over 50, with its value
//     - { entity: sensor.crib, state: [level1, level2], show_state: true }         what it says, instead of for how long

import { PackCard, css, html, nothing } from "../kit/card.js";
import { items, nameOf } from "../kit/entities.js";
import { LEVEL_OPTIONS, choose, decimal, entity, factList, form, icon, list, text, typed, yes } from "../kit/form.js";
import { clock, isOffline, listed, stateParts, stateText } from "../kit/format.js";
import { rank, worst } from "../kit/levels.js";
import { isOn } from "../kit/on.js";
import { applyQuiet, readAlarms, tally } from "../models/alarms.js";
import { facts } from "../models/facts.js";
import { nextOf } from "../models/next.js";

const ICON = { alarm: "mdi:alert", warning: "mdi:alert-circle-outline", advisory: "mdi:information-outline", normal: "mdi:check-circle-outline" };

export class SituationCard extends PackCard {
  static defaults = { alarms: "sensor.control_room_alarms", clock: true, sun: true };
  static home = true;

  static getStubConfig(hass) {
    return { weather: Object.keys(hass?.states ?? {}).find((id) => id.startsWith("weather.")) ?? "" };
  }

  static getConfigForm() {
    return form(
      [
        yes("clock", "Day and time"),
        entity("alarms", "Alarm list", { domain: "sensor" }),
        text("page", "Page the state of the house opens (e.g. overview)"),
        entity("weather", "Weather", { domain: "weather" }),
        entity("temperature", "Your own temperature outside", { domain: "sensor" }),
        yes("sun", "Next sunrise or sunset"),
        list("people", "People (empty: everyone it can place)", [{ ...entity("entity", "Person", { domain: "person" }), required: true }, text("name", "Name (empty: the first name)")]),
        yes("no_people", "Leave people out"),
        list(
          "running",
          "Say when this is going on",
          [
            { ...entity("entity", "Entity"), required: true },
            text("name", "Say"),
            typed("state", "While it says (empty: while it's on)", [], { multiple: true }),
            decimal("above", "Or while its value is above"),
            yes("show_state", "With what it says, instead of for how long"),
            icon("icon", "Icon"),
            choose("level", "Colour", LEVEL_OPTIONS.slice(1)),
          ],
          { note: "name" },
        ),
        factList("facts", "Always say these"),
      ],
      { running: "Shown only while it's true: for how long, or its value when it's about a number." },
    );
  }

  load() {
    this.follow([...items(this.config.running).map((item) => item.entity), ...(this.config.no_people ? [] : Object.keys(this.hass.states).filter((id) => id.startsWith("person.")))]);
  }

  _house() {
    const { alarms, page } = this.config;
    if (!alarms) return nothing;
    const { status, items: all } = readAlarms(this.state(alarms));
    const { active } = applyQuiet(all, this.home.quiet);
    const lost = status === "missing" || status === "offline";
    const level = lost ? "warning" : worst(active.map((item) => item.level));
    const loud = active.filter((item) => rank(item.level) > 1);
    const said = lost
      ? ["Alarm list not reporting", "Problems may not show here"]
      : loud.length
        ? [tally(loud).map((t) => t.text).join(", "), listed([...new Set(loud.map((item) => item.system))].slice(0, 3))]
        : ["All systems normal", active.length ? tally(active)[0].text : ""];
    return html`<button class="hit house ${level === "advisory" ? "normal" : level}" .press=${{ tap: () => (page ? this.page(page) : this.details(alarms)) }}>
      ${this.icon(ICON[level === "advisory" ? "normal" : level])}<span class="text stack"><b>${said[0]}</b><span class="msg">${said[1]}</span></span>
    </button>`;
  }

  _chip({ icon: name, state = null, words, level = "", press }) {
    return html`<button class="chip ${level}" .press=${press ?? {}}>${name || state ? html`${name ? html`<ha-icon .icon=${name}></ha-icon>` : html`<ha-state-icon .hass=${this.hass} .stateObj=${state}></ha-state-icon>`}` : nothing}<span>${words}</span></button>`;
  }

  _people() {
    if (this.config.no_people) return nothing;
    const chosen = items(this.config.people);
    const all = (chosen.length ? chosen : Object.keys(this.hass.states).filter((id) => id.startsWith("person.")).map((entity) => ({ entity })))
      .map((item) => ({ ...item, state: this.state(item.entity) }))
      .filter(({ state }) => state && (chosen.length || !isOffline(state)));
    return all.map(({ state, name: own }) => {
      const name = own || String(state.attributes.friendly_name ?? "").split(" ")[0];
      const home = state.state === "home";
      const where = home ? "home" : isOffline(state) ? "unknown" : state.state === "not_home" ? `away ${this.forHow(state)}` : `at ${stateText(this.hass, state)}`;
      return html`<button class="chip person ${home ? "" : "out"}" .press=${{ tap: () => this.details(state.entity_id) }}>
        <span class="face">${state.attributes.entity_picture ? html`<img src=${this.hass.hassUrl?.(state.attributes.entity_picture) ?? state.attributes.entity_picture} alt="" />` : name.charAt(0)}</span><span>${name} <small>${where}</small></span>
      </button>`;
    });
  }

  _going() {
    return items(this.config.running)
      .map((item) => {
        const state = this.state(item.entity);
        const words = [].concat(item.state ?? []).map(String).filter(Boolean);
        const over = item.above !== undefined && item.above !== "" && item.above !== null;
        if (!(over ? Number(state?.state) > Number(item.above) : words.length ? words.includes(state?.state) : isOn(state))) return nothing;
        const much = item.show_state ?? over ? stateText(this.hass, state) : this.forHow(state);
        return this._chip({ icon: item.icon, state, level: item.level || "advisory", words: html`${nameOf(this.hass, item.entity, item.name)} <small>${much}</small>`, press: { tap: () => this.details(item.entity) } });
      });
  }

  render() {
    if (!this.config || !this.hass) return nothing;
    const now = Date.now();
    const weather = this.state(this.config.weather);
    const own = this.state(this.config.temperature);
    const sun = this.config.sun ? nextOf(this.state("sun.sun"), now) : null;
    const degrees = own ? `${stateParts(this.hass, own).value}°` : weather ? `${Math.round(weather.attributes.temperature)}°` : "";
    const lang = this.hass.locale?.language;
    return html`<ha-card>
      <div class="top">
        ${this.config.clock ? html`<div class="clock"><span class="time">${clock(now, this.hass)}</span><span class="msg">${new Intl.DateTimeFormat(lang, { weekday: "long", month: "long", day: "numeric" }).format(now)}</span></div>` : nothing}
        ${this._house()}
      </div>
      <div class="chips">
        ${this._going()}
        ${weather || own ? this._chip({ icon: own && !weather ? "mdi:thermometer" : null, state: weather, words: html`${degrees}${weather ? html` <small>${stateText(this.hass, weather)}</small>` : nothing}`, press: { tap: () => this.details(this.config.weather || this.config.temperature) } }) : nothing}
        ${sun ? this._chip({ icon: sun.message === "Sunrise" ? "mdi:weather-sunset-up" : "mdi:weather-sunset-down", words: html`<small>${sun.message}</small> ${clock(sun.at, this.hass)}`, press: { tap: () => this.details("sun.sun") } }) : nothing}
        ${this._people()}
        ${items(this.config.facts).map((fact) => {
          const [said] = facts(this.hass, [{ ...fact, name: fact.entity ? undefined : fact.name }], (id) => this.state(id));
          return said ? this._chip({ words: html`${fact.entity ? html`<small>${nameOf(this.hass, fact.entity, fact.name)}</small> ` : nothing}${said.text}`, press: { tap: () => this.details(fact.entity) } }) : nothing;
        })}
      </div>
    </ha-card>`;
  }

  static styles = [
    ...PackCard.styles,
    css`
      .top {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px 20px;
      }
      .clock {
        padding: 4px 8px 2px;
        display: grid;
      }
      .time {
        font-size: 1.75rem;
        line-height: 1.15;
        font-variant-numeric: tabular-nums;
      }
      .house {
        flex: 1 1 240px;
        border-radius: var(--in);
        cursor: pointer;
      }
      .house.warning,
      .house.alarm {
        background: color-mix(in srgb, var(--level) 16%, transparent);
      }
      .house.alarm .icon {
        background: var(--level);
        color: #fff;
      }
      .chips {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        padding: 8px 4px 4px;
      }
      .chip {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        min-height: 36px;
        padding: 4px 14px;
        border: 0;
        border-radius: 18px;
        background: var(--cell);
        color: var(--primary-text-color);
        font: inherit;
        font-size: 0.875rem;
        font-variant-numeric: tabular-nums;
        --mdc-icon-size: 18px;
      }
      .chip ha-icon,
      .chip ha-state-icon {
        color: var(--quiet);
      }
      .chip.advisory,
      .chip.warning,
      .chip.alarm {
        background: color-mix(in srgb, var(--level) 20%, transparent);
      }
      .chip.advisory ha-icon,
      .chip.warning ha-icon,
      .chip.alarm ha-icon,
      .chip.advisory ha-state-icon,
      .chip.warning ha-state-icon,
      .chip.alarm ha-state-icon {
        color: var(--level);
      }
      small {
        font-size: 0.8125rem;
        color: var(--quiet);
      }
      .person {
        padding-inline-start: 5px;
      }
      .face {
        display: grid;
        place-items: center;
        width: 26px;
        height: 26px;
        border-radius: 50%;
        overflow: hidden;
        background: color-mix(in srgb, var(--primary-text-color) 18%, transparent);
        font-size: 0.8125rem;
        font-weight: 500;
      }
      .face img {
        width: 100%;
        height: 100%;
        object-fit: cover;
      }
      .out .face {
        opacity: 0.45;
      }
    `,
  ];
}
