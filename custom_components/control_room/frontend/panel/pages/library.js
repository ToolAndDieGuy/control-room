// A card that brings its own editor to the Center (library.json: a card with `center: {"label": "..."}`). The page finds
// the dashboards that hold the card, shows the card itself in its editing state, and saves what it hands back. What can
// be edited, and how, is all the card's: it gets `centerEditor = {title, save(config)}`.

import { css, html, nothing } from "../../vendor/lit.js";
import { CrPage } from "../kit.js";

export const tag = "cr-page-library";
export const definition = {
  id: "page:library",
  description: "A library's own editor for its card, on whichever dashboard the card is.",
  requires: ["libraries.list", "dashboard.list", "dashboard.load", "dashboard.patch", "nav.*", "notify.*"],
};

/** Every place in a dashboard that holds this kind of card: [{path, config}]. */
export function findCards(config, type) {
  const out = [];
  const walk = (node, path) => {
    if (!node || typeof node !== "object") return;
    if (!Array.isArray(node) && node.type === type) return void out.push({ path: path.join("."), config: node });
    for (const [key, value] of Object.entries(node)) walk(value, [...path, key]);
  };
  walk(config, []);
  return out;
}

class LibraryPage extends CrPage {
  static properties = {
    ...CrPage.properties,
    card: { state: true }, // the library's card: {type, name, center}
    places: { state: true }, // [{urlPath, title, path, config, hash}]
    at: { state: true },
    el: { state: true },
  };

  constructor() {
    super();
    this.at = 0;
  }

  activate() {
    if (this.el && this.card?.type === this.params?.card) return; // back from another page: as it was left
    this.el = this.places = null;
    this.load();
  }

  async load(at = 0) {
    await this.run("Open the editor", async () => {
      const type = this.params?.card;
      const libraries = await this.request("libraries.list");
      this.card = libraries.filter((lib) => lib.enabled).flatMap((lib) => lib.cards ?? []).find((card) => card.type === type && card.center);
      if (!this.card) throw new Error("No card library that is switched on has this editor.");
      const list = await this.request("dashboard.list");
      const found = await Promise.all(
        list.map(async (dashboard) => {
          const urlPath = dashboard.url_path ?? "lovelace";
          try {
            const { config, hash } = await this.request("dashboard.load", { urlPath }, { timeout: 30000 });
            return findCards(config, `custom:${type}`).map((place) => ({ ...place, urlPath, hash, title: dashboard.title || urlPath }));
          } catch {
            return []; // kept in a file, or never edited: nothing to change here
          }
        }),
      );
      this.places = found.flat();
      this.show(at);
    });
  }

  show(at) {
    const place = this.places[at];
    this.at = at;
    this.el = null;
    if (!place) return;
    if (!customElements.get(this.card.type)) throw new Error("The card's code didn't load. Refresh the page.");
    const el = document.createElement(this.card.type);
    el.setConfig(place.config);
    el.hass = this.hass;
    el.centerEditor = { title: place.title, save: (config) => this.save(place, config) };
    this.el = el;
  }

  async save(place, config) {
    await this.request(
      "dashboard.patch",
      { urlPath: place.urlPath, baseHash: place.hash, reason: `${this.card.center.label} edited`, ops: [{ op: "set", path: place.path, value: config }] },
      { timeout: 60000 },
    );
    // the next save starts from what is there now
    const { hash } = await this.request("dashboard.load", { urlPath: place.urlPath }, { timeout: 30000 });
    for (const other of this.places) if (other.urlPath === place.urlPath) other.hash = hash;
    place.config = config;
  }

  updated(changed) {
    super.updated(changed);
    if (changed.has("hass") && this.el) this.el.hass = this.hass;
    if (changed.has("params") && changed.get("params") && this.params?.card !== changed.get("params").card) this.activate();
  }

  render() {
    if (this.error) return html`<div class="page">${this.renderError()}</div>`;
    if (!this.places) return html`<div class="empty">Loading…</div>`;
    if (!this.places.length)
      return html`<div class="page"><div class="empty">
        ${this.card.name || this.card.type} isn't on any dashboard yet. Add it to one first.
        <p><button class="btn" @click=${() => this.request("nav.go", { page: "board", params: { add: `custom:${this.card.type}` } })}>Add it</button></p>
      </div></div>`;
    return html`${
        this.places.length > 1
          ? html`<label class="where">Which one
              <select @change=${(e) => this.show(e.target.selectedIndex)}>
                ${this.places.map((place, i) => html`<option ?selected=${i === this.at}>${place.title}${this.places.filter((p) => p.title === place.title).length > 1 ? ` (${place.path})` : ""}</option>`)}
              </select></label>`
          : nothing
      }
      <div class="stage">${this.el}</div>`;
  }

  static styles = [
    CrPage.styles,
    css`
      :host {
        display: flex;
        flex-direction: column;
        height: 100%;
      }
      .where {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 8px 16px;
      }
      .where select {
        font: inherit;
        min-height: 40px;
      }
      .stage {
        flex: 1;
        min-height: 0;
      }
      .stage > * {
        display: block;
        height: 100%;
        --ha-card-border-radius: 0;
        --ha-card-border-width: 0;
      }
    `,
  ];
}

if (!customElements.get(tag)) customElements.define(tag, LibraryPage);
