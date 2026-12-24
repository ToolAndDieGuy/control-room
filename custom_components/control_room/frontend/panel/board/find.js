// Find and replace across the whole dashboard: every place that has the text, tick which to change, change them at once.

import { LitElement, css, html, nothing } from "../../vendor/lit.js";
import { describePath, namer } from "../../core/describe.js";
import { findText } from "../../core/edits.js";
import { action, kitStyles, plural } from "../kit.js";
import { panelHead, partStyles, tell } from "./parts.js";

const SHOWN = 200;

class BoardFind extends LitElement {
  static properties = {
    hass: { attribute: false },
    config: { attribute: false },
    working: { type: String },
    _find: { state: true },
    _with: { state: true },
    _off: { state: true }, // paths unticked
  };

  constructor() {
    super();
    this._find = "";
    this._with = "";
    this._off = new Set();
  }

  firstUpdated() {
    this.renderRoot.querySelector("input")?.focus();
  }

  render() {
    const hits = this._find.length > 1 ? findText(this.config, this._find) : [];
    const chosen = hits.filter((h) => !this._off.has(h.path));
    const count = chosen.reduce((n, h) => n + h.count, 0);
    const nameOf = namer(this.hass?.states);
    return html`
      ${panelHead(this, "Find and replace", "Across every view, including templates")}
      <label class="field"
        ><span>Find (exactly as written, capitals too)</span
        ><input type="search" .value=${this._find} @input=${(e) => ((this._find = e.target.value), (this._off = new Set()))}
      /></label>
      <label class="field"
        ><span>Replace with</span><input type="text" .value=${this._with} @input=${(e) => (this._with = e.target.value)}
      /></label>
      ${this._find.length > 1 ? html`<h3>${hits.length ? `Found in ${plural(hits.length, "place")}` : "Not found anywhere"}</h3>` : nothing}
      <div class="group">
        ${hits.slice(0, SHOWN).map((h) => {
          const at = describePath(this.config, h.path, nameOf);
          return html`<div class="hit">
            <input
              type="checkbox"
              aria-label="Change it in ${at.text}"
              .checked=${!this._off.has(h.path)}
              @change=${(e) => {
                const off = new Set(this._off);
                if (e.target.checked) off.delete(h.path);
                else off.add(h.path);
                this._off = off;
              }}
            />
            <button class="where" @click=${() => tell(this, "cr-show", { path: at.cardPath, view: at.viewIndex })}>
              ${at.text}
              <span class="id">${h.before}<mark>${h.match}</mark>${h.after}${h.count > 1 ? ` (${h.count} times)` : ""}</span>
            </button>
          </div>`;
        })}
        ${hits.length > SHOWN ? html`<div class="sub">… and ${hits.length - SHOWN} more, ticked too</div>` : nothing}
      </div>
      <div class="foot buttons">
        ${action({
          primary: true,
          icon: "mdi:find-replace",
          label: chosen.length ? `Replace in ${plural(chosen.length, "place")}` : "Replace",
          disabled: !count || this._with === this._find || Boolean(this.working),
          run: () => tell(this, "cr-replace-text", { find: this._find, replacement: this._with, paths: chosen.map((h) => h.path) }),
        })}
        ${action({ label: "Close", run: () => tell(this, "cr-back") })}
      </div>
    `;
  }

  static styles = [
    kitStyles,
    partStyles,
    css`
      .hit {
        display: flex;
        align-items: center;
        gap: 12px;
        min-height: 48px;
      }
      .where {
        flex: 1;
        min-width: 0;
        padding: 4px 0;
        border: none;
        background: none;
        color: inherit;
        font: inherit;
        text-align: left;
        cursor: pointer;
      }
      .id {
        display: block;
        font-family: var(--ha-font-family-code, monospace);
      }
      mark {
        background: color-mix(in srgb, var(--primary-color) 35%, transparent);
        color: inherit;
      }
    `,
  ];
}

if (!customElements.get("cr-board-find")) customElements.define("cr-board-find", BoardFind);
