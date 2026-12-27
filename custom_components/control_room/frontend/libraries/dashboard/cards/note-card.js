// cr-note: words that stay out of the way: a note that folds to its title, and stays folded for you on every device.
// Live values need no template: "The loop is at [[sensor.loop_estimate]]".
//
//   type: custom:cr-note
//   title: How recirculation decides
//   icon: mdi:information-outline
//   folded: true                     starts folded, until you open it
//   text: |
//     It runs when someone comes near and the loop is under [[input_number.call_below]].
//     - **Bath mode** holds it hot for an hour
//     - [Its settings](/control-room/recirc)

import { PackCard, css, html, nothing } from "../kit/card.js";
import { LEVEL_OPTIONS, choose, form, icon, longText, text, yes } from "../kit/form.js";
import { stateText } from "../kit/format.js";
import { blocks } from "../kit/words.js";

const slug = (words) => String(words ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40);

export class NoteCard extends PackCard {
  static properties = { ...PackCard.properties, _folded: { state: true } };
  static defaults = { icon: "mdi:information-outline" };

  static getStubConfig() {
    return { title: "Good to know", text: "Write something here. **Bold**, lists and live values like [[sun.sun]] work." };
  }

  static getConfigForm() {
    return form(
      [
        text("title", "Title"),
        icon("icon", "Icon"),
        longText("text", "Text"),
        yes("folded", "Starts folded (each person's choice is remembered)"),
        choose("level", "Colour", LEVEL_OPTIONS),
      ],
      { text: "**Bold**, - lists, [links](/path), and live values: [[sensor.name]]" },
    );
  }

  setConfig(config) {
    super.setConfig(config);
    this._folded = Boolean(this.config.title && this.config.folded);
    if (!this.config.title) return;
    this.cr
      .request("mine.get", { key: this._key })
      .then((mine) => {
        if (typeof mine === "boolean") this._folded = mine;
      })
      .catch(() => {});
  }

  get _key() {
    return `note:${slug(this.config.title)}`;
  }

  _toggle() {
    this._folded = !this._folded;
    const usual = Boolean(this.config.folded);
    // only what differs from the card's own setting is worth remembering
    this.cr.request("mine.set", { key: this._key, value: this._folded === usual ? null : this._folded }).catch(() => {});
  }

  _value({ entity, attribute }) {
    const state = this.state(entity);
    const said = !state ? `${entity}?` : attribute ? (this.hass.formatEntityAttributeValue?.(state, attribute) ?? String(state.attributes[attribute] ?? "—")) : stateText(this.hass, state);
    return html`<button class="live" .press=${{ tap: () => this.details(entity) }}>${said}</button>`;
  }

  _parts(parts) {
    return parts.map((part) => {
      if (typeof part === "string") return part;
      if (part.entity) return this._value(part);
      if (part.bold) return html`<b>${this._parts(part.bold)}</b>`;
      if (part.code) return html`<code>${part.code}</code>`;
      return part.link.startsWith("/") ? html`<button class="link" .press=${{ tap: () => this.page(part.link) }}>${part.text}</button>` : html`<a href=${part.link} target="_blank" rel="noreferrer">${part.text}</a>`;
    });
  }

  render() {
    if (!this.config || !this.hass) return nothing;
    const { title, level } = this.config;
    const body = html`<div class="body">${blocks(this.config.text).map((block) => (block.list ? html`<ul>${block.list.map((point) => html`<li>${this._parts(point)}</li>`)}</ul>` : html`<p>${this._parts(block.p)}</p>`))}</div>`;
    return html`<ha-card class=${level && level !== "normal" ? level : ""}>
      ${
        title
          ? html`<button class="head" aria-expanded=${this._folded ? "false" : "true"} .press=${{ tap: () => this._toggle() }}>
              ${this.config.icon ? html`<ha-icon .icon=${this.config.icon}></ha-icon>` : nothing}<span class="title">${title}</span><span class="side"></span><ha-icon class="chev" .icon=${this._folded ? "mdi:chevron-down" : "mdi:chevron-up"}></ha-icon>
            </button>`
          : nothing
      }
      ${this._folded ? nothing : body}
    </ha-card>`;
  }

  static styles = [
    ...PackCard.styles,
    css`
      ha-card.advisory,
      ha-card.warning,
      ha-card.alarm {
        background: color-mix(in srgb, var(--level) 12%, var(--ha-card-background, var(--card-background-color)));
      }
      ha-card.advisory .head > ha-icon:first-child,
      ha-card.warning .head > ha-icon:first-child,
      ha-card.alarm .head > ha-icon:first-child {
        color: var(--level);
      }
      .head {
        padding-bottom: 2px;
      }
      .body {
        padding: 2px 8px 6px;
        font-size: 0.875rem;
        line-height: 1.5;
      }
      p {
        margin: 0 0 8px;
      }
      p:last-child,
      ul:last-child {
        margin-bottom: 0;
      }
      ul {
        margin: 0 0 8px;
        padding-inline-start: 20px;
      }
      b {
        font-weight: 500;
      }
      code {
        padding: 1px 5px;
        border-radius: 5px;
        background: var(--cell);
        font-size: 0.8125rem;
      }
      .live,
      .link {
        display: inline;
        padding: 0;
        border: 0;
        background: none;
        color: inherit;
        font: inherit;
        font-weight: 500;
        font-variant-numeric: tabular-nums;
        text-align: start;
      }
      .link,
      a {
        color: var(--primary-color);
      }
      .link {
        font-weight: 400;
      }
    `,
  ];
}
