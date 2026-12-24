// Small pieces the Board's panels share.

import { css, html, nothing } from "../../vendor/lit.js";
import { icon } from "../kit.js";

/** Tell the Board what the person chose. */
export const tell = (el, name, detail = {}) => el.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));

export const LEVEL_ICON = { warning: "mdi:alert-outline", advisory: "mdi:information-outline", normal: "mdi:tray" };

/** The top of a side panel: back, and what it's about. */
export const panelHead = (el, title, sub = "") =>
  html`<div class="head">
    <button class="icon" aria-label="Back" title="Back" @click=${() => tell(el, "cr-back")}>${icon("mdi:arrow-left", 24)}</button>
    <div>
      <h2>${title}</h2>
      ${sub ? html`<div class="sub">${sub}</div>` : nothing}
    </div>
  </div>`;

/**
 * Home Assistant's entity picker, or a plain box with suggestions where it isn't available.
 * options: {hass, ready, value, domains, label, onPick}
 */
export function entityPicker({ hass, ready, value = "", domains = null, label = "Choose an entity", onPick }) {
  if (ready) {
    return html`<ha-entity-picker
      .hass=${hass}
      .value=${value}
      .includeDomains=${domains ?? undefined}
      .label=${label}
      @value-changed=${(e) => {
        e.stopPropagation();
        onPick(e.detail.value || "");
      }}
    ></ha-entity-picker>`;
  }
  const ids = Object.keys(hass?.states ?? {}).filter((id) => !domains || domains.includes(id.split(".")[0]));
  return html`<label class="field"
      ><span>${label}</span><input type="text" list="cr-entities" .value=${value} @change=${(e) => onPick(e.target.value.trim())}
    /></label>
    <datalist id="cr-entities">${ids.map((id) => html`<option value=${id}></option>`)}</datalist>`;
}

export const partStyles = css`
  :host {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .head {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-left: -8px;
  }
  h2 {
    margin: 0;
    font-size: 1.15rem;
    font-weight: 500;
    line-height: 1.3;
    overflow-wrap: anywhere;
  }
  h3 {
    margin: 0;
    font-size: 1rem;
    font-weight: 500;
  }
  .sub {
    color: var(--secondary-text-color);
    font-size: 0.875rem;
    line-height: 1.4;
    overflow-wrap: anywhere;
  }
  .group {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .choice {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 48px;
    padding: 6px 12px;
    box-sizing: border-box;
    border: 1px solid var(--divider-color);
    border-radius: 12px;
    background: none;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .choice > div {
    min-width: 0;
    flex: 1;
  }
  .choice[aria-pressed="true"],
  .choice[aria-checked="true"] {
    border-color: var(--primary-color);
    box-shadow: inset 0 0 0 1px var(--primary-color);
  }
  .choice ha-icon {
    color: var(--secondary-text-color);
    flex: none;
  }
  .id {
    color: var(--secondary-text-color);
    font-size: 0.8rem;
    overflow-wrap: anywhere;
  }
  .foot {
    position: sticky;
    bottom: -16px;
    margin: 0 -16px -16px;
    padding: 12px 16px;
    background: var(--cr-panel, var(--card-background-color));
    border-top: 1px solid var(--divider-color);
    z-index: 2;
  }
  .note {
    padding: 10px 12px;
    border-radius: 10px;
    background: var(--secondary-background-color);
    font-size: 0.875rem;
    line-height: 1.4;
  }
  label.line {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 44px;
    cursor: pointer;
  }
  label.line > div {
    flex: 1;
    min-width: 0;
  }
  input[type="text"],
  input[type="search"] {
    width: 100%;
    min-height: 44px;
  }
`;
