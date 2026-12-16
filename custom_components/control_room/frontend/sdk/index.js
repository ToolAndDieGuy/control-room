// Control Room card SDK. Card libraries import it from one stable address:
//
//   import { createLibrary, ControlRoomCard, html, css } from "/control_room/sdk.js";
//   const lib = createLibrary({ id: "my-cards" });            // the id in your library.json
//   class HelloCard extends ControlRoomCard { render() { return html`<ha-card>Hello</ha-card>`; } }
//   lib.defineCard("my-hello-card", HelloCard, { name: "Hello", description: "Says hello" });
//
// A library talks to Control Room only through the coordinator, with the permissions its library.json declares:
//   await this.cr.request("maintenance.scan")      (from a card)   or   lib.request(...)  (from anywhere in the library)
// Lit is re-exported, so a library needs no build step and no copy of its own.

import { LitElement, html, nothing } from "../vendor/lit.js";
import { getRuntime, whenRuntime } from "../core/runtime.js";
import { CRError, ERR } from "../core/contracts.js";
import { LEVELS, TOKENS_CSS, levelName, levelVar } from "../core/tokens.js";

export * from "../vendor/lit.js";
export { CRError, ERR, LEVELS, TOKENS_CSS, levelName, levelVar };
export const SDK_VERSION = "1.0";

/** A card library's handle: its coordinator port, and defineCard() for its cards. */
export function createLibrary({ id } = {}) {
  if (!id || !/^[a-z0-9][a-z0-9-]{1,39}$/.test(id))
    throw new CRError(ERR.INVALID, `createLibrary needs the id from library.json, got ${JSON.stringify(id)}`);
  const port = whenRuntime().then((runtime) => runtime.libraryPort(id));
  port.catch(() => {});
  const library = Object.freeze({
    id,
    port,
    /** Ask the coordinator for an action your library.json lists in `permissions`. */
    request: (action, payload, options) => port.then((ctx) => ctx.request(action, payload, options)),
    /** Listen to an event your library.json lists in `listens`; returns a function that stops listening. */
    on(event, fn) {
      let off = null;
      let stopped = false;
      port.then((ctx) => {
        if (!stopped) off = ctx.on(event, fn);
      });
      return () => {
        stopped = true;
        off?.();
      };
    },
    /** Define a card element (once) and announce it to Home Assistant's card picker. */
    defineCard(type, cardClass, { name = type, description = "", preview = true, documentationURL } = {}) {
      cardClass.crLibrary = library;
      if (!customElements.get(type)) customElements.define(type, cardClass);
      window.customCards = window.customCards || [];
      if (!window.customCards.some((card) => card.type === type)) {
        window.customCards.push({ type, name, description, preview, ...(documentationURL ? { documentationURL } : {}) });
      }
      return cardClass;
    },
  });
  return library;
}

/**
 * Base class for Control Room cards: a LitElement with Home Assistant's card interface filled in.
 * - `this.hass` / `this.config`; override validateConfig(config) to check and fill defaults (throw to show an error)
 * - `this.cr`: the library handle (cr.request(...))
 * - watchTemplate(key, template): a live template result in this.templates[key] (needs "ha.subscribeTemplate")
 * - fireAction("tap" | "hold" | "double_tap"): Home Assistant's own tap/hold actions for this card's config
 */
export class ControlRoomCard extends LitElement {
  static properties = { config: { state: true }, templates: { state: true } };

  constructor() {
    super();
    this._hass = undefined;
    this.config = undefined;
    this.templates = {};
    this._watches = new Map(); // key -> {template, variables, sub}
  }

  set hass(hass) {
    const old = this._hass;
    this._hass = hass;
    getRuntime()?.setHass(hass);
    this.hassChanged?.(hass, old);
    this.requestUpdate("hass", old);
  }

  get hass() {
    return this._hass;
  }

  get cr() {
    return this.constructor.crLibrary;
  }

  get isAdmin() {
    return Boolean(this._hass?.user?.is_admin);
  }

  setConfig(config) {
    if (!config || typeof config !== "object") throw new Error("Invalid configuration");
    this.config = this.validateConfig ? this.validateConfig({ ...config }) : config;
  }

  getCardSize() {
    return 3;
  }

  getGridOptions() {
    return { columns: 12, min_columns: 3 };
  }

  fireAction(action = "tap", config = this.config) {
    this.dispatchEvent(new CustomEvent("hass-action", { detail: { config, action }, bubbles: true, composed: true }));
  }

  /** Keep this.templates[key] equal to a template's live result (null clears it). */
  watchTemplate(key, template, variables = {}) {
    const current = this._watches.get(key);
    if (current && current.template === template && JSON.stringify(current.variables) === JSON.stringify(variables)) return;
    this._unwatch(key);
    if (!template) return;
    const watch = { template, variables, sub: null };
    this._watches.set(key, watch);
    if (this.isConnected) this._subscribe(key, watch);
  }

  _subscribe(key, watch) {
    if (!this.cr) return;
    watch.sub = this.cr
      .request("ha.subscribeTemplate", {
        template: watch.template,
        variables: { config: this.config, user: this._hass?.user?.name, ...watch.variables },
        onResult: (result) => {
          this.templates = { ...this.templates, [key]: result };
        },
        onError: (error, meta) => {
          if (!meta?.warning) this.templates = { ...this.templates, [key]: null, [`${key}Error`]: String(error) };
        },
      })
      .catch((err) => {
        this.templates = { ...this.templates, [`${key}Error`]: err?.message ?? String(err) };
        return null;
      });
  }

  _unwatch(key) {
    const watch = this._watches.get(key);
    if (!watch) return;
    this._watches.delete(key);
    Promise.resolve(watch.sub)
      .then((s) => s?.unsubscribe?.())
      .catch(() => {});
  }

  connectedCallback() {
    super.connectedCallback();
    for (const [key, watch] of this._watches) if (!watch.sub) this._subscribe(key, watch);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    for (const watch of this._watches.values()) {
      Promise.resolve(watch.sub)
        .then((s) => s?.unsubscribe?.())
        .catch(() => {});
      watch.sub = null;
    }
  }

  /** A small error card body (for validateConfig problems found later, or missing entities). */
  renderProblem(text) {
    return html`<ha-card><div style="padding:16px;color:var(--error-color)">${text}</div></ha-card>`;
  }
}

export { nothing };
