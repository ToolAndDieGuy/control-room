// The Control Room Center: Home Assistant's custom panel element. The shell only frames the pages: header, tabs,
// routing. Each page is its own module (kind "ui") that joins the coordinator when first shown; everything a page
// does goes through the coordinator to the services.

import { LitElement, css, html, nothing, unsafeCSS } from "../vendor/lit.js";
import { boot, getRuntime } from "../core/runtime.js";
import { TOKENS_CSS } from "../core/tokens.js";

const PAGES = [
  { id: "overview", label: "Overview", icon: "mdi:view-dashboard-outline", load: () => import("./pages/overview.js") },
  { id: "organizer", label: "Organizer", icon: "mdi:file-tree-outline", load: () => import("./pages/organizer.js") },
  { id: "maintenance", label: "Maintenance", icon: "mdi:wrench-check-outline", load: () => import("./pages/maintenance.js") },
  { id: "libraries", label: "Cards & packs", icon: "mdi:cards-outline", load: () => import("./pages/libraries.js") },
  { id: "settings", label: "Settings", icon: "mdi:cog-outline", load: () => import("./pages/settings.js") },
  { id: "diagnostics", label: "Diagnostics", icon: "mdi:stethoscope", load: () => import("./pages/diagnostics.js") },
];

class ControlRoomPanel extends LitElement {
  static properties = {
    hass: { attribute: false },
    narrow: { type: Boolean, reflect: true },
    route: { attribute: false },
    panel: { attribute: false },
    _page: { state: true },
    _pageEl: { state: true },
    _loadError: { state: true },
    _drift: { state: true },
    _templateErrors: { state: true },
  };

  constructor() {
    super();
    this._runtime = null;
    this._ctx = null;
    this._pages = new Map(); // page id -> {el, ctx}
    this._offs = [];
    this._starting = null;
  }

  connectedCallback() {
    super.connectedCallback();
    this._starting = this._start();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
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
      description: "The Center's frame: header, tabs and the maintenance badge.",
      requires: ["maintenance.report", "nav.go"],
      listens: ["maintenance.report"],
    });
    this._offs.push(
      this._ctx.on("maintenance.report", (report) => {
        this._drift = report?.counts?.drift ?? null;
        this._templateErrors = report?.counts?.template_errors ?? 0;
      }),
    );
    this._ctx.request("maintenance.report").catch(() => {});
    await this._show(this._pageFromRoute());
  }

  async _stop() {
    await this._starting;
    for (const off of this._offs.splice(0)) off();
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
    if (changed.has("narrow") && this._pageEl) this._pageEl.narrow = this.narrow;
    if (changed.has("route") && changed.get("route") !== undefined && this._ctx) this._show(this._pageFromRoute());
  }

  _pageFromRoute() {
    const id = (this.route?.path ?? "").split("/").filter(Boolean)[0];
    return PAGES.some((page) => page.id === id) ? id : "overview";
  }

  async _show(id) {
    this._page = id;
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
        this._loadError = `The ${id} page failed to load: ${err?.message ?? err}`;
        console.error("[control-room]", err);
        return;
      }
    }
    if (this._page !== id) return; // moved on meanwhile
    const { el } = entry;
    el.hass = this.hass;
    el.narrow = this.narrow;
    el.params = Object.fromEntries(new URLSearchParams(globalThis.location?.search ?? ""));
    this._pageEl = el;
    await this.updateComplete;
    el.activate?.();
  }

  _go(page) {
    this._ctx?.request("nav.go", { page }).catch(() => {});
  }

  _toggleMenu() {
    this.dispatchEvent(new CustomEvent("hass-toggle-menu", { bubbles: true, composed: true }));
  }

  render() {
    const drift = Number(this._drift) || 0;
    const attention = drift + (Number(this._templateErrors) || 0);
    return html`
      <header>
        ${this.narrow
          ? html`<button class="menu" @click=${this._toggleMenu} aria-label="Open the sidebar"><ha-icon icon="mdi:menu"></ha-icon></button>`
          : nothing}
        <div class="title">Control Room Center</div>
        ${attention > 0
          ? html`<button class="badge" @click=${() => this._go("maintenance")} title="Open Maintenance">${attention} to do</button>`
          : nothing}
        <span class="version">${this.panel?.config?.version ? `v${this.panel.config.version}` : ""}</span>
      </header>
      <nav role="tablist" aria-label="Control Room Center">
        ${PAGES.map(
          (page) =>
            html`<button
              role="tab"
              aria-selected=${page.id === this._page ? "true" : "false"}
              class=${page.id === this._page ? "active" : ""}
              @click=${() => this._go(page.id)}
            >
              <ha-icon icon=${page.icon}></ha-icon><span>${page.label}</span>${page.id === "maintenance" && attention > 0
                ? html`<span class="dot" aria-label="needs attention"></span>`
                : nothing}
            </button>`,
        )}
      </nav>
      <main>
        ${this._loadError
          ? html`<div class="load-error">${this._loadError}</div>`
          : (this._pageEl ?? html`<div class="loading">Loading…</div>`)}
      </main>
    `;
  }

  static styles = css`
    :host {
      ${unsafeCSS(TOKENS_CSS)}
      display: flex;
      flex-direction: column;
      height: 100%;
      background: var(--primary-background-color);
      color: var(--primary-text-color);
      font-family: var(--ha-font-family-body, Roboto, sans-serif);
    }
    header {
      display: flex;
      align-items: center;
      gap: 12px;
      height: var(--header-height, 56px);
      padding: 0 16px;
      box-sizing: border-box;
      flex: none;
      background: var(--app-header-background-color, var(--primary-color));
      color: var(--app-header-text-color, var(--text-primary-color, #fff));
      border-bottom: var(--app-header-border-bottom, none);
    }
    .title {
      font-size: 1.25rem;
      font-weight: 400;
      flex: 1;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .version {
      opacity: 0.7;
      font-size: 0.85rem;
    }
    .menu {
      background: none;
      border: none;
      color: inherit;
      cursor: pointer;
      padding: 8px;
      margin-left: -8px;
      line-height: 0;
    }
    .badge {
      font: inherit;
      font-size: 0.85rem;
      cursor: pointer;
      border-radius: 14px;
      padding: 3px 12px;
      color: inherit;
      background: transparent;
      border: 1px solid currentColor;
    }
    nav {
      display: flex;
      gap: 2px;
      padding: 0 8px;
      overflow-x: auto;
      flex: none;
      scrollbar-width: none;
      background: var(--app-header-background-color, var(--primary-color));
      color: var(--app-header-text-color, var(--text-primary-color, #fff));
    }
    nav button {
      font: inherit;
      font-size: 0.9rem;
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 10px 14px;
      cursor: pointer;
      white-space: nowrap;
      background: none;
      border: none;
      border-bottom: 2px solid transparent;
      color: inherit;
      opacity: 0.75;
      position: relative;
    }
    nav button.active {
      opacity: 1;
      border-bottom-color: currentColor;
    }
    nav button:focus-visible {
      outline: 2px solid currentColor;
      outline-offset: -2px;
    }
    nav ha-icon {
      --mdc-icon-size: 18px;
    }
    :host([narrow]) nav button span:not(.dot) {
      display: none;
    }
    .dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: var(--cr-advisory);
      position: absolute;
      top: 8px;
      right: 6px;
    }
    main {
      flex: 1;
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
  `;
}

if (!customElements.get("control-room-panel")) customElements.define("control-room-panel", ControlRoomPanel);
