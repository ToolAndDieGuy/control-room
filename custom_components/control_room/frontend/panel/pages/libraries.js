// Cards & packs: Control Room card libraries (built-in and your own), third-party card packs (from the Marketplace or
// the dashboard resources), and a gallery of every card available, with live previews.

import { css, html, nothing } from "../../vendor/lit.js";
import { CrPage, chip, plural } from "../kit.js";

export const tag = "cr-page-libraries";
export const definition = {
  id: "page:libraries",
  description: "The Center's Cards & packs page.",
  requires: ["libraries.*", "packs.*", "cards.*", "notify.*", "ha.callWS"],
  listens: ["libraries.changed", "packs.changed"],
};

const STATUS = {
  loaded: ["loaded", "normal"],
  off: ["off", "normal"],
  reload: ["refresh the browser to load", "advisory"],
  failed: ["failed to load", "warning"],
  error: ["problem", "warning"],
};

class LibrariesPage extends CrPage {
  static properties = {
    ...CrPage.properties,
    libs: { state: true },
    packs: { state: true },
    catalog: { state: true },
    filter: { state: true },
    preview: { state: true },
    info: { state: true },
  };

  constructor() {
    super();
    this.filter = "";
  }

  activate() {
    this.listen("libraries.changed", () => this.load());
    this.listen("packs.changed", () => this.loadPacks());
    this.load();
    this.request("ha.callWS", { type: "control_room/info" })
      .then((info) => (this.info = info))
      .catch(() => {});
  }

  async load() {
    await Promise.all([
      this.request("libraries.list")
        .then((l) => (this.libs = l))
        .catch((err) => (this.error = err.message)),
      this.loadPacks(),
    ]);
    this.request("cards.catalog")
      .then((c) => (this.catalog = c))
      .catch(() => {});
  }

  loadPacks() {
    return this.request("packs.list")
      .then((p) => (this.packs = p))
      .catch((err) => (this.packs = { packs: [], error: err.message }));
  }

  setLibrary(lib, enabled) {
    return this.run("Library", async () => {
      this.libs = await this.request("libraries.setEnabled", { id: lib.id, enabled });
      this.toast(`${lib.name} switched ${enabled ? "on" : "off"}: refresh the browser to apply`);
    });
  }

  async showPreview(card) {
    this.preview = { type: card.type, name: card.name, loading: true };
    try {
      const { config, element } = await this.request("cards.preview", { type: card.type }, { timeout: 60000 });
      element.hass = this.hass;
      this.preview = { type: card.type, name: card.name, config, element };
    } catch (err) {
      this.preview = { type: card.type, name: card.name, error: err.message };
    }
  }

  updated(changed) {
    super.updated?.(changed);
    if (changed.has("hass") && this.preview?.element) this.preview.element.hass = this.hass;
  }

  renderLibrary(lib) {
    const [label, level] = STATUS[lib.status] ?? [lib.status, "normal"];
    return html`<div class="surface lib">
      <div class="row">
        <div>
          <b>${lib.name}</b>
          <span class="muted small"
            >${lib.version ? `v${lib.version}` : ""} · ${lib.source === "builtin" ? "built in" : `your folder ${lib.folder}`}</span
          >
        </div>
        <span class="spacer"></span>${chip(label, level)}
        ${this.isAdmin && !lib.error
          ? html`<label class="switch" title=${lib.enabled ? "Switch off" : "Switch on"}>
              <input
                type="checkbox"
                .checked=${lib.enabled}
                ?disabled=${Boolean(this.busy)}
                @change=${(e) => this.setLibrary(lib, e.target.checked)}
              />
              <span>${lib.enabled ? "On" : "Off"}</span></label
            >`
          : nothing}
      </div>
      ${lib.description ? html`<div class="small">${lib.description}</div>` : nothing}
      ${lib.error ? html`<div class="error-box small">${lib.error}</div>` : nothing}
      ${lib.loadError ? html`<div class="error-box small">${lib.loadError}</div>` : nothing}
      <div class="row small">
        ${(lib.cards ?? []).map((c) => html`<span class="chip mono" title=${c.description ?? ""}>custom:${c.type}</span>`)}
      </div>
      <div class="small muted">May request: ${lib.permissions?.length ? lib.permissions.join(", ") : "nothing (display only)"}</div>
    </div>`;
  }

  renderPacks() {
    const p = this.packs;
    if (!p) return html`<div class="empty small">Loading…</div>`;
    if (!p.packs.length) return html`<div class="empty small">No card packs in the dashboard resources.</div>`;
    return html`<table>
      <thead>
        <tr>
          <th>Pack</th>
          <th>Version</th>
          <th>Source</th>
          <th class="num">Cards</th>
          <th>In this page</th>
        </tr>
      </thead>
      <tbody>
        ${p.packs.map(
          (pack) =>
            html`<tr>
              <td>
                <b>${pack.name}</b>${pack.repo ? html`<div class="muted small mono">${pack.repo}</div>` : nothing}
                ${pack.note ? html`<div class="muted small">${pack.note}</div>` : nothing}
                ${pack.problems.map((x) => html`<div class="small" style="color:var(--cr-warning)">${x}</div>`)}
              </td>
              <td>${pack.version ?? "—"}${pack.update ? html`<div>${chip(`${pack.available} available`, "advisory")}</div>` : nothing}</td>
              <td class="small">${pack.source}</td>
              <td class="num">${pack.cards.length}</td>
              <td>
                ${pack.loaded
                  ? chip("loaded")
                  : chip("not loaded", "normal", "Home Assistant loads dashboard resources when a dashboard opens")}
              </td>
            </tr>`,
        )}
      </tbody>
    </table>`;
  }

  renderGallery() {
    const c = this.catalog;
    if (!c) return html`<div class="empty small">Loading…</div>`;
    const q = this.filter.trim().toLowerCase();
    const match = (card) => !q || `${card.type} ${card.name} ${card.source}`.toLowerCase().includes(q);
    const group = (title, cards) => {
      const shown = cards.filter(match);
      if (!shown.length) return nothing;
      return html`<h3>${title} <span class="chip">${shown.length}</span></h3>
        <div class="gallery">
          ${shown.map(
            (card) =>
              html`<div class="surface tile">
                <div class="mono small">${card.type}</div>
                <div class="small muted">${card.name !== card.type ? card.name : ""}${card.source ? ` · ${card.source}` : ""}</div>
                <button class="btn small" @click=${() => this.showPreview(card)}>Preview</button>
              </div>`,
          )}
        </div>`;
    };
    return html`${group("Control Room libraries", c.libraries)} ${group("Card packs", c.packs)} ${group("Other custom cards", c.other)}
    ${group("Home Assistant", c.builtin)}`;
  }

  render() {
    const libs = this.libs ?? [];
    const packCount = this.packs?.packs?.length ?? 0;
    return html`<div class="page">
      <div class="row"><h1>Cards &amp; packs</h1></div>
      ${this.renderError()}
      <section class="surface section">
        <header>
          <h2>Control Room libraries</h2>
          <div class="tools">
            ${this.isAdmin
              ? html`<button
                  class="btn small"
                  ?disabled=${Boolean(this.busy)}
                  @click=${() =>
                    this.run("Rescan", async () => {
                      this.libs = await this.request("libraries.rescan");
                      this.toast(`Found ${plural(this.libs.length, "library", "libraries")}`);
                    })}
                >
                  Rescan libraries
                </button>`
              : nothing}
          </div>
        </header>
        <div class="muted small">
          Your own libraries go in <span class="mono">${this.info?.libraries_path ?? "/config/control_room/libraries"}</span>, one folder
          each (start from <span class="mono">examples/library-template</span>). Their cards work on any dashboard as
          <span class="mono">type: custom:&lt;card&gt;</span>.
        </div>
        <div class="libs">${libs.map((lib) => this.renderLibrary(lib))}</div>
      </section>
      <section class="surface section">
        <header>
          <h2>Card packs ${chip(String(packCount))}</h2>
          <div class="tools">
            <button
              class="btn small"
              ?disabled=${Boolean(this.busy)}
              @click=${() =>
                this.run("Load packs", async () => {
                  const results = await this.request("packs.ensureLoaded", {}, { timeout: 60000 });
                  const failed = Object.values(results).filter((v) => v !== "loaded").length;
                  this.toast(failed ? `${failed} resource(s) failed to load` : "Card packs loaded into this page");
                  await this.loadPacks();
                  this.catalog = await this.request("cards.catalog");
                })}
            >
              Load packs into this page
            </button>
          </div>
        </header>
        <div class="muted small">
          ${this.packs?.marketplace
            ? "Matched with your Marketplace installs (versions and updates)."
            : "From the dashboard resources (the Marketplace list needs an administrator on Home Assistant 2026.11 or newer)."}
          Library cards can hold any of these cards (see cr-level-frame).
        </div>
        ${this.renderPacks()}
      </section>
      <section class="surface section">
        <header>
          <h2>Card gallery</h2>
          <div class="tools">
            <input
              type="search"
              placeholder="Filter cards"
              .value=${this.filter}
              @input=${(e) => (this.filter = e.target.value)}
              aria-label="Filter cards"
            />
          </div>
        </header>
        ${this.renderGallery()}
      </section>
      ${this.preview
        ? html`<div class="modal" @click=${(e) => e.target === e.currentTarget && (this.preview = null)}>
            <div class="surface box" role="dialog" aria-modal="true" aria-label="Card preview">
              <div class="row">
                <h2 style="margin:0">${this.preview.name}</h2>
                <span class="mono muted small">${this.preview.type}</span><span class="spacer"></span>
                <button class="btn" @click=${() => (this.preview = null)}>Close</button>
              </div>
              ${this.preview.loading ? html`<div class="empty">Loading the card…</div>` : nothing}
              ${this.preview.error ? html`<div class="error-box">${this.preview.error}</div>` : nothing}
              ${this.preview.element
                ? html`<div class="stage">${this.preview.element}</div>
                    <div class="small muted">Example config (from the card's own stub):</div>
                    <pre class="mono">${JSON.stringify(this.preview.config, null, 2)}</pre>`
                : nothing}
            </div>
          </div>`
        : nothing}
    </div>`;
  }

  static styles = [
    CrPage.styles,
    css`
      .libs {
        display: grid;
        gap: 10px;
        margin-top: 10px;
      }
      .lib {
        padding: 10px 14px;
        display: grid;
        gap: 6px;
      }
      .switch {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        cursor: pointer;
        font-size: 0.85rem;
      }
      h3 {
        font-size: 0.9rem;
        font-weight: 500;
        margin: 14px 0 6px;
      }
      .gallery {
        display: grid;
        gap: 8px;
        grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
      }
      .tile {
        padding: 8px 10px;
        display: grid;
        gap: 4px;
        justify-items: start;
      }
      .stage {
        max-width: 520px;
        width: 100%;
        margin: 0 auto;
      }
      pre {
        margin: 0;
        padding: 8px;
        background: var(--secondary-background-color);
        border-radius: 8px;
        max-height: 240px;
        overflow: auto;
      }
    `,
  ];
}

if (!customElements.get(tag)) customElements.define(tag, LibrariesPage);
