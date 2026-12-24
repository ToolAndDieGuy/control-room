// A section: add one, rename it, move it earlier or later in its view, or delete it.

import { LitElement, html, nothing } from "../../vendor/lit.js";
import { sectionTitle } from "../../core/describe.js";
import { getAt } from "../../core/util.js";
import { action, kitStyles, plural } from "../kit.js";
import { panelHead, partStyles, tell } from "./parts.js";

class BoardSection extends LitElement {
  static properties = {
    config: { attribute: false },
    path: { type: String }, // "" = a new one
    working: { type: String },
    _name: { state: true },
  };

  get _index() {
    return Number(this.path.split(".").pop());
  }

  willUpdate(changed) {
    if (changed.has("path")) this._name = this.path ? sectionTitle(getAt(this.config, this.path), this._index) : "";
  }

  firstUpdated() {
    this.renderRoot.querySelector("input")?.focus();
  }

  render() {
    const section = this.path ? getAt(this.config, this.path) : null;
    if (this.path && !section) return nothing;
    const old = section ? sectionTitle(section, this._index) : "";
    const total = this.path ? getAt(this.config, this.path.split(".").slice(0, -1)).length : 0;
    const busy = Boolean(this.working);
    const go = (what, extra = {}) => tell(this, "cr-section-do", { what, path: this.path, name: this._name.trim(), ...extra });
    return html`
      ${panelHead(this, section ? old : "Add a section", section ? plural(section.cards?.length ?? 0, "card") : "It goes at the end of this view")}
      <label class="field"
        ><span>Name</span>
        <input
          type="text"
          maxlength="80"
          .value=${this._name}
          @input=${(e) => (this._name = e.target.value)}
          @keydown=${(e) => e.key === "Enter" && this._name.trim() && go(section ? "rename" : "add")}
      /></label>
      <div class="buttons">
        ${action({
          primary: true,
          icon: section ? "mdi:check" : "mdi:plus",
          label: section ? "Rename" : "Add the section",
          disabled: busy || !this._name.trim() || this._name.trim() === old,
          run: () => go(section ? "rename" : "add"),
        })}
      </div>
      ${
        section
          ? html`<div class="buttons">
                ${action({ icon: "mdi:arrow-up", label: "Move earlier", disabled: busy || this._index === 0, run: () => go("shift", { by: -1 }) })}
                ${action({ icon: "mdi:arrow-down", label: "Move later", disabled: busy || this._index >= total - 1, run: () => go("shift", { by: 1 }) })}
              </div>
              <div class="buttons">
                ${action({ icon: "mdi:trash-can-outline", danger: true, label: "Delete this section", disabled: busy, run: () => go("delete") })}
              </div>`
          : nothing
      }
    `;
  }

  static styles = [kitStyles, partStyles];
}

if (!customElements.get("cr-board-section")) customElements.define("cr-board-section", BoardSection);
