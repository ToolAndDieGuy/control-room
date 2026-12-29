// The Control Room Center: Home Assistant's custom panel element. The shell frames the pages: a header and tabs that
// stay put, routing, and how wide the Center is (which decides the layout). Each page is its own module (kind "ui")
// that joins the coordinator when first shown; everything it does goes through the coordinator to the services.

import { LitElement, css, html, nothing, unsafeCSS } from "../vendor/lit.js";
import { boot, getRuntime } from "../core/runtime.js";
import { TOKENS_CSS } from "../core/tokens.js";
import { kitStyles } from "./kit.js";

const PAGES = [
  { id: "board", label: "Board", tab: true, load: () => import("./pages/board.js") },
  { id: "cards", label: "Cards", tab: true, load: () => import("./pages/cards.js") },
  { id: "settings", label: "Settings", tab: true, load: () => import("./pages/settings.js") },
  { id: "library", load: () => import("./pages/library.js") }, // a tab for each library card that brings an editor
  { id: "advanced", under: "settings", load: () => import("./pages/advanced.js") },
];
const PHONE = 860;
const WIDE = 1600;

class ControlRoomPanel extends LitElement {
  static properties = {
    hass: { attribute: false },
    narrow: { type: Boolean, reflect: true },
    size: { type: String, reflect: true },
    route: { attribute: false },
    panel: { attribute: false },
    _page: { state: true },
    _pageEl: { state: true },
    _loadError: { state: true },
    _checking: { state: true },
    _editors: { state: true }, // [{type, label}]
    _params: { state: true },
  };

  constructor() {
    super();
    this.size = "desktop";
    this._runtime = null;
    this._ctx = null;
    this._editors = [];
    this._params = {};
    this._pages = new Map(); // page id -> {el, ctx}
    this._starting = null;
    this._resize = new ResizeObserver(([entry]) => {
      const width = entry.contentRect.width;
      if (width) this.size = width < PHONE ? "phone" : width < WIDE ? "desktop" : "wide";
    });
  }

  connectedCallback() {
    super.connectedCallback();
    this._resize.observe(this);
    this._starting = this._start();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this._resize.disconnect();
    this._stop();
  }

  get _panelUrl() {
    return `/${this.panel?.url_path ?? "control-room-center"}`;
  }

  async _start() {
    const config = this.panel?.config ?? {};
    this._runtime = getRuntime() ?? boot({ ...config, panelUrl: this._panelUrl, libraries: [] });
    if (this.hass) this._runtime.setHass(this.hass);
    if (this._runtime.has("shell")) await this._runtime.unregister("shell");
    this._ctx = this._runtime.registerUi({
      id: "shell",
      description: "The Center's frame: header and tabs.",
      requires: ["libraries.list", "maintenance.checkTemplates", "nav.*", "notify.toast"],
      listens: ["libraries.changed"],
    });
    this._ctx.on("libraries.changed", () => this._findEditors());
    this._findEditors();
    await this._show();
  }

  /** Card libraries that bring an editor for their card (library.json: `center`) get a tab. */
  async _findEditors() {
    try {
      const libraries = await this._ctx.request("libraries.list");
      this._editors = libraries
        .filter((lib) => lib.enabled && !lib.error)
        .flatMap((lib) => lib.cards ?? [])
        .filter((card) => typeof card.center?.label === "string")
        .map((card) => ({ type: card.type, label: card.center.label.slice(0, 24) }));
    } catch {
      // without the list there are just no extra tabs
    }
  }

  async _stop() {
    await this._starting;
    const ids = ["shell", ...[...this._pages.keys()].map((id) => `page:${id}`)];
    this._pages.clear();
    this._pageEl = null;
    this._ctx = null;
    for (const id of ids) if (this._runtime?.has(id)) await this._runtime.unregister(id);
  }

  updated(changed) {
    if (changed.has("hass") && this.hass) {
      this._runtime?.setHass(this.hass);
      if (this._pageEl) this._pageEl.hass = this.hass;
    }
    if (this._pageEl && (changed.has("size") || changed.has("narrow") || changed.has("_pageEl"))) {
      this._pageEl.size = this.size;
      this._pageEl.narrow = this.narrow;
    }
    if (changed.has("route") && changed.get("route") !== undefined && this._ctx) this._show();
  }

  async _show() {
    const now = await this._ctx.request("nav.current");
    const id = PAGES.some((page) => page.id === now.page) ? now.page : "board";
    this._page = id;
    this._params = now.params;
    this._loadError = null;
    let entry = this._pages.get(id);
    if (!entry) {
      try {
        const module = await PAGES.find((page) => page.id === id).load();
        if (!this._ctx) return; // the panel was closed meanwhile
        if (this._runtime.has(module.definition.id)) await this._runtime.unregister(module.definition.id);
        const ctx = this._runtime.registerUi(module.definition);
        const el = document.createElement(module.tag);
        el.ctx = ctx;
        entry = { el, ctx };
        this._pages.set(id, entry);
      } catch (err) {
        this._loadError = `This page didn't load: ${err?.message ?? err}`;
        console.error("[control-room]", err);
        return;
      }
    }
    if (this._page !== id) return; // moved on meanwhile
    const { el } = entry;
    el.hass = this.hass;
    el.size = this.size;
    el.narrow = this.narrow;
    el.params = now.params;
    this._pageEl = el;
    await this.updateComplete;
    el.activate?.();
  }

  _go(page, params) {
    this._ctx?.request("nav.go", { page, params }).catch(() => {});
  }

  _toggleMenu() {
    this.dispatchEvent(new CustomEvent("hass-toggle-menu", { bubbles: true, composed: true }));
  }

  async _check() {
    this._checking = true;
    try {
      await this._ctx.request("maintenance.checkTemplates", {}, { timeout: 60000 });
      await this._ctx.request("notify.toast", { message: "Checked just now" });
    } catch (err) {
      await this._ctx?.request("notify.toast", { message: `The check didn't finish: ${err?.message ?? err}` });
    } finally {
      this._checking = false;
    }
  }

  async _openDashboard() {
    const { params } = await this._ctx.request("nav.current");
    await this._ctx.request("nav.openDashboard", { view: params.view });
  }

  render() {
    const shown = PAGES.find((page) => page.id === this._page);
    const current = shown?.under ?? shown?.id;
    return html`
      <header>
        ${
          this.narrow
            ? html`<button class="icon" @click=${this._toggleMenu} aria-label="Open the sidebar">
                <ha-icon icon="mdi:menu"></ha-icon>
              </button>`
            : nothing
        }
        <div class="title">Control Room</div>
        <nav aria-label="Control Room">
          ${PAGES.filter((page) => page.tab).map(
            (page) =>
              html`<button class="tab" aria-current=${page.id === current ? "page" : nothing} @click=${() => this._go(page.id)}>
                ${page.label}
              </button>`,
          )}
          ${this._editors.map(
            (card) =>
              html`<button
                class="tab"
                aria-current=${current === "library" && this._params.card === card.type ? "page" : nothing}
                @click=${() => this._go("library", { card: card.type })}
              >
                ${card.label}
              </button>`,
          )}
        </nav>
        <div class="tools">
          <button
            class="btn"
            ?disabled=${this._checking}
            @click=${this._check}
            aria-label="Check now"
            title="Check the dashboard for problems now"
          >
            <ha-icon icon="mdi:refresh"></ha-icon><span>${this._checking ? "Checking…" : "Check now"}</span>
          </button>
          <button class="btn" @click=${this._openDashboard} aria-label="Open on the dashboard" title="Open on the dashboard">
            <ha-icon icon="mdi:open-in-new"></ha-icon><span>Open on the dashboard</span>
          </button>
        </div>
      </header>
      <main>
        ${
          this._loadError
            ? html`<div class="load-error">${this._loadError}</div>`
            : (this._pageEl ?? html`<div class="loading">Loading…</div>`)
        }
      </main>
    `;
  }

  static styles = [
    kitStyles,
    css`
      :host {
        ${unsafeCSS(TOKENS_CSS)}
        display: flex;
        flex-direction: column;
        height: 100vh;
        height: 100dvh;
        box-sizing: border-box;
        overflow: hidden;
        background: var(--primary-background-color);
        color: var(--primary-text-color);
      }
      header {
        flex: none;
        display: flex;
        align-items: center;
        gap: 4px 12px;
        min-height: var(--header-height, 56px);
        padding: var(--safe-area-inset-top, 0px) 16px 0;
        background: var(--app-header-background-color, var(--primary-color));
        color: var(--app-header-text-color, var(--text-primary-color, #fff));
        border-bottom: var(--app-header-border-bottom, 1px solid var(--divider-color));
      }
      header .icon,
      header .btn {
        color: inherit;
      }
      header .btn {
        border-color: color-mix(in srgb, currentColor 35%, transparent);
      }
      .title {
        font-size: 1.25rem;
        flex: 1;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      nav {
        display: flex;
        align-self: stretch;
      }
      .tab {
        font: inherit;
        font-size: 1rem;
        min-height: 48px;
        padding: 0 18px;
        cursor: pointer;
        background: none;
        border: none;
        border-bottom: 3px solid transparent;
        border-top: 3px solid transparent;
        color: inherit;
        opacity: 0.75;
      }
      .tab[aria-current] {
        opacity: 1;
        font-weight: 500;
        border-bottom-color: currentColor;
      }
      .tab:focus-visible {
        outline: 2px solid currentColor;
        outline-offset: -3px;
      }
      .tools {
        display: flex;
        gap: 8px;
      }
      :host([size="phone"]) header {
        flex-wrap: wrap;
        padding-left: 8px;
        padding-right: 8px;
      }
      :host([size="phone"]) .title {
        padding-left: 8px;
      }
      :host([size="phone"]) nav {
        order: 9;
        flex: 1 0 100%;
      }
      :host([size="phone"]) .tab {
        flex: 1;
        padding: 0 4px;
      }
      :host([size="phone"]) .tools {
        gap: 0;
      }
      :host([size="phone"]) .tools .btn {
        width: 44px;
        padding: 0;
        border-color: transparent;
      }
      :host([size="phone"]) .tools .btn span {
        display: none;
      }
      main {
        flex: 1;
        min-height: 0;
        overflow: auto;
      }
      .loading,
      .load-error {
        padding: 32px;
        text-align: center;
        color: var(--secondary-text-color);
      }
      .load-error {
        color: var(--error-color);
      }
    `,
  ];
}

if (!customElements.get("control-room-panel")) customElements.define("control-room-panel", ControlRoomPanel);
