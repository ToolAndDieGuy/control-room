// Cards: the card types this dashboard uses, each shown by a real example from it, and every other card installed,
// ready to look at and add.

import { css, html, nothing } from "../../vendor/lit.js";
import { cardName, describePath, namer, typeName } from "../../core/describe.js";
import { CrPage, action, icon, plural } from "../kit.js";
import "../board/live-card.js";

export const tag = "cr-page-cards";
export const definition = {
  id: "page:cards",
  description: "The Cards page: the cards in use, and the ones installed.",
  requires: ["cards.*", "packs.*", "dashboard.load", "nav.*", "notify.*", "maintenance.report"],
  listens: ["dashboard.saved"],
};

/** Every top-level card by type: [{type, places: [path], example}], most used first. Cards to avoid are no example. */
function usedCards(config, avoid = new Set()) {
  const found = new Map();
  (config?.views ?? []).forEach((view, v) => {
    const lists = [["cards", view?.cards], ...(view?.sections ?? []).map((s, i) => [`sections.${i}.cards`, s?.cards])];
    for (const [at, cards] of lists) {
      (Array.isArray(cards) ? cards : []).forEach((card, i) => {
        if (typeof card?.type !== "string") return;
        if (!found.has(card.type)) found.set(card.type, { type: card.type, places: [], example: null });
        const entry = found.get(card.type);
        const path = `views.${v}.${at}.${i}`;
        entry.places.push(path);
        if (avoid.has(path)) return;
        if (!entry.example || (entry.example.visibility && !card.visibility)) entry.example = card; // one that's always shown
      });
    }
  });
  return [...found.values()].sort((a, b) => b.places.length - a.places.length);
}

class CardsPage extends CrPage {
  static properties = {
    ...CrPage.properties,
    config: { state: true },
    catalog: { state: true },
    filter: { state: true },
    open: { state: true }, // a used type whose places are listed
    look: { state: true }, // {type, name, config?, error?}
    calm: { state: true },
  };

  constructor() {
    super();
    this.filter = "";
  }

  activate() {
    this.calm = this.hass;
    this.listen("dashboard.saved", () => this.load());
    this.load();
  }

  async load() {
    await this.run("Load", async () => {
      const report = await this.request("maintenance.report").catch(() => null);
      this.avoid = new Set((report?.templates?.heavy ?? []).map((x) => x.card)); // drawing one could freeze Home Assistant
      this.config = (await this.request("dashboard.load")).config;
    });
    await this.request("packs.ensureLoaded", {}, { timeout: 60000 }).catch(() => {});
    this.catalog = await this.request("cards.catalog").catch(() => null);
  }

  async showCard(card) {
    this.look = { type: card.type, name: card.name };
    try {
      const { config } = await this.request("cards.preview", { type: card.type }, { timeout: 60000 });
      if (this.look?.type === card.type) this.look = { ...this.look, config };
    } catch (err) {
      if (this.look?.type === card.type) this.look = { ...this.look, error: err.message };
    }
  }

  _used() {
    const nameOf = namer(this.hass?.states);
    return usedCards(this.config, this.avoid).map((u) => {
      const open = this.open === u.type;
      return html`<article class="surface used">
        <div class="example">
          ${u.example ? html`<cr-live-card .ctx=${this.ctx} .hass=${this.calm} .config=${u.example} .label=${cardName(u.example, nameOf)}></cr-live-card>` : nothing}
        </div>
        <div class="words">
          <b>${typeName(u.type)}</b>
          <span class="muted">Used ${u.places.length === 1 ? "once" : `${u.places.length} times`}</span>
        </div>
        <div class="buttons">
          ${action({ icon: open ? "mdi:chevron-up" : "mdi:map-marker-outline", label: open ? "Hide the places" : "Show where", run: () => (this.open = open ? null : u.type) })}
          ${action({ icon: "mdi:plus", label: "Add one", run: () => this.request("nav.go", { page: "board", params: { add: u.type } }) })}
        </div>
        ${
          open
            ? html`<div class="places">
                ${u.places
                  .slice(0, 60)
                  .map(
                    (p) =>
                      html`<button class="btn plain" @click=${() => this.request("nav.go", { page: "board", params: { path: p } })}>
                        ${describePath(this.config, p, nameOf).text}
                      </button>`,
                  )}
                ${u.places.length > 60 ? html`<span class="muted small">… and ${u.places.length - 60} more</span>` : nothing}
              </div>`
            : nothing
        }
      </article>`;
    });
  }

  _installed() {
    const c = this.catalog;
    if (!c) return html`<div class="empty">Loading…</div>`;
    const q = this.filter.trim().toLowerCase();
    const groups = new Map();
    const add = (name, cards) => cards.length && groups.set(name, [...(groups.get(name) ?? []), ...cards]);
    add(
      "Home Assistant",
      c.builtin.map((x) => ({ ...x, name: typeName(x.type) })),
    );
    add(
      "Control Room",
      c.libraries.filter((x) => x.library === "core" || /control room/i.test(x.source ?? "")),
    );
    add(
      "Your own cards",
      c.libraries.filter((x) => !(x.library === "core" || /control room/i.test(x.source ?? ""))),
    );
    for (const x of [...c.packs, ...c.other]) add(x.source, [x]);
    return [...groups].map(([name, cards]) => {
      const shown = cards.filter((x) => !q || `${x.name} ${x.type} ${name}`.toLowerCase().includes(q));
      if (!shown.length) return nothing;
      return html`<details ?open=${Boolean(q)}>
        <summary>${name} <span class="chip">${shown.length}</span></summary>
        <div class="tiles">
          ${shown.map((x) => html`<button class="tile" @click=${() => this.showCard(x)}>${x.name}<small>${x.description || typeName(x.type)}</small></button>`)}
        </div>
      </details>`;
    });
  }

  render() {
    const used = this.config ? usedCards(this.config, this.avoid) : [];
    return html`<div class="page">
      ${this.renderError()}
      <section>
        <h1>Cards on your dashboard</h1>
        <p class="muted">
          ${this.config ? `${plural(used.length, "kind")} of card, each with an example from the dashboard.` : "Loading…"}
        </p>
        <div class="grid">${this.config ? this._used() : nothing}</div>
      </section>
      <section>
        <h1>Everything installed</h1>
        <p class="muted">Pick one to see what it looks like and add it.</p>
        <input
          type="search"
          placeholder="Search cards"
          aria-label="Search cards"
          .value=${this.filter}
          @input=${(e) => (this.filter = e.target.value)}
        />
        <div class="surface section">${this._installed()}</div>
      </section>
      ${
        this.look
          ? html`<div
              class="modal"
              @click=${(e) => e.target === e.currentTarget && (this.look = null)}
              @keydown=${(e) => e.key === "Escape" && (this.look = null)}
            >
              <div class="surface box" role="dialog" aria-modal="true" aria-label=${this.look.name}>
                <div class="row">
                  <h2>${this.look.name}</h2>
                  <span class="spacer"></span>
                  <button class="icon" autofocus aria-label="Close" title="Close" @click=${() => (this.look = null)}>
                    ${icon("mdi:close", 24)}
                  </button>
                </div>
                ${
                  this.look.error
                    ? html`<div class="error-box">This card can't be shown without settings of its own: ${this.look.error}</div>`
                    : this.look.config
                      ? html`<cr-live-card
                          .ctx=${this.ctx}
                          .hass=${this.calm}
                          .config=${this.look.config}
                          .label=${this.look.name}
                        ></cr-live-card>`
                      : html`<div class="empty">Loading the card…</div>`
                }
                <div class="buttons">
                  ${action({ primary: true, icon: "mdi:plus", label: "Add to the dashboard", run: () => this.request("nav.go", { page: "board", params: { add: this.look.type } }).then(() => (this.look = null)) })}
                </div>
              </div>
            </div>`
          : nothing
      }
    </div>`;
  }

  updated(changed) {
    if (changed.has("look") && this.look && !changed.get("look")) this.renderRoot.querySelector(".modal .icon")?.focus();
  }

  static styles = [
    CrPage.styles,
    css`
      .page {
        max-width: 1600px;
        gap: 36px;
      }
      h2 {
        margin: 0;
        font-weight: 500;
        font-size: 1.2rem;
      }
      p {
        margin: 4px 0 14px;
      }
      .grid {
        grid-template-columns: repeat(auto-fill, minmax(min(320px, 100%), 1fr));
        gap: 16px;
        align-items: start;
      }
      .used {
        display: flex;
        flex-direction: column;
        gap: 12px;
        padding: 14px;
      }
      .example {
        max-height: 220px;
        overflow: hidden;
        border-radius: 12px;
        background: var(--primary-background-color);
        padding: 8px;
      }
      .words {
        display: flex;
        justify-content: space-between;
        gap: 12px;
      }
      .places {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        max-height: 280px;
        overflow: auto;
      }
      input[type="search"] {
        width: min(420px, 100%);
        min-height: 44px;
        margin-bottom: 12px;
      }
      details:first-child {
        border-top: none;
      }
      summary {
        min-height: 44px;
        box-sizing: border-box;
      }
      .tiles {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(min(210px, 100%), 1fr));
        gap: 8px;
        padding: 4px 0 14px;
      }
      .tile {
        min-height: 60px;
        padding: 8px 12px;
        border: 1px solid var(--divider-color);
        border-radius: 12px;
        background: none;
        color: inherit;
        font: inherit;
        text-align: left;
        cursor: pointer;
      }
      .tile:hover {
        border-color: var(--primary-color);
      }
      .tile small {
        display: block;
        color: var(--secondary-text-color);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
    `,
  ];
}

if (!customElements.get(tag)) customElements.define(tag, CardsPage);
