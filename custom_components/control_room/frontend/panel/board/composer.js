// Adding to the board: choose what to show, choose a look from the house style, choose the spot. The new cards appear
// on the board as a draft while you choose.

import { LitElement, css, html, nothing } from "../../vendor/lit.js";
import { namer, typeName } from "../../core/describe.js";
import { HEADING_CARD, RECIPES, TEXT_CARD, buildCards, defaultRecipe, deviceEntities, looksFor } from "../../core/recipes.js";
import { action, icon, kitStyles, plural } from "../kit.js";
import { entityPicker, panelHead, partStyles, tell } from "./parts.js";

class BoardComposer extends LitElement {
  static properties = {
    ctx: { attribute: false },
    hass: { attribute: false },
    device: { attribute: false }, // the to-do item, when it's a new device being placed
    place: { type: String }, // where it goes, in words ("" until chosen)
    working: { type: String },
    pickers: { type: Boolean },
    _ids: { state: true },
    _look: { state: true },
    _more: { state: true },
    _all: { state: true },
    _find: { state: true },
  };

  constructor() {
    super();
    this._ids = [];
    this._look = null;
    this._find = "";
  }

  firstUpdated() {
    if (this.device) {
      const main = deviceEntities(this.device.device, this.hass?.entities).filter((e) => e.main);
      this._pick(main.slice(0, 2).map((e) => e.id));
    }
    this.ctx.request("cards.elements", { names: RECIPES.map((r) => r.needs).filter(Boolean), wait: 6000 }).then(
      (ready) => {
        this._ready = ready;
        this.requestUpdate();
      },
      () => {},
    );
  }

  get _recipe() {
    const chosen = this._looks.some((r) => r.id === this._look) ? this._look : null; // it may not fit any more
    return chosen ?? defaultRecipe(this._ids, this.hass?.states);
  }

  get _looks() {
    return looksFor(this._ids, this.hass?.states, this._ready);
  }

  _pick(ids) {
    this._ids = [...new Set(ids)];
    this._show();
  }

  _show() {
    tell(this, "cr-compose", { cards: buildCards(this._recipe, this._ids, { nameOf: namer(this.hass?.states) }) });
  }

  async _openCatalog() {
    this._more = true;
    if (this._all) return;
    const c = await this.ctx.request("cards.catalog").catch(() => null);
    this._all = c ? [...c.builtin.map((x) => ({ ...x, name: typeName(x.type) })), ...c.libraries, ...c.packs, ...c.other] : [];
  }

  _entities() {
    const nameOf = namer(this.hass?.states);
    if (this.device) {
      const found = deviceEntities(this.device.device, this.hass?.entities);
      if (!found.length) return html`<div class="note">This device has no entities to show.</div>`;
      const main = found.filter((e) => e.main);
      const rest = found.filter((e) => !e.main);
      const line = (e) =>
        html`<label class="line">
          <input
            type="checkbox"
            .checked=${this._ids.includes(e.id)}
            @change=${(ev) => this._pick(ev.target.checked ? [...this._ids, e.id] : this._ids.filter((id) => id !== e.id))}
          />
          <div>
            ${nameOf(e.id)}
            <div class="id">${e.id}</div>
          </div>
        </label>`;
      return html`${main.map(line)}
      ${
        rest.length
          ? html`<details>
              <summary>${plural(rest.length, "setting or diagnostic", "settings and diagnostics")}</summary>
              <div class="body">${rest.map(line)}</div>
            </details>`
          : nothing
      }`;
    }
    return html`${this._ids.map(
      (id) =>
        html`<div class="line">
          <div>
            ${nameOf(id)}
            <div class="id">${id}</div>
          </div>
          <button
            class="icon"
            aria-label="Leave out ${nameOf(id)}"
            title="Leave out"
            @click=${() => this._pick(this._ids.filter((x) => x !== id))}
          >
            ${icon("mdi:close")}
          </button>
        </div>`,
    )}
    ${entityPicker({
      hass: this.hass,
      ready: this.pickers,
      label: this._ids.length ? "Add another" : "Choose what to show",
      onPick: (id) => id && this._pick([...this._ids, id]),
    })}`;
  }

  _catalog() {
    const q = this._find.trim().toLowerCase();
    const list = (this._all ?? []).filter((c) => !q || `${c.name} ${c.type}`.toLowerCase().includes(q)).slice(0, 40);
    return html`<input
        type="search"
        placeholder="Search card types"
        aria-label="Search card types"
        .value=${this._find}
        @input=${(e) => (this._find = e.target.value)}
      />
      ${this._all ? nothing : html`<div class="sub">Loading…</div>`}
      <div class="group">
        ${list.map(
          (c) =>
            html`<button class="choice" @click=${() => tell(this, "cr-type", { type: c.type })}>
              <div>
                ${c.name}
                <div class="id">${c.source}</div>
              </div>
              ${icon("mdi:chevron-right")}
            </button>`,
        )}
      </div>`;
  }

  render() {
    const count = buildCards(this._recipe, this._ids, { nameOf: (id) => id }).length;
    return html`
      ${panelHead(this, this.device ? `Put ${this.device.title} on the dashboard` : "Add a card", this.device?.about ?? "")}
      ${
        this._more
          ? html`${this._catalog()}
              <div>
                ${action({ plain: true, icon: "mdi:arrow-left", label: "Back to the usual cards", run: () => (this._more = false) })}
              </div>`
          : html`
              <div class="group">
                <h3>What to show</h3>
                ${this._entities()}
              </div>
              <div class="group" role="radiogroup" aria-label="How it looks">
                <h3>How it looks</h3>
                ${this._looks.map(
                  (r) =>
                    html`<button
                      class="choice"
                      role="radio"
                      aria-checked=${this._recipe === r.id ? "true" : "false"}
                      @click=${() => ((this._look = r.id), this._show())}
                    >
                      ${icon(r.icon, 24)}
                      <div>
                        ${r.name}
                        <div class="sub">${r.hint}</div>
                      </div>
                    </button>`,
                )}
              </div>
              ${
                this.device
                  ? nothing
                  : html`<div class="group">
                      <h3>Or something else</h3>
                      <div class="buttons">
                        ${action({ icon: "mdi:format-text", label: "Text", run: () => tell(this, "cr-type", { config: TEXT_CARD }) })}
                        ${action({ icon: "mdi:format-title", label: "Heading", run: () => tell(this, "cr-type", { config: HEADING_CARD }) })}
                        ${action({ icon: "mdi:cards-outline", label: "Another card type…", run: () => this._openCatalog() })}
                      </div>
                    </div>`
              }
              <div class="group">
                <h3>Where</h3>
                <div class="note">
                  ${this.place ? html`<b>${this.place}</b><br />To change it, click “Put it here” anywhere on the board.` : "Click “Put it here” on the board."}
                </div>
                ${this.place ? html`<div>${action({ icon: "mdi:map-marker-outline", label: "Choose from a list", run: () => tell(this, "cr-where") })}</div>` : nothing}
              </div>
              <div class="foot buttons">
                ${
                  this.place
                    ? action({
                        primary: true,
                        icon: "mdi:plus",
                        label: count > 1 ? `Add ${count} cards` : "Add to the dashboard",
                        disabled: !count || Boolean(this.working),
                        run: () => tell(this, "cr-add"),
                      })
                    : action({
                        primary: true,
                        icon: "mdi:map-marker-outline",
                        label: "Choose where it goes",
                        disabled: !count,
                        run: () => tell(this, "cr-where"),
                      })
                }
                ${action({ label: "Cancel", run: () => tell(this, "cr-back") })}
              </div>
            `
      }
    `;
  }

  static styles = [
    kitStyles,
    partStyles,
    css`
      .line {
        display: flex;
        align-items: center;
        gap: 12px;
      }
      .line > div {
        flex: 1;
        min-width: 0;
      }
      details {
        border: none;
      }
    `,
  ];
}

if (!customElements.get("cr-board-composer")) customElements.define("cr-board-composer", BoardComposer);
