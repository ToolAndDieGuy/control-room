// The to-do panel: what needs a decision, each with the buttons that settle it; what's put away; what's worth
// knowing; and the changes made here, with undo.

import { LitElement, css, html, nothing } from "../../vendor/lit.js";
import { getAt } from "../../core/util.js";
import { cardName, namer } from "../../core/describe.js";
import { placesText } from "../../core/queue.js";
import { action, formatAge, icon, kitStyles, plural } from "../kit.js";
import { entityPicker, partStyles, tell } from "./parts.js";
import "./live-card.js";

const LABEL = {
  gone: ["Needs fixing", "warning"],
  renamed: ["Needs fixing", "warning"],
  error: ["Needs fixing", "warning"],
  heavy: ["Needs fixing", "warning"],
  parked: ["Put away", "advisory"],
  device: ["New device", "advisory"],
  background: ["Background", ""],
};

class BoardTodo extends LitElement {
  static properties = {
    ctx: { attribute: false },
    hass: { attribute: false },
    config: { attribute: false },
    items: { attribute: false },
    notes: { attribute: false },
    stills: { attribute: false },
    parked: { attribute: false }, // [{entity_id, state, tiles, hidden}]
    backups: { attribute: false },
    chosen: { type: String }, // an item's id
    working: { type: String }, // the id of what's being done
    pickers: { type: Boolean },
    phone: { type: Boolean, reflect: true },
    checked: { type: String },
    only: { attribute: false }, // show just these items (a card's own, in its panel)
    _adding: { state: true },
  };

  _do(what, item, extra = {}) {
    tell(this, "cr-do", { what, item, ...extra });
  }

  _buttons(item) {
    const busy = Boolean(this.working);
    const n = plural(item.places.length || 1, "place");
    const b = (options) => action({ disabled: busy, ...options });
    switch (item.kind) {
      case "gone":
        return html`${b({ primary: true, icon: "mdi:swap-horizontal", label: `Replace in ${n}`, run: () => this._do("replace", item) })}
        ${b({ icon: "mdi:trash-can-outline", label: "Remove from the dashboard", run: () => this._do("remove", item) })}`;
      case "renamed":
        return b({ primary: true, icon: "mdi:check", label: `Update ${n}`, run: () => this._do("rename", item) });
      case "error":
      case "heavy":
        return b({ primary: true, icon: "mdi:pencil", label: "Edit the card", run: () => this._do("edit", item) });
      case "parked":
        return b({
          primary: true,
          icon: item.hide ? "mdi:eye-off-outline" : "mdi:eye-outline",
          label: `${item.hide ? "Hide" : "Show"} ${plural(item.count, "tile")}`,
          run: () => this._do("sync", item),
        });
      case "device":
        return html`${b({ icon: "mdi:plus", label: "Put on the dashboard", run: () => this._do("add", item) })}
        ${b({ icon: "mdi:close-circle-outline", label: "Not for the dashboard", run: () => this._do("dismiss", item, { ids: [item.device] }) })}`;
      case "background":
        return b({
          icon: "mdi:check-all",
          label: `Dismiss all ${item.count}`,
          run: () => this._do("dismiss", item, { ids: item.groups.flatMap((g) => g.ids) }),
        });
      default:
        return nothing;
    }
  }

  _item(item) {
    const [label, level] = LABEL[item.kind];
    const open = this.chosen === item.id;
    const card = this.phone && open && item.cards[0] ? getAt(this.config, item.cards[0]) : null;
    return html`<article class="item ${level} ${open ? "open" : ""}" data-item=${item.id}>
      <button class="about" aria-expanded=${open ? "true" : "false"} @click=${() => tell(this, "cr-item", { item: open ? null : item })}>
        <span class="chip ${level}">${label}</span>
        <span class="title">${item.title}</span>
        ${item.about ? html`<span class="sub">${item.about}</span>` : nothing}
        ${
          item.kind === "background"
            ? html`<span class="sub"
                >${item.groups.map((g) => `${this._integration(g.integration)} ${g.ids.length}`).join(", ")}. Not hardware.</span
              >`
            : nothing
        }
        ${item.places.length ? html`<span class="sub">${item.places.length > 1 && item.kind !== "parked" ? `Used in ${plural(item.places.length, "place")}: ` : ""}${placesText(item.places)}</span>` : nothing}
      </button>
      ${
        card
          ? html`<div class="thumb">
                <cr-live-card
                  .ctx=${this.ctx}
                  .hass=${this.hass}
                  .config=${card}
                  .label=${cardName(card, namer(this.hass?.states))}
                  .still=${this.stills?.get(item.cards[0])}
                ></cr-live-card>
              </div>
              <button class="btn plain" @click=${() => this._do("show", item)}>
                ${icon("mdi:map-marker-outline")}<span>Show on the board</span>
              </button>`
          : nothing
      }
      ${open && item.error ? html`<div class="note mono">${item.error}</div>` : nothing}
      <div class="buttons">${this._buttons(item)}</div>
      ${
        open && item.kind === "device" && item.integration
          ? html`<button class="btn plain" @click=${() => this._do("ignore", item, { integration: item.integration })}>
              Never tell me about new ${this._integration(item.integration)} devices
            </button>`
          : nothing
      }
      ${
        open && item.kind === "background"
          ? item.groups.map(
              (g) =>
                html`<button class="btn plain" @click=${() => this._do("ignore", item, { integration: g.integration })}>
                  Never tell me about ${this._integration(g.integration)} entries
                </button>`,
            )
          : nothing
      }
    </article>`;
  }

  _integration(domain) {
    const known = { functions_board: "Functions Board", unifi: "UniFi", mqtt: "MQTT", zwave_js: "Z-Wave", hassio: "Add-on" };
    return (
      known[domain] ??
      this.hass?.localize?.(`component.${domain}.title`) ??
      (domain.charAt(0).toUpperCase() + domain.slice(1)).replace(/_/g, " ")
    );
  }

  _putAway() {
    const nameOf = namer(this.hass?.states);
    const list = this.parked ?? [];
    return html`<section>
      <h2>Put away</h2>
      <p class="sub">Tiles of these hide whenever the device is offline, and come back with it.</p>
      ${list.map((p) => {
        const off = ["unavailable", "unknown", null, undefined].includes(p.state);
        const where = !p.tiles ? "Not on the dashboard" : off ? "Hidden now" : "Showing now: it's online";
        return html`<label class="line">
          <div>
            ${nameOf(p.entity_id)}
            <div class="sub">${where}</div>
          </div>
          <input
            type="checkbox"
            class="toggle"
            role="switch"
            .checked=${true}
            ?disabled=${Boolean(this.working)}
            aria-label="${nameOf(p.entity_id)} is put away"
            @change=${(e) => {
              e.target.checked = true; // it goes from the list once that's done
              this._do("park", null, { entity: p.entity_id, parked: false });
            }}
          />
        </label>`;
      })}
      ${
        this._adding
          ? entityPicker({
              hass: this.hass,
              ready: this.pickers,
              label: "What should be put away?",
              onPick: (entity) => {
                if (!entity) return;
                this._adding = false;
                this._do("park", null, { entity, parked: true });
              },
            })
          : html`<div>
              ${action({ icon: "mdi:plus", label: "Put something away", run: () => (this._adding = true), disabled: Boolean(this.working) })}
            </div>`
      }
    </section>`;
  }

  _worthKnowing() {
    const notes = this.notes ?? [];
    if (!notes.length) return nothing;
    return html`<section>
      <details>
        <summary>Worth knowing <span class="chip">${notes.length}</span></summary>
        <div class="body">
          ${notes.map(
            (n) =>
              html`<div class="item quiet">
                <button class="about" @click=${() => this._do("show", n)}>
                  <span class="title">${n.title}</span><span class="sub">${n.about}</span>
                  ${n.places.length ? html`<span class="sub">${placesText(n.places)}</span>` : nothing}
                </button>
                <div class="buttons">
                  ${n.kind === "slow" ? action({ icon: "mdi:pencil", label: "Edit the card", run: () => this._do("edit", n) }) : nothing}
                  ${
                    n.kind === "silent"
                      ? html`${action({ icon: "mdi:sleep", label: "Put it away", run: () => this._do("park", n, { entity: n.entity, parked: true }) })}
                        ${action({ icon: "mdi:bell-off-outline", label: "Don't list it", run: () => this._do("ignore", n, { entity: n.entity }) })}`
                      : nothing
                  }
                  ${
                    n.kind === "disabled"
                      ? html`${action({ icon: "mdi:swap-horizontal", label: "Replace", run: () => this._do("replace", n) })}
                        ${action({ icon: "mdi:trash-can-outline", label: "Remove from the dashboard", run: () => this._do("remove", n) })}`
                      : nothing
                  }
                </div>
              </div>`,
          )}
        </div>
      </details>
    </section>`;
  }

  _changes() {
    const list = this.backups ?? [];
    return html`<section>
      <h2>Recent changes</h2>
      ${
        list.length
          ? list.slice(0, this._all ? 100 : 5).map(
              (b, i) =>
                html`<div class="change">
                  <div>
                    <div class="title">${b.reason.charAt(0).toUpperCase()}${b.reason.slice(1)}</div>
                    <div class="sub">${formatAge(b.created_at)}</div>
                  </div>
                  ${action({ icon: "mdi:undo", label: i ? "Undo to here" : "Undo", disabled: Boolean(this.working), run: () => this._do("undo", null, { backup: b, later: i }) })}
                </div>`,
            )
          : html`<p class="sub">Changes you make here are listed so you can undo them.</p>`
      }
      ${
        list.length > 5 && !this._all
          ? html`<div>
              ${action({ plain: true, label: `Show all ${list.length}`, run: () => ((this._all = true), this.requestUpdate()) })}
            </div>`
          : nothing
      }
    </section>`;
  }

  render() {
    if (this.only) return html`${this.only.map((item) => this._item(item))}`;
    const items = this.items ?? [];
    return html`
      ${this.phone && items.length ? nothing : html`<h2 class="count">${items.length ? `To do: ${items.length}` : "All clear"}</h2>`}
      ${items.length ? nothing : html`<p class="sub">Nothing on the dashboard needs you. Checked ${this.checked ? formatAge(this.checked) : "just now"}.</p>`}
      ${items.map((item) => this._item(item))} ${this._worthKnowing()} ${this._putAway()} ${this._changes()}
    `;
  }

  static styles = [
    kitStyles,
    partStyles,
    css`
      .count {
        font-size: 1.25rem;
      }
      p {
        margin: 0;
      }
      section {
        display: flex;
        flex-direction: column;
        gap: 8px;
        padding-top: 14px;
        border-top: 1px solid var(--divider-color);
      }
      .item {
        display: flex;
        flex-direction: column;
        gap: 10px;
        padding: 12px 14px 14px;
        border-radius: 14px;
        background: var(--cr-inset, var(--secondary-background-color));
      }
      .item.quiet {
        padding: 10px 0;
        background: none;
        border-radius: 0;
        border-bottom: 1px solid var(--divider-color);
      }
      .item.open {
        box-shadow: 0 0 0 2px var(--primary-color);
      }
      .item.open.warning {
        box-shadow: 0 0 0 2px var(--cr-warning);
      }
      .about {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 5px;
        padding: 0;
        border: none;
        background: none;
        color: inherit;
        font: inherit;
        text-align: left;
        cursor: pointer;
      }
      .title {
        font-weight: 500;
        overflow-wrap: anywhere;
      }
      .thumb {
        pointer-events: none;
      }
      details {
        border: none;
      }
      details > summary {
        min-height: 44px;
        box-sizing: border-box;
      }
      .change {
        display: flex;
        align-items: center;
        gap: 12px;
        min-height: 48px;
      }
      .change > div {
        flex: 1;
        min-width: 0;
      }
      .change .title {
        font-weight: 400;
      }
      .change .btn {
        flex: none;
      }
      :host([phone]) .buttons .btn {
        flex: 1 1 100%;
      }
    `,
  ];
}

if (!customElements.get("cr-board-todo")) customElements.define("cr-board-todo", BoardTodo);
