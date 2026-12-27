// cr-on-now: everything that's on, room by room: for how long, by whom, and one tap to end it.
//
//   type: custom:cr-on-now
//   title: On right now
//   long_after: 6                on for more than six hours: said in blue ("since 2:10 PM")
//   entities: [switch.string_lights]          besides what the rules find
//   include: [{ domain: [light, fan] }, { domain: media_player }]        what it finds when you don't say
//   exclude: [{ entity: light.led_ring }]

import { PackCard, css, html, nothing } from "../kit/card.js";
import { allOff, control, controlStyles, isLongOn, itemOn } from "../kit/controls.js";
import { areaOf, domainOf, listed, nameOf, shortName, whoChanged } from "../kit/entities.js";
import { count, exclude, form, include, list, row, text, yes } from "../kit/form.js";
import { clock, daysAway, plural, when } from "../kit/format.js";

const USUAL = [{ domain: ["light", "fan"] }, { domain: "media_player" }];

export class OnNowCard extends PackCard {
  static defaults = { title: "On right now", long_after: 6, by_room: true };
  static home = true;

  static getStubConfig() {
    return { title: "On right now" };
  }

  static getConfigForm() {
    return form(
      [
        text("title", "Title"),
        list("entities", "Also watch these", row()),
        include("Look for (empty: lights, fans, TVs and speakers)"),
        exclude(),
        count("long_after", "Call it long after", { max: 72, unit: "h" }),
        yes("by_room", "Room by room"),
        yes("hide_empty", "Hide the card when everything is off"),
      ],
    );
  }

  /** Everything it looks at that's on (or being switched right now). */
  get _on() {
    const config = this.config.include?.length ? this.config : { ...this.config, include: USUAL };
    return listed(this.hass, config).filter((item) => itemOn(this.state(item.entity), item) || this.work(item.entity));
  }

  load() {
    this.follow(this._on.map((item) => item.entity));
  }

  _line(item, place) {
    const state = this.state(item.entity);
    const at = this.since(state);
    const lasting = isLongOn(at, this.config.long_after);
    const who = whoChanged(this.hass, state);
    const long = this.forHow(state);
    const since = lasting && !long.startsWith("over") ? `since ${daysAway(at) === 0 ? clock(at, this.hass) : when(at, this.hass)}` : long;
    return control(this, item, {
      as: "line",
      name: item.name || shortName(nameOf(this.hass, item.entity), place),
      end: html`<span class="since ${lasting ? "lasting" : ""}">${who ? html`<span class="who">by ${who} · </span>` : nothing}${since}</span>`,
    });
  }

  render() {
    if (!this.config || !this.hass) return nothing;
    const items = this._on;
    if (this.config.hide_empty) this.hide(!items.length);
    if (!items.length) return this.quiet("mdi:power-sleep", "Everything is off", "");
    const rooms = new Map();
    for (const item of items) {
      const place = this.config.by_room ? (areaOf(this.hass, item.entity)?.name ?? "Elsewhere") : "";
      rooms.set(place, [...(rooms.get(place) ?? []), item]);
    }
    const order = [...rooms].sort(([a], [b]) => (a === "Elsewhere") - (b === "Elsewhere") || a.localeCompare(b));
    const lights = items.filter((item) => domainOf(item.entity) === "light").length;
    return html`<ha-card>
      ${this.head({
        side: html`${lights && lights !== items.length ? `${items.length} on, ${plural(lights, "light")}` : `${items.length} on`}
        ${this.button("All off", { hold: () => allOff(this, items), confirm: true, tap: this.hint("turn everything off") }, { icon: "mdi:power" })}`,
      })}
      <div class="places">${order.map(
        ([place, mine]) => html`<div class="block">${
            place
              ? html`<div class="place"><span>${place}</span>${mine.length > 1 ? this.button("Off", { hold: () => allOff(this, mine), confirm: true, tap: this.hint(`turn off ${place}`) }, { cls: "plain", label: `Hold to turn off ${place}` }) : nothing}</div>`
              : nothing
          }
          <div class="rows">${mine.map((item) => this._line(item, place))}</div></div>`,
      )}</div>
    </ha-card>`;
  }

  static styles = [
    ...PackCard.styles,
    controlStyles(),
    css`
      .place {
        display: flex;
        align-items: center;
        justify-content: space-between;
        min-height: 42px;
        padding: 6px 0 0 8px;
        font-size: 0.8125rem;
        color: var(--quiet);
      }
      .places {
        columns: 2 360px;
        column-gap: 8px;
      }
      .block {
        break-inside: avoid;
      }
      .lasting {
        color: var(--cr-advisory);
      }
      @container (max-width: 420px) {
        .who {
          display: none;
        }
      }
    `,
  ];
}
