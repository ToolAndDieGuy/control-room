// One selected card: what it is, where it is, what's wrong with it, and everything that can be done to it.

import { LitElement, css, html, nothing } from "../../vendor/lit.js";
import { cardColumns, cardName, describePath, namer, typeName } from "../../core/describe.js";
import { getAt } from "../../core/util.js";
import { action, kitStyles } from "../kit.js";
import { panelHead, partStyles, tell } from "./parts.js";
import "./live-card.js";
import "./todo.js";

const WIDTHS = [
  [6, "Small"],
  [12, "Medium"],
  ["full", "Full width"],
];

class BoardInspector extends LitElement {
  static properties = {
    ctx: { attribute: false },
    still: { type: String },
    hass: { attribute: false },
    config: { attribute: false },
    path: { type: String },
    problems: { attribute: false }, // this card's to-do items
    parked: { attribute: false }, // Set
    working: { type: String },
    phone: { type: Boolean },
  };

  _act(what) {
    tell(this, "cr-act", { what, path: this.path });
  }

  render() {
    const card = getAt(this.config, this.path);
    if (card === undefined) return nothing;
    const nameOf = namer(this.hass?.states);
    const at = describePath(this.config, this.path, nameOf);
    const badge = this.path.includes(".badges.");
    const entity = typeof card === "string" ? card : typeof card?.entity === "string" ? card.entity : null;
    const busy = Boolean(this.working);
    const b = (options) => action({ disabled: busy, ...options });
    const columns = cardColumns(card);
    const away = entity && this.parked?.has(entity);
    return html`
      ${panelHead(this, cardName(card, nameOf), `${badge ? "Badge" : typeName(card?.type)} in ${at.place}`)}
      ${
        this.phone && !this.problems?.length
          ? html`<cr-live-card
              .ctx=${this.ctx}
              .hass=${this.hass}
              .config=${card}
              .kind=${badge ? "badge" : "card"}
              .still=${this.still}
            ></cr-live-card>`
          : nothing
      }
      ${
        this.problems?.length
          ? html`<cr-board-todo
              .ctx=${this.ctx}
              .hass=${this.hass}
              .config=${this.config}
              .only=${this.problems}
              .working=${this.working}
              ?phone=${this.phone}
            ></cr-board-todo>`
          : nothing
      }
      <div class="buttons">
        ${b({ icon: "mdi:pencil", label: "Edit", primary: !this.problems?.length, run: () => this._act("edit") })}
        ${b({ icon: "mdi:content-copy", label: "Duplicate", run: () => this._act("duplicate") })}
        ${badge ? nothing : b({ icon: "mdi:arrow-right-bold-box-outline", label: "Move to…", run: () => this._act("move") })}
      </div>
      ${
        badge
          ? nothing
          : html`<div class="group">
              <h3>Width</h3>
              <div class="widths" role="group" aria-label="Width">
                ${WIDTHS.map(
                  ([value, label]) =>
                    html`<button
                      aria-pressed=${value === columns ? "true" : "false"}
                      ?disabled=${busy}
                      @click=${() => tell(this, "cr-act", { what: "width", path: this.path, columns: value })}
                    >
                      ${label}
                    </button>`,
                )}
              </div>
            </div>`
      }
      ${
        entity
          ? html`<div class="group">
                <h3>Shows</h3>
                <div>
                  ${nameOf(entity)}
                  <div class="id">${entity}</div>
                </div>
              </div>
              <label class="line">
                <div>
                  Put away while it's offline
                  <div class="sub">Its tiles hide when the device is offline, and come back with it.</div>
                </div>
                <input
                  type="checkbox"
                  class="toggle"
                  role="switch"
                  .checked=${Boolean(away)}
                  ?disabled=${busy}
                  @change=${(e) => tell(this, "cr-do", { what: "park", item: null, entity, parked: e.target.checked })}
                />
              </label>`
          : nothing
      }
      <div class="last">
        ${b({ icon: "mdi:open-in-new", plain: true, label: "Open on the dashboard", run: () => this._act("open") })}
        ${b({ icon: "mdi:trash-can-outline", danger: true, label: badge ? "Delete this badge" : "Delete this card", run: () => this._act("delete") })}
      </div>
    `;
  }

  static styles = [
    kitStyles,
    partStyles,
    css`
      .widths {
        display: flex;
        border: 1px solid var(--divider-color);
        border-radius: 22px;
        overflow: hidden;
      }
      .widths button {
        flex: 1;
        min-height: 44px;
        border: none;
        background: none;
        color: inherit;
        font: inherit;
        font-size: 0.9rem;
        cursor: pointer;
      }
      .widths button[aria-pressed="true"] {
        background: color-mix(in srgb, var(--primary-color) 24%, transparent);
        font-weight: 500;
      }
      .last {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        gap: 8px;
        padding-top: 14px;
        border-top: 1px solid var(--divider-color);
      }
    `,
  ];
}

if (!customElements.get("cr-board-inspector")) customElements.define("cr-board-inspector", BoardInspector);
