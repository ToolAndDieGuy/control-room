// my-hello-card: an example Control Room card.
//
//   type: custom:my-hello-card
//   entity: sun.sun
//   template: "{{ now().strftime('%H:%M') }}"
//
// What it shows a card library can do:
// - read Home Assistant's state (this.hass), like any card;
// - follow a live template (this.watchTemplate) — Home Assistant renders it, through the coordinator;
// - ask the coordinator for an action its library.json permits (here notify.toast) — never another module directly.
import { ControlRoomCard, TOKENS_CSS, css, html, nothing, unsafeCSS } from "/control_room/sdk.js";

export class HelloCard extends ControlRoomCard {
  static getStubConfig(hass) {
    return { entity: Object.keys(hass?.states ?? {})[0] ?? "sun.sun", template: "{{ now().strftime('%H:%M') }}" };
  }

  validateConfig(config) {
    if (config.entity && typeof config.entity !== "string") throw new Error("entity must be an entity id");
    return { name: "Hello", ...config };
  }

  setConfig(config) {
    super.setConfig(config);
    this.watchTemplate("value", this.config.template ?? null);
  }

  getGridOptions() {
    return { columns: 6, min_columns: 3 };
  }

  async _tap() {
    const state = this.config.entity ? this.hass?.states?.[this.config.entity]?.state : undefined;
    await this.cr.request("notify.toast", { message: `${this.config.name}: ${state ?? "no entity"}` });
  }

  render() {
    if (!this.config || !this.hass) return nothing;
    const state = this.config.entity ? this.hass.states[this.config.entity] : undefined;
    return html`<ha-card @click=${this._tap}>
      <div class="name">${this.config.name}</div>
      ${state ? html`<div class="state">${state.attributes.friendly_name ?? state.entity_id}: <b>${state.state}</b></div>` : nothing}
      ${this.config.template ? html`<div class="tpl">${this.templates.value ?? this.templates.valueError ?? "…"}</div>` : nothing}
    </ha-card>`;
  }

  static styles = css`
    :host {
      ${unsafeCSS(TOKENS_CSS)} display: block;
    }
    ha-card {
      padding: 12px 16px;
      cursor: pointer;
    }
    .name {
      font-weight: 500;
    }
    .state,
    .tpl {
      color: var(--secondary-text-color);
    }
  `;
}
