// Organizer: the dashboard as a tree (views, sections, cards), search across the whole config, and edits: reorder
// views and cards, edit a card's config, delete a card. Every edit is checked against the version that was read,
// backed up, and saved through the dashboard service.

import { css, html, nothing } from "../../vendor/lit.js";
import { cardPathOf } from "../../core/transforms.js";
import { debounce, locate, parsePath } from "../../core/util.js";
import { CrPage, chip, plural } from "../kit.js";

export const tag = "cr-page-organizer";
export const definition = {
  id: "page:organizer",
  description: "The Center's Organizer page.",
  requires: ["dashboard.tree", "dashboard.getAt", "dashboard.find", "dashboard.patch", "nav.*", "notify.*"],
  listens: ["dashboard.saved"],
};

class OrganizerPage extends CrPage {
  static properties = {
    ...CrPage.properties,
    tree: { state: true },
    view: { state: true },
    query: { state: true },
    results: { state: true },
    highlight: { state: true },
    editing: { state: true },
  };

  constructor() {
    super();
    this.view = 0;
    this.query = "";
    this.results = null;
    this.find = debounce((q) => this.search(q), 300);
  }

  activate() {
    this.listen("dashboard.saved", () => this.load());
    const p = this.params ?? {};
    if (p.path) {
      const at = locate(p.path);
      if (at.view !== undefined) this.view = at.view;
      this.highlight = cardPathOf(p.path, { outer: true }) ?? p.path;
    } else if (p.view !== undefined) {
      this.view = Number(p.view) || 0;
    }
    this.load();
  }

  async load() {
    await this.run("Load", async () => {
      this.tree = await this.request("dashboard.tree");
      if (this.view >= this.tree.views.length) this.view = 0;
    });
    if (this.highlight) {
      await this.updateComplete;
      this.renderRoot.querySelector(`[data-path="${CSS.escape(this.highlight)}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  }

  async search(query) {
    this.query = query;
    if (!query.trim()) {
      this.results = null;
      return;
    }
    const { results } = await this.request("dashboard.find", { query, limit: 100 }).catch(() => ({ results: [] }));
    this.results = results;
  }

  pick(path) {
    const at = locate(path);
    if (at.view !== undefined) this.view = at.view;
    this.highlight = cardPathOf(path, { outer: true }) ?? path;
    this.updateComplete.then(() =>
      this.renderRoot.querySelector(`[data-path="${CSS.escape(this.highlight)}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" }),
    );
  }

  patch(ops, reason) {
    return this.run("Save", async () => {
      await this.request("dashboard.patch", { ops, reason, baseHash: this.tree.hash });
      this.toast(`Saved: ${reason}`);
    });
  }

  moveView(index, by) {
    const to = index + by;
    if (to < 0 || to >= this.tree.views.length) return;
    const title = this.tree.views[index].title;
    this.view = to;
    return this.patch([{ op: "move", from: `views.${index}`, to: `views.${to}` }], `move view ${title}`);
  }

  moveCard(card, by) {
    const parts = parsePath(card.path);
    const index = parts[parts.length - 1];
    const to = [...parts.slice(0, -1), index + by].join(".");
    this.highlight = to;
    return this.patch([{ op: "move", from: card.path, to }], `move ${card.type} card`);
  }

  async deleteCard(card) {
    const ok = await this.confirm({
      title: "Delete this card?",
      text: `${card.type}: ${card.label || card.entity || ""}\nIt's backed up first, and can be restored from Maintenance → Backups.`,
      details: [card.path],
      confirm: "Delete",
      danger: true,
      hold: true,
    });
    if (ok) await this.patch([{ op: "remove", path: card.path }], `delete ${card.type} card`);
  }

  async editCard(card) {
    const { value } = await this.request("dashboard.getAt", { path: card.path });
    this.editing = { path: card.path, label: `${card.type} · ${card.path}`, text: JSON.stringify(value, null, 2), error: null };
  }

  async saveEdit() {
    let value;
    try {
      value = JSON.parse(this.renderRoot.querySelector("#edit-text").value);
    } catch (err) {
      this.editing = { ...this.editing, error: `Not valid JSON: ${err.message}` };
      return;
    }
    if (!value || typeof value !== "object" || Array.isArray(value) || typeof value.type !== "string") {
      this.editing = { ...this.editing, error: "A card config is an object with a type" };
      return;
    }
    const path = this.editing.path;
    this.editing = null;
    this.highlight = path;
    await this.patch([{ op: "set", path, value }], `edit ${value.type} card`);
  }

  renderCard(card, siblings) {
    const admin = this.isAdmin;
    return html`<tr data-path=${card.path} class=${card.path === this.highlight ? "hl" : ""}>
      <td class="num muted">${card.index + 1}</td>
      <td>${chip(card.type)}</td>
      <td>${card.label}${card.entity && card.label !== card.entity ? html`<div class="mono muted">${card.entity}</div>` : nothing}</td>
      <td>
        ${card.parked ? chip("parked", "normal", "Hidden while its entity is unavailable (parked label)") : nothing}
        ${card.conditions && !card.parked ? chip(plural(card.conditions, "condition"), "normal", "Visibility conditions") : nothing}
        ${card.nested ? chip(plural(card.nested, "inner card"), "normal") : nothing}
      </td>
      <td class="num nowrap">
        ${admin
          ? html`<button class="icon" title="Move up" ?disabled=${card.index === 0 || this.busy} @click=${() => this.moveCard(card, -1)}>
                <ha-icon icon="mdi:arrow-up"></ha-icon>
              </button>
              <button
                class="icon"
                title="Move down"
                ?disabled=${card.index === siblings - 1 || this.busy}
                @click=${() => this.moveCard(card, 1)}
              >
                <ha-icon icon="mdi:arrow-down"></ha-icon>
              </button>
              <button class="icon" title="Edit config" ?disabled=${this.busy} @click=${() => this.editCard(card)}>
                <ha-icon icon="mdi:code-json"></ha-icon>
              </button>
              <button class="icon" title="Delete" ?disabled=${this.busy} @click=${() => this.deleteCard(card)}>
                <ha-icon icon="mdi:delete-outline"></ha-icon>
              </button>`
          : nothing}
      </td>
    </tr>`;
  }

  renderView(v) {
    if (!v) return html`<div class="empty">No views.</div>`;
    const cardTable = (cards) =>
      cards.length
        ? html`<table>
            <tbody>
              ${cards.map((card) => this.renderCard(card, cards.length))}
            </tbody>
          </table>`
        : html`<div class="empty small">No cards.</div>`;
    return html`<section class="surface section">
      <header>
        <h2>${v.title} ${v.subview ? chip("subview") : nothing}</h2>
        <div class="tools">
          <span class="muted small mono">/${this.tree.urlPath}/${v.urlPath}</span>
          <button class="btn small" @click=${() => this.request("nav.openDashboard", { view: v.urlPath })}>Open</button>
        </div>
      </header>
      ${v.badges.length
        ? html`<details open>
            <summary>Badges <span class="chip">${v.badges.length}</span></summary>
            <div class="body">${cardTable(v.badges)}</div>
          </details>`
        : nothing}
      ${v.sections.map(
        (s) =>
          html`<details open>
            <summary>${s.title} <span class="chip">${plural(s.cards.length, "card")}</span></summary>
            <div class="body">${cardTable(s.cards)}</div>
          </details>`,
      )}
      ${v.cards.length
        ? html`<details open>
            <summary>Cards <span class="chip">${v.cards.length}</span></summary>
            <div class="body">${cardTable(v.cards)}</div>
          </details>`
        : nothing}
    </section>`;
  }

  render() {
    const t = this.tree;
    if (!t)
      return html`<div class="page">
        ${this.renderError()}
        <div class="empty">Loading the dashboard…</div>
      </div>`;
    const v = t.views[this.view];
    return html`<div class="page">
      <div class="row">
        <h1>Organizer</h1>
        <span class="spacer"></span>
        <input
          type="search"
          placeholder="Find anything: an entity, a word, a card type…"
          style="min-width:min(380px,100%)"
          .value=${this.query}
          @input=${(e) => this.find(e.target.value)}
          aria-label="Find in the dashboard"
        />
      </div>
      ${this.renderError()}
      ${this.results
        ? html`<section class="surface section">
            <header>
              <h2>${plural(this.results.length, "match", "matches")}${this.results.length === 100 ? " (first 100)" : ""}</h2>
              <div class="tools"><button class="btn small" @click=${() => this.search("")}>Clear</button></div>
            </header>
            <table>
              <tbody>
                ${this.results.map(
                  (hit) =>
                    html`<tr>
                      <td><button class="link-btn mono" @click=${() => this.pick(hit.path)}>${hit.path}</button></td>
                      <td class="small">${hit.snippet}</td>
                    </tr>`,
                )}
              </tbody>
            </table>
          </section>`
        : nothing}
      <div class="cols">
        <section class="surface section">
          <header>
            <h2>Views</h2>
            <span class="muted small">${t.counts.views} · ${t.counts.cards} cards</span>
          </header>
          <table>
            <tbody>
              ${t.views.map(
                (view) =>
                  html`<tr class=${view.index === this.view ? "hl" : ""}>
                    <td>
                      <button
                        class="link-btn"
                        @click=${() => {
                          this.view = view.index;
                          this.highlight = null;
                        }}
                      >
                        ${view.icon
                          ? html`<ha-icon icon=${view.icon} style="--mdc-icon-size:18px;margin-right:6px"></ha-icon>`
                          : nothing}${view.title}
                      </button>
                      ${view.subview
                        ? html`<div class="muted small">subview${view.backPath ? ` · back to ${view.backPath}` : ""}</div>`
                        : nothing}
                    </td>
                    <td class="num muted small">${view.counts.cards}</td>
                    <td class="num nowrap">
                      ${this.isAdmin
                        ? html`<button
                              class="icon"
                              title="Move up"
                              ?disabled=${view.index === 0 || this.busy}
                              @click=${() => this.moveView(view.index, -1)}
                            >
                              <ha-icon icon="mdi:arrow-up"></ha-icon>
                            </button>
                            <button
                              class="icon"
                              title="Move down"
                              ?disabled=${view.index === t.views.length - 1 || this.busy}
                              @click=${() => this.moveView(view.index, 1)}
                            >
                              <ha-icon icon="mdi:arrow-down"></ha-icon>
                            </button>`
                        : nothing}
                    </td>
                  </tr>`,
              )}
            </tbody>
          </table>
        </section>
        <div>${this.renderView(v)}</div>
      </div>
      ${this.editing
        ? html`<div class="modal" @click=${(e) => e.target === e.currentTarget && (this.editing = null)}>
            <div class="surface box" role="dialog" aria-modal="true" aria-label="Edit card config">
              <div class="row">
                <h2 style="margin:0">Edit card</h2>
                <span class="spacer"></span><span class="muted small mono">${this.editing.label}</span>
              </div>
              <textarea id="edit-text" rows="22" spellcheck="false" .value=${this.editing.text}></textarea>
              ${this.editing.error ? html`<div class="error-box">${this.editing.error}</div>` : nothing}
              <div class="row">
                <span class="muted small">Saved through Home Assistant after a backup. Home Assistant's own editor works too.</span>
                <span class="spacer"></span>
                <button class="btn" @click=${() => (this.editing = null)}>Cancel</button>
                <button class="btn primary" @click=${() => this.saveEdit()}>Save</button>
              </div>
            </div>
          </div>`
        : nothing}
    </div>`;
  }

  static styles = [
    CrPage.styles,
    css`
      tr.hl > td {
        background: color-mix(in srgb, var(--primary-color) 10%, transparent);
      }
      .nowrap {
        white-space: nowrap;
      }
    `,
  ];
}

if (!customElements.get(tag)) customElements.define(tag, OrganizerPage);
