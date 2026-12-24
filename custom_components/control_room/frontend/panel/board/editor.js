// Editing a card: the card's own settings form (Home Assistant's, Mushroom's, ...) or its code, with the board showing
// the draft as you go. Nothing is saved until Save.

import { LitElement, css, html, nothing } from "../../vendor/lit.js";
import { cardName, namer, typeName } from "../../core/describe.js";
import { action, kitStyles } from "../kit.js";
import { panelHead, partStyles, tell } from "./parts.js";
import "./live-card.js";

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

class BoardEditor extends LitElement {
  static properties = {
    ctx: { attribute: false },
    still: { type: String },
    hass: { attribute: false },
    dashboard: { attribute: false }, // the whole config (some forms ask for it)
    value: { attribute: false }, // the card as saved
    kind: { type: String },
    place: { type: String },
    isnew: { type: Boolean },
    working: { type: String },
    phone: { type: Boolean },
    _draft: { state: true },
    _form: { state: true }, // undefined = loading, null = none
    _tab: { state: true },
    _yaml: { state: true },
    _bad: { state: true },
  };

  constructor() {
    super();
    this.kind = "card";
    this._tab = "form";
  }

  async firstUpdated() {
    this._draft = typeof this.value === "string" ? { type: "entity", entity: this.value } : this.value;
    const ask = (name, payload) => this.ctx.request(name, payload, { timeout: 70000 }).catch(() => null);
    const [form, elements] = await Promise.all([
      ask("cards.editor", { config: this._draft, kind: this.kind }),
      ask("cards.elements", { names: ["ha-yaml-editor"] }),
    ]);
    this._yaml = Boolean(elements?.["ha-yaml-editor"]);
    if (form?.kind === "element") {
      try {
        form.element.hass = this.hass;
        form.element.lovelace = { config: this.dashboard, editMode: true };
        form.element.setConfig(structuredClone(this._draft));
        form.element.addEventListener("config-changed", (e) => {
          e.stopPropagation();
          this._change(e.detail.config);
        });
        this._form = form;
      } catch {
        this._form = null; // the form can't show this card (it uses something the form doesn't know): code only
      }
    } else this._form = form?.form ? form : null;
    if (!this._form) this._tab = "code";
  }

  updated(changed) {
    if (changed.has("hass") && this._form?.element) this._form.element.hass = this.hass;
  }

  _change(config) {
    if (!config || same(config, this._draft)) return;
    this._draft = config;
    tell(this, "cr-draft", { config });
  }

  _switch(tab) {
    if (tab === "form" && this._form?.element) {
      try {
        this._form.element.setConfig(structuredClone(this._draft));
      } catch (err) {
        this._bad = `The form can't show this: ${err?.message ?? err}`;
        return;
      }
    }
    this._bad = null;
    this._tab = tab;
  }

  _code() {
    if (this._yaml) {
      return html`<ha-yaml-editor
        .hass=${this.hass}
        .defaultValue=${this._draft}
        @value-changed=${(e) => {
          e.stopPropagation();
          this._bad = e.detail.isValid ? null : "This isn't valid yet; the last valid version is shown on the board.";
          if (e.detail.isValid && e.detail.value?.type) this._change(e.detail.value);
        }}
      ></ha-yaml-editor>`;
    }
    return html`<textarea
      rows="16"
      spellcheck="false"
      aria-label="The card's code"
      .value=${JSON.stringify(this._draft, null, 2)}
      @input=${(e) => {
        try {
          const value = JSON.parse(e.target.value);
          this._bad = value?.type ? null : "A card needs a type.";
          if (value?.type) this._change(value);
        } catch (err) {
          this._bad = err.message;
        }
      }}
    ></textarea>`;
  }

  render() {
    if (!this._draft) return nothing;
    const changed = this.isnew || !same(this._draft, typeof this.value === "string" ? { type: "entity", entity: this.value } : this.value);
    const tab = (id, label) =>
      html`<button role="tab" aria-selected=${this._tab === id ? "true" : "false"} @click=${() => this._switch(id)}>${label}</button>`;
    return html`
      ${panelHead(this, `${this.isnew ? "New" : "Edit"} ${cardName(this._draft, namer(this.hass?.states))}`, `${typeName(this._draft.type)} in ${this.place}`)}
      ${this.phone ? html`<cr-live-card .ctx=${this.ctx} .hass=${this.hass} .config=${this._draft} .kind=${this.kind} .still=${this.still}></cr-live-card>` : nothing}
      ${this._form ? html`<div class="tabs" role="tablist">${tab("form", "Settings")} ${tab("code", "Code")}</div>` : nothing}
      ${this._form === undefined ? html`<div class="sub">Loading this card's settings…</div>` : nothing}
      ${this._tab === "form" && this._form?.element ? html`<div class="form">${this._form.element}</div>` : nothing}
      ${
        this._tab === "form" && this._form?.form
          ? html`<ha-form
              .hass=${this.hass}
              .data=${this._draft}
              .schema=${this._form.form.schema}
              .computeLabel=${this._form.form.computeLabel ?? ((s) => s.label ?? typeName(s.name))}
              .computeHelper=${this._form.form.computeHelper}
              @value-changed=${(e) => {
                e.stopPropagation();
                this._change(e.detail.value);
              }}
            ></ha-form>`
          : nothing
      }
      ${this._tab === "code" && this._form !== undefined ? this._code() : nothing}
      ${this._bad ? html`<div class="error-box">${this._bad}</div>` : nothing}
      <div class="foot buttons">
        ${action({
          primary: true,
          icon: "mdi:check",
          label: this.isnew ? "Add to the dashboard" : "Save",
          disabled: !changed || Boolean(this._bad) || Boolean(this.working),
          run: () => tell(this, "cr-save", { config: this._draft }),
        })}
        ${action({ label: "Cancel", run: () => tell(this, "cr-back") })}
      </div>
    `;
  }

  static styles = [
    kitStyles,
    partStyles,
    css`
      .tabs {
        display: flex;
        border-bottom: 1px solid var(--divider-color);
      }
      .tabs button {
        flex: 1;
        min-height: 44px;
        border: none;
        border-bottom: 3px solid transparent;
        background: none;
        color: var(--secondary-text-color);
        font: inherit;
        cursor: pointer;
      }
      .tabs button[aria-selected="true"] {
        color: var(--primary-text-color);
        border-bottom-color: var(--primary-color);
      }
      ha-yaml-editor {
        display: block;
        min-width: 0;
      }
    `,
  ];
}

if (!customElements.get("cr-board-editor")) customElements.define("cr-board-editor", BoardEditor);
