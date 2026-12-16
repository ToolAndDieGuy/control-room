// The Center's UI kit: the page base class and the pieces every page draws with. Home Assistant's own look (its CSS
// variables), ISA-101 colour rules (grey unless something is abnormal).

import { LitElement, css, html, nothing, unsafeCSS } from "../vendor/lit.js";
import { TOKENS_CSS, levelName } from "../core/tokens.js";
import { formatAge, formatBytes, plural } from "../core/util.js";

export { formatAge, formatBytes, plural };

export const kitStyles = css`
  :host {
    ${unsafeCSS(TOKENS_CSS)}
    display: block;
    color: var(--primary-text-color);
    font-family: var(--ha-font-family-body, Roboto, sans-serif);
  }
  .page {
    max-width: 1280px;
    margin: 0 auto;
    padding: 16px;
    display: grid;
    gap: 16px;
  }
  .grid {
    display: grid;
    gap: 12px;
    grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  }
  .cols {
    display: grid;
    gap: 16px;
    grid-template-columns: minmax(260px, 340px) 1fr;
    align-items: start;
  }
  :host([narrow]) .cols {
    grid-template-columns: 1fr;
  }
  .surface {
    background: var(--ha-card-background, var(--card-background-color, #fff));
    border: var(--ha-card-border-width, 1px) solid var(--ha-card-border-color, var(--divider-color, #e0e0e0));
    border-radius: var(--cr-radius);
    box-shadow: var(--ha-card-box-shadow, none);
  }
  .section {
    padding: 12px 16px 16px;
  }
  .section > h2,
  .section > header h2 {
    margin: 4px 0 8px;
    font-size: 1.05rem;
    font-weight: 500;
  }
  .section header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
  }
  .section header .tools {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
  }
  h1 {
    font-size: 1.4rem;
    font-weight: 400;
    margin: 0;
  }
  .muted {
    color: var(--secondary-text-color);
  }
  .small {
    font-size: 0.85rem;
  }
  .mono {
    font-family: var(--ha-font-family-code, ui-monospace, monospace);
    font-size: 0.85rem;
    overflow-wrap: anywhere;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .spacer {
    flex: 1;
  }
  .empty {
    padding: 16px;
    text-align: center;
    color: var(--secondary-text-color);
  }
  .error-box {
    border-left: 4px solid var(--cr-warning);
    padding: 8px 12px;
    background: var(--secondary-background-color);
    border-radius: 6px;
  }
  button.btn {
    font: inherit;
    font-size: 0.9rem;
    font-weight: 500;
    padding: 6px 14px;
    border-radius: 18px;
    cursor: pointer;
    border: 1px solid var(--divider-color);
    background: transparent;
    color: var(--primary-text-color);
    white-space: nowrap;
  }
  button.btn.primary {
    background: var(--primary-color);
    border-color: var(--primary-color);
    color: var(--text-primary-color, #fff);
  }
  button.btn.danger {
    color: var(--error-color);
    border-color: var(--error-color);
  }
  button.btn.small {
    padding: 2px 10px;
    font-size: 0.8rem;
  }
  button.btn:disabled {
    opacity: 0.45;
    cursor: default;
  }
  button.icon {
    border: none;
    background: transparent;
    cursor: pointer;
    color: var(--secondary-text-color);
    padding: 4px;
    border-radius: 50%;
    line-height: 0;
  }
  button.icon:hover:not(:disabled) {
    color: var(--primary-text-color);
    background: var(--secondary-background-color);
  }
  button.icon:disabled {
    opacity: 0.3;
    cursor: default;
  }
  button:focus-visible,
  input:focus-visible,
  select:focus-visible,
  textarea:focus-visible,
  summary:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: 2px;
  }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 1px 9px;
    border-radius: 12px;
    font-size: 0.8rem;
    white-space: nowrap;
    background: var(--secondary-background-color, rgba(0, 0, 0, 0.05));
    color: var(--secondary-text-color);
    border: 1px solid transparent;
  }
  .chip.advisory {
    color: var(--cr-advisory);
    border-color: var(--cr-advisory);
    background: transparent;
  }
  .chip.warning {
    color: var(--cr-warning);
    border-color: var(--cr-warning);
    background: transparent;
  }
  .chip.alarm {
    color: var(--cr-alarm);
    border-color: var(--cr-alarm);
    background: transparent;
  }
  .stat {
    padding: 12px 14px;
    display: grid;
    gap: 2px;
    border-left: 4px solid transparent;
    cursor: default;
    text-align: left;
    font: inherit;
    color: inherit;
  }
  .stat.link {
    cursor: pointer;
  }
  .stat.advisory {
    border-left-color: var(--cr-advisory);
  }
  .stat.warning {
    border-left-color: var(--cr-warning);
  }
  .stat.alarm {
    border-left-color: var(--cr-alarm);
  }
  .stat .label {
    font-size: 0.8rem;
    color: var(--secondary-text-color);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .stat .value {
    font-size: 1.6rem;
    font-weight: 400;
    font-variant-numeric: tabular-nums;
  }
  .stat .sub {
    font-size: 0.85rem;
    color: var(--secondary-text-color);
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.9rem;
  }
  th {
    text-align: left;
    font-weight: 500;
    color: var(--secondary-text-color);
    font-size: 0.8rem;
    padding: 6px 8px;
    border-bottom: 1px solid var(--divider-color);
  }
  td {
    padding: 6px 8px;
    border-bottom: 1px solid var(--divider-color);
    vertical-align: top;
  }
  tr:last-child td {
    border-bottom: none;
  }
  td.num,
  th.num {
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  details {
    border-top: 1px solid var(--divider-color);
  }
  details > summary {
    cursor: pointer;
    padding: 10px 0;
    list-style: none;
    display: flex;
    align-items: center;
    gap: 8px;
    font-weight: 500;
  }
  details > summary::-webkit-details-marker {
    display: none;
  }
  details > summary::before {
    content: "▸";
    color: var(--secondary-text-color);
    transition: transform 0.15s;
  }
  details[open] > summary::before {
    transform: rotate(90deg);
  }
  details > .body {
    padding: 0 0 12px;
  }
  input[type="text"],
  input[type="number"],
  input[type="search"],
  select,
  textarea {
    font: inherit;
    color: var(--primary-text-color);
    background: var(--secondary-background-color, transparent);
    border: 1px solid var(--divider-color);
    border-radius: 8px;
    padding: 7px 10px;
    box-sizing: border-box;
    max-width: 100%;
  }
  textarea {
    width: 100%;
    font-family: var(--ha-font-family-code, ui-monospace, monospace);
    font-size: 0.85rem;
  }
  label.field {
    display: grid;
    gap: 4px;
  }
  label.field > span {
    font-size: 0.85rem;
    color: var(--secondary-text-color);
  }
  a {
    color: var(--primary-color);
  }
  .link-btn {
    background: none;
    border: none;
    padding: 0;
    color: var(--primary-color);
    cursor: pointer;
    font: inherit;
    text-align: left;
  }
  .modal {
    position: fixed;
    inset: 0;
    z-index: 9;
    display: grid;
    place-items: center;
    background: rgba(0, 0, 0, 0.45);
  }
  .modal .box {
    width: min(860px, calc(100vw - 24px));
    max-height: calc(100vh - 48px);
    overflow: auto;
    padding: 16px 20px;
    display: grid;
    gap: 12px;
  }
  .bar {
    height: 6px;
    border-radius: 3px;
    background: var(--secondary-background-color);
    overflow: hidden;
  }
  .bar > span {
    display: block;
    height: 100%;
    background: var(--cr-advisory);
  }
`;

/** Which ISA-101 level a count earns: grey at zero, else `level`. */
export const levelFor = (count, level = "advisory") => (Number(count) > 0 ? levelName(level) : "normal");

export const chip = (text, level = "normal", title = "") =>
  html`<span class="chip ${levelName(level)}" title=${title || nothing}>${text}</span>`;

export const icon = (name, size = 20) => html`<ha-icon icon=${name} style="--mdc-icon-size:${size}px"></ha-icon>`;

export function stat({ label, value, sub = "", level = "normal", onClick = null }) {
  const lvl = levelName(level);
  return onClick
    ? html`<button class="surface stat link ${lvl}" @click=${onClick}>
        <span class="label">${label}</span><span class="value">${value}</span><span class="sub">${sub}</span>
      </button>`
    : html`<div class="surface stat ${lvl}">
        <span class="label">${label}</span><span class="value">${value}</span><span class="sub">${sub}</span>
      </div>`;
}

/**
 * A page of the Center: a coordinator module of kind "ui". The shell sets ctx, hass, narrow and params, and calls
 * activate() each time the page is shown. run() wraps an action: busy state, errors shown as a toast and on the page.
 */
export class CrPage extends LitElement {
  static properties = {
    hass: { attribute: false },
    narrow: { type: Boolean, reflect: true },
    params: { attribute: false },
    busy: { state: true },
    error: { state: true },
  };

  static styles = kitStyles;

  constructor() {
    super();
    this.ctx = null;
    this.params = {};
    this.busy = null;
    this.error = null;
    this._offs = new Map();
  }

  get isAdmin() {
    return Boolean(this.hass?.user?.is_admin);
  }

  /** Called by the shell every time the page is shown; override to (re)load. */
  activate() {}

  /** Listen through the coordinator while the page is shown (once per event; dropped when the page is hidden). */
  listen(event, fn) {
    if (this._offs.has(event)) return;
    this._offs.set(event, this.ctx.on(event, fn));
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    for (const off of this._offs.values()) off();
    this._offs.clear();
  }

  request(action, payload, options) {
    return this.ctx.request(action, payload, options);
  }

  toast(message) {
    return this.ctx.request("notify.toast", { message }).catch(() => {});
  }

  confirm(options) {
    return this.ctx.request("notify.confirm", options);
  }

  async run(label, fn, { quiet = false } = {}) {
    if (this.busy) return undefined;
    this.busy = label;
    this.error = null;
    try {
      return await fn();
    } catch (err) {
      const message = err?.message ?? String(err);
      this.error = message;
      if (!quiet) this.toast(`${label}: ${message}`);
      return undefined;
    } finally {
      this.busy = null;
    }
  }

  renderError() {
    return this.error ? html`<div class="error-box">${this.error}</div>` : nothing;
  }
}
