// cr-weather: the days ahead on one scale, and what to know in time: "Low of 11° on Tuesday", in your own words if you
// like ("Hard freeze: check the coop heater"). What it is right now can come from your own sensors.
//
//   type: custom:cr-weather
//   entity: weather.home
//   temperature: sensor.outside_temperature      your own reading, instead of the service's
//   days: 5
//   sun: true                                     sunrise, sunset and how long it's light
//   heads_up:                                     hard frost, heat, snow, heavy rain and strong wind when you don't say
//     - { when: low, below: 10, text: "Check the coop heater", level: warning }

import { PackCard, css, html, nothing } from "../kit/card.js";
import { nameOf } from "../kit/entities.js";
import { LEVEL_OPTIONS, choose, count, decimal, entity, form, list, text, yes } from "../kit/form.js";
import { clock, daysAway, long, number, stateParts, stateText, weekday } from "../kit/format.js";
import { daylight, headsUp, usualRules, weekRange } from "../models/weather.js";

const ICONS = { "clear-night": "weather-night", cloudy: "weather-cloudy", exceptional: "alert-circle-outline", fog: "weather-fog", hail: "weather-hail", lightning: "weather-lightning", "lightning-rainy": "weather-lightning-rainy", partlycloudy: "weather-partly-cloudy", pouring: "weather-pouring", rainy: "weather-rainy", snowy: "weather-snowy", "snowy-rainy": "weather-snowy-rainy", sunny: "weather-sunny", windy: "weather-windy", "windy-variant": "weather-windy-variant" };
const iconOf = (condition) => `mdi:${ICONS[condition] ?? "weather-cloudy"}`;
const CAN = { daily: 1, hourly: 2, twice_daily: 4 };

export class WeatherCard extends PackCard {
  static properties = { ...PackCard.properties, _daily: { state: true }, _hourly: { state: true } };
  static defaults = { days: 5, hours: true };

  static getStubConfig(hass) {
    return { entity: Object.keys(hass?.states ?? {}).find((id) => id.startsWith("weather.")) ?? "" };
  }

  static getConfigForm() {
    return form(
      [
        { ...entity("entity", "Weather", { domain: "weather" }), required: true },
        text("title", "Title"),
        entity("temperature", "Your own temperature outside", { domain: "sensor" }),
        entity("humidity", "Your own humidity outside", { domain: "sensor" }),
        count("days", "Days ahead", { min: 0, max: 10 }),
        yes("hours", "The next hours too"),
        yes("sun", "Sunrise and sunset"),
        list("heads_up", "Point out", [
          choose("when", "When", [
            ["low", "The day's low"],
            ["high", "The day's high"],
            ["rain", "Rain"],
            ["snow", "Snow"],
            ["wind", "Wind"],
            ["chance", "Chance of rain or snow (%)"],
          ]),
          decimal("below", "Is at or below"),
          decimal("above", "Is at or above"),
          text("text", "In your words (empty: ours)"),
          choose("level", "Colour", LEVEL_OPTIONS.slice(1)),
        ]),
      ],
      { heads_up: "Empty: hard frost, heat, snow, heavy rain and strong wind." },
    );
  }

  check(config) {
    if (config.entity && !String(config.entity).startsWith("weather.")) throw new Error("entity must be a weather entity");
    return config;
  }

  setConfig(config) {
    const other = this.config?.entity !== config.entity;
    super.setConfig(config);
    if (other) this._listen();
  }

  connectedCallback() {
    super.connectedCallback();
    this._listen();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this._unlisten();
  }

  load() {
    if (!this._subs?.length) this._listen();
  }

  _unlisten() {
    for (const sub of this._subs ?? [])
      Promise.resolve(sub)
        .then((s) => s?.unsubscribe?.())
        .catch(() => {});
    this._subs = [];
  }

  _listen() {
    this._unlisten();
    const id = this.config?.entity;
    const can = this.hass?.states?.[id]?.attributes?.supported_features ?? 0;
    if (!this.isConnected || !can) return;
    const ask = (type, key) =>
      this._subs.push(
        this.cr
          .request("ha.subscribe", { message: { type: "weather/subscribe_forecast", entity_id: id, forecast_type: type }, onMessage: (event) => (this[key] = event.forecast ?? []) })
          .catch(() => null),
      );
    if (can & CAN.daily) ask("daily", "_daily");
    else if (can & CAN.twice_daily) ask("twice_daily", "_daily");
    if (this.config.hours && can & CAN.hourly) ask("hourly", "_hourly");
  }

  _degrees(value) {
    return Number.isFinite(value) ? `${number(value, this.hass, 0)}°` : "—";
  }

  _dayName(ms, style = "short") {
    return daysAway(ms) === 0 ? "Today" : weekday(ms, this.hass, style);
  }

  _say(heads, units) {
    if (heads.text) return heads.text;
    const n = (decimals) => number(heads.value, this.hass, decimals);
    return (
      { low: `Low of ${n(0)}°`, high: `High of ${n(0)}°`, snow: heads.value ? `Snow, ${n(1)} ${units.precipitation}` : "Snow", rain: `${n(1)} ${units.precipitation} of rain`, wind: `Wind up to ${n(0)} ${units.wind}`, chance: `${n(0)}% chance of rain or snow` }[heads.when] ?? ""
    );
  }

  render() {
    if (!this.config || !this.hass) return nothing;
    const state = this.state(this.config.entity);
    if (!state) return this.quiet("mdi:weather-cloudy-alert", "No weather", this.config.entity ? `${this.config.entity} doesn't exist in Home Assistant` : "Edit this card to choose one");
    const a = state.attributes;
    const units = { temperature: a.temperature_unit ?? "°F", precipitation: a.precipitation_unit ?? "in", wind: a.wind_speed_unit ?? "mph" };
    const own = this.state(this.config.temperature);
    const now = own ? stateParts(this.hass, own).value : number(a.temperature, this.hass, 0);
    const wet = this.state(this.config.humidity);
    const days = (this._daily ?? []).filter((day) => day.is_daytime !== false && daysAway(Date.parse(day.datetime)) >= 0).slice(0, Number(this.config.days) || 0);
    const [lo, hi] = weekRange(days);
    const share = (v) => ((v - lo) / (hi - lo || 1)) * 100;
    const heads = headsUp(days, this.config.heads_up?.length ? this.config.heads_up : usualRules(units));
    const hours = (this._hourly ?? []).filter((hour) => Date.parse(hour.datetime) > Date.now() - 1800000).filter((_, i) => i % 3 === 0).slice(0, 8);
    const light = this.config.sun ? daylight(this.state("sun.sun")) : null;
    return html`<ha-card>
      ${this.head({ side: nothing })}
      <button class="hit now" .press=${{ tap: () => this.details(this.config.entity) }}>
        <ha-icon .icon=${iconOf(state.state)}></ha-icon>
        <span class="big">${now}°</span>
        <span class="text stack"><b>${stateText(this.hass, state)}</b><span class="msg">${[wet ? `${stateText(this.hass, wet)} humidity` : Number.isFinite(a.humidity) ? `${a.humidity}% humidity` : null, Number.isFinite(a.wind_speed) ? `wind ${number(a.wind_speed, this.hass, 0)} ${units.wind}` : null, Number.isFinite(a.apparent_temperature) ? `feels like ${this._degrees(a.apparent_temperature)}` : null].filter(Boolean).join(" · ")}</span></span>
      </button>
      ${light ? html`<button class="hit sun" .press=${{ tap: () => this.details("sun.sun") }}><ha-icon .icon=${"mdi:weather-sunset-up"} title="Sunrise"></ha-icon>${clock(light.rise, this.hass)}<ha-icon .icon=${"mdi:weather-sunset-down"} title="Sunset"></ha-icon>${clock(light.set, this.hass)}<span class="msg">${long(light.lasts)} of light</span></button>` : nothing}
      ${
        heads.length
          ? html`<div class="heads">${heads.map((h) => html`<span class="heads-up ${h.level}"><ha-icon .icon=${{ low: "mdi:snowflake", high: "mdi:thermometer-high", snow: "mdi:weather-snowy-heavy", rain: "mdi:weather-pouring", wind: "mdi:weather-windy", chance: "mdi:umbrella-outline" }[h.when]}></ha-icon><b>${this._say(h, units)}</b><span class="msg">${daysAway(Date.parse(h.day.datetime)) === 0 ? "Today" : weekday(Date.parse(h.day.datetime), this.hass, "long")}${h.days > 1 ? `, for ${h.days} days` : ""}</span></span>`)}</div>`
          : nothing
      }
      ${hours.length ? html`<div class="hours">${hours.map((hour) => html`<span><small>${clock(Date.parse(hour.datetime), this.hass).replace(":00", "")}</small><ha-icon .icon=${iconOf(hour.condition)}></ha-icon>${this._degrees(hour.temperature)}</span>`)}</div>` : nothing}
      ${
        days.length
          ? html`<div class="days">${days.map(
              (day) => html`<span class="day">${this._dayName(Date.parse(day.datetime))}</span><ha-icon .icon=${iconOf(day.condition)} title=${this.hass.formatEntityState?.(state, day.condition) ?? day.condition}></ha-icon
                ><span class="wet">${day.precipitation_probability >= 15 ? `${Math.round(day.precipitation_probability)}%` : ""}</span><span class="low">${this._degrees(day.templow)}</span
                ><span class="bar" aria-hidden="true">${Number.isFinite(day.templow) ? html`<span style="left:${share(day.templow)}%;right:${100 - share(day.temperature)}%"></span>` : nothing}</span><span class="high">${this._degrees(day.temperature)}</span>`,
            )}</div>`
          : Number(this.config.days) && !this._daily
            ? html`<div class="note">${(a.supported_features ?? 0) & (CAN.daily | CAN.twice_daily) ? "Waiting for the forecast…" : `${nameOf(this.hass, this.config.entity)} gives no forecast`}</div>`
            : nothing
      }
    </ha-card>`;
  }

  static styles = [
    ...PackCard.styles,
    css`
      .now {
        width: 100%;
        border-radius: var(--in);
        cursor: pointer;
      }
      .now > ha-icon {
        --mdc-icon-size: 36px;
        color: var(--quiet);
      }
      .now .big {
        font-size: 1.75rem;
      }
      .sun {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 2px 6px;
        width: 100%;
        min-height: 0;
        padding-top: 2px;
        padding-bottom: 8px;
        border-radius: var(--in);
        font-size: 0.875rem;
        font-variant-numeric: tabular-nums;
        --mdc-icon-size: 18px;
      }
      .sun ha-icon {
        color: var(--quiet);
      }
      .sun ha-icon ~ ha-icon {
        margin-inline-start: 8px;
      }
      .sun .msg {
        margin-inline-start: 8px;
      }
      .heads {
        display: grid;
        gap: 4px;
        padding: 2px 0 6px;
      }
      .heads-up {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0 8px;
        padding: 6px 12px;
        border-radius: var(--in);
        background: color-mix(in srgb, var(--level) 14%, transparent);
        font-size: 0.875rem;
        --mdc-icon-size: 18px;
      }
      .heads-up ha-icon {
        color: var(--level);
      }
      .heads-up b {
        font-weight: 500;
      }
      .hours {
        display: flex;
        justify-content: space-between;
        gap: 4px;
        padding: 6px 12px 10px;
        overflow: hidden;
        font-size: 0.875rem;
        font-variant-numeric: tabular-nums;
        --mdc-icon-size: 20px;
      }
      .hours span {
        display: grid;
        justify-items: center;
        gap: 3px;
      }
      .hours ha-icon {
        color: var(--quiet);
      }
      small {
        font-size: 0.75rem;
        color: var(--quiet);
      }
      .days {
        display: grid;
        grid-template-columns: auto auto 40px auto minmax(60px, 1fr) auto;
        align-items: center;
        gap: 0 10px;
        padding: 0 12px 4px;
        font-size: 0.875rem;
        font-variant-numeric: tabular-nums;
        --mdc-icon-size: 20px;
      }
      .days > * {
        min-height: 32px;
        display: flex;
        align-items: center;
      }
      .days ha-icon,
      .low,
      .wet {
        color: var(--quiet);
      }
      .wet {
        font-size: 0.75rem;
      }
      .low,
      .high {
        justify-content: flex-end;
      }
      .days .bar {
        position: relative;
        display: block;
        min-height: 6px;
        height: 6px;
        border-radius: 3px;
        background: color-mix(in srgb, var(--primary-text-color) 9%, transparent);
      }
      .bar span {
        position: absolute;
        top: 0;
        bottom: 0;
        min-width: 6px;
        border-radius: 3px;
        background: color-mix(in srgb, var(--primary-text-color) 55%, transparent);
      }
    `,
  ];
}
