// Replacing an entity that's gone: likely ones first, or any entity of the same kind; then everywhere at once.

import { LitElement, html, nothing } from "../../vendor/lit.js";
import { humanizeId, namer } from "../../core/describe.js";
import { suggestReplacements } from "../../core/queue.js";
import { action, kitStyles, plural } from "../kit.js";
import { entityPicker, panelHead, partStyles, tell } from "./parts.js";

class BoardReplace extends LitElement {
  static properties = {
    hass: { attribute: false },
    item: { attribute: false },
    pickers: { type: Boolean },
    working: { type: String },
    _to: { state: true },
    _likely: { state: true },
  };

  willUpdate(changed) {
    if (changed.has("item") && this.item) {
      this._likely = suggestReplacements(this.item.entity, this.hass?.states);
      this._to = "";
    }
  }

  render() {
    const nameOf = namer(this.hass?.states);
    const item = this.item;
    const n = plural(item.places.length || 1, "place");
    const show = (id) => {
      const s = this.hass?.states?.[id];
      return s ? `${s.state}${s.attributes?.unit_of_measurement ? ` ${s.attributes.unit_of_measurement}` : ""}` : "";
    };
    return html`
      ${panelHead(this, `Replace ${humanizeId(item.entity)}`, item.entity)}
      ${
        this._likely?.length
          ? html`<div class="group" role="radiogroup" aria-label="Likely replacements">
              <h3>Likely replacements</h3>
              ${this._likely.map(
                (id) =>
                  html`<button
                    class="choice"
                    role="radio"
                    aria-checked=${this._to === id ? "true" : "false"}
                    @click=${() => (this._to = id)}
                  >
                    <div>
                      ${nameOf(id)}
                      <div class="id">${id}</div>
                    </div>
                    <span>${show(id)}</span>
                  </button>`,
              )}
            </div>`
          : nothing
      }
      <div class="group">
        <h3>${this._likely?.length ? "Or choose another" : "Choose the replacement"}</h3>
        ${entityPicker({
          hass: this.hass,
          ready: this.pickers,
          value: this._likely?.includes(this._to) ? "" : this._to,
          domains: [item.entity.split(".")[0]],
          label: "Entity",
          onPick: (id) => (this._to = id),
        })}
      </div>
      <div class="group">
        <h3>What changes</h3>
        ${item.places.map((p) => html`<div class="sub">${p.text}</div>`)}
      </div>
      <div class="foot buttons">
        ${action({
          primary: true,
          icon: "mdi:swap-horizontal",
          label: `Replace in ${n}`,
          disabled: !this._to || !this.hass?.states?.[this._to] || Boolean(this.working),
          run: () => tell(this, "cr-replace", { item, to: this._to }),
        })}
        ${action({ label: "Cancel", run: () => tell(this, "cr-back") })}
      </div>
    `;
  }

  static styles = [kitStyles, partStyles];
}

if (!customElements.get("cr-board-replace")) customElements.define("cr-board-replace", BoardReplace);
