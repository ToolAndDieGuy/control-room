// A real card from the dashboard, for looking at: Home Assistant's own card element, drawn when it comes into view.
// It's inert: pointer, touch and keyboard never reach it, so nothing here can switch a device.

import { LitElement, css, html, nothing } from "../../vendor/lit.js";
import { typeName } from "../../core/describe.js";

const EMPTY_AFTER_MS = 1500;

class LiveCard extends LitElement {
  static properties = {
    ctx: { attribute: false },
    hass: { attribute: false },
    config: { attribute: false },
    kind: { type: String }, // card | badge
    label: { type: String },
    still: { type: String }, // why the real card isn't drawn: a stand-in says it instead
    fit: { type: Boolean, reflect: true }, // fill the height the grid gives it
    _el: { state: true },
    _error: { state: true },
    _empty: { state: true },
  };

  constructor() {
    super();
    this.kind = "card";
    this.label = "";
    this._making = false;
    this._seen = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        this._seen.disconnect();
        this._near = true;
        this._make();
      },
      { rootMargin: "300px" },
    );
    this._size = new ResizeObserver(() => this._measure());
  }

  connectedCallback() {
    super.connectedCallback();
    if (!this._el) this._seen.observe(this);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this._seen.disconnect();
    this._size.disconnect();
    clearTimeout(this._timer);
  }

  async _make() {
    if (this._making || !this.ctx || this.still) return;
    this._making = true;
    try {
      const { element } = await this.ctx.request(
        "cards.host",
        { config: this.config, kind: this.kind, hass: this.hass },
        { timeout: 70000 },
      );
      const report = () => this._grid(element);
      if (this.still) return;
      element.addEventListener("card-updated", report);
      this._el = element;
      await this.updateComplete;
      this._sync();
      report();
      setTimeout(report, 400); // cards that load their code know their size a little later
      this._size.observe(this.renderRoot.querySelector(".stage"));
      this._timer = setTimeout(() => ((this._settled = true), this._measure()), EMPTY_AFTER_MS);
    } catch (err) {
      this._error = err?.message ?? String(err);
    }
  }

  _sync() {
    if (!this._el) return;
    if (this.hass && this._el.hass !== this.hass) this._el.hass = this.hass;
    const config = typeof this.config === "string" ? { type: "entity", entity: this.config } : this.config;
    if (this._drawn !== this.config) {
      this._drawn = this.config;
      this._el.config = config;
    }
  }

  _grid(element) {
    let options;
    try {
      options = element.getGridOptions?.();
    } catch {
      options = null; // a card that can't tell its size yet
    }
    if (options) this.dispatchEvent(new CustomEvent("cr-size", { detail: options, bubbles: true, composed: true }));
  }

  _measure() {
    const stage = this.renderRoot.querySelector(".stage");
    if (stage && this._settled) this._empty = stage.getBoundingClientRect().height < 8 || stage.scrollHeight < 8;
  }

  willUpdate(changed) {
    if (changed.has("still") && this.still) {
      this._el = undefined; // taken out of the page, it stops asking Home Assistant for anything
      this._making = this._settled = this._empty = false;
      this._drawn = undefined;
    }
  }

  updated(changed) {
    if (changed.has("still") && !this.still && this._near) this._make();
    if (changed.has("hass") || changed.has("config")) this._sync();
  }

  render() {
    const type = typeName(typeof this.config === "string" ? "badge" : this.config?.type);
    if (this.still) return html`<div class="stand-in">${this.label || type}<small>${this.still}</small></div>`;
    return html`${this._error ? html`<div class="stand-in">${this.label || type}<small>${this._error}</small></div>` : nothing}
      ${!this._el && !this._error ? html`<div class="stand-in waiting">${this.label || type}</div>` : nothing}
      ${this._empty ? html`<div class="stand-in">${this.label || type}<small>Nothing to show right now</small></div>` : nothing}
      <div class="stage" inert>${this._el ?? nothing}</div>`;
  }

  static styles = css`
    :host {
      display: block;
      min-width: 0;
    }
    :host([fit]),
    :host([fit]) .stage,
    :host([fit]) .stage > * {
      height: 100%;
    }
    .stage {
      pointer-events: none;
      user-select: none;
    }
    .stage > * {
      display: block;
    }
    :host([fit]) .stand-in {
      height: 100%;
    }
    .stand-in {
      display: grid;
      align-content: center;
      gap: 2px;
      min-height: 56px;
      box-sizing: border-box;
      padding: 8px 12px;
      border-radius: var(--ha-card-border-radius, 12px);
      background: var(--ha-card-background, var(--card-background-color));
      color: var(--secondary-text-color);
      font-size: 0.9rem;
      overflow: hidden;
    }
    .waiting {
      opacity: 0.6;
    }
    small {
      font-size: 0.8rem;
    }
  `;
}

if (!customElements.get("cr-live-card")) customElements.define("cr-live-card", LiveCard);
