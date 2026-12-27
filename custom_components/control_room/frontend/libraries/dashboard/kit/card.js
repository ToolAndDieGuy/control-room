// PackCard: what every card of the pack is built on.
//
// - this.state(id) reads an entity and remembers that this card shows it: Home Assistant hands over a new `hass` for
//   every change in the house, and a card only draws again when something it read has changed.
// - load() runs when the card comes into sight and once a minute while it's in sight; pull() keeps what it fetches.
// - send(id, "off") works an entity with feedback: "Turning off…" on its line, and "Didn't respond" when it didn't.
// - head(), row(), icon() and button() draw the pack's shared look (kit/styles.js).
// - `static home = true` gives the card this.home: quieted alarms, the operator log and timed actions, live.

import { ControlRoomCard, html, nothing } from "../../../sdk/index.js";
import { changedAt, heldSince } from "./entities.js";
import { attachPress } from "./press.js";
import { onMinute, onSight } from "./shared.js";
import { kitStyles } from "./styles.js";

export { css, html, nothing, svg } from "../../../sdk/index.js";

const NO_HOME = Object.freeze({ quiet: [], journal: [], later: [] });
const NOTICE_MS = 20000;

export class PackCard extends ControlRoomCard {
  static properties = { ...ControlRoomCard.properties, _open: { state: true } };
  static styles = [kitStyles];
  /** What the config says when it doesn't say. */
  static defaults = {};
  static home = false;
  /** The grid size Home Assistant starts it with. */
  static columns = "full";

  constructor() {
    super();
    this.home = NO_HOME;
    this.inSight = false;
    this.connectedWhileHidden = true; // Home Assistant keeps a card that hides itself on the page
    this._seen = new Set();
    this._works = new Map(); // entity (or any key) -> {text, level, retry}
    this._stop = [];
  }

  createRenderRoot() {
    const root = super.createRenderRoot();
    attachPress(root);
    return root;
  }

  connectedCallback() {
    super.connectedCallback();
    this._stop.push(
      onMinute(() => this.inSight && this._freshen()),
      onSight(this, (now) => {
        if (!now && this.hidden) return; // it hid itself: it still has to find out when to come back
        this.inSight = now;
        if (now) this._freshen();
      }),
    );
    if (this.constructor.home) {
      this._stop.push(
        this.cr.on("home.changed", (home) => {
          this.home = home;
          this.requestUpdate();
        }),
      );
      this.cr.request("home.state").catch(() => {});
    }
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    for (const stop of this._stop) stop();
    this._stop = [];
    this.inSight = false;
  }

  _freshen() {
    if (this.config && this.hass) this.load?.();
    this.requestUpdate();
  }

  // the config ---------------------------------------------------------------------------------------------------------

  validateConfig(config) {
    const merged = { ...this.constructor.defaults, ...config };
    return this.check?.(merged) ?? merged;
  }

  setConfig(config) {
    super.setConfig(config);
    this._open = undefined;
    if (this.inSight && this.hass) this.load?.();
  }

  getGridOptions() {
    return { columns: this.constructor.columns, min_columns: 6 };
  }

  // reading ------------------------------------------------------------------------------------------------------------

  /** An entity, remembered as shown here. */
  state(id) {
    if (!id) return undefined;
    this._seen.add(id);
    return this.hass?.states?.[id];
  }

  shouldUpdate(changed) {
    if (changed.size !== 1 || !changed.has("hass")) return true;
    const before = changed.get("hass");
    const now = this.hass;
    if (!before || !now) return true;
    if (before.entities !== now.entities || before.devices !== now.devices || before.areas !== now.areas) return true;
    if (before.localize !== now.localize || before.locale !== now.locale) return true;
    for (const id of this._seen) if (before.states[id] !== now.states[id]) return true;
    return false;
  }

  willUpdate(changed) {
    super.willUpdate?.(changed);
    this._seen = new Set();
  }

  /** Fetch something through the coordinator and draw again once it's here (an old answer stays until then). */
  async pull(key, action, payload) {
    try {
      const value = await this.cr.request(action, payload, { timeout: 60000 });
      if (this[key] === value) return;
      this[key] = value;
    } catch (err) {
      this[`${key}Error`] = err?.message ?? String(err);
    }
    this.requestUpdate();
  }

  /** In load(): keep the last two days of these at hand, so since() can say how long, restarts included. */
  follow(ids, hours = 48) {
    const wanted = [...new Set(ids)].filter(Boolean);
    if (wanted.length) this.pull("_held", "history.states", { entities: wanted, hours });
  }

  /** Since when an entity is as it is now (ms). */
  since(state) {
    return heldSince(this._held?.[state?.entity_id], state?.state, changedAt(state));
  }

  // doing --------------------------------------------------------------------------------------------------------------

  /** Work an entity and say how it went on its own line. Resolves with the answer (services/control.js). */
  async send(entity, to, { value, key = entity, doing = null, action = "control.run", payload = null } = {}) {
    this._works.set(key, { text: doing ?? DOING[to] ?? "Working", level: "busy" });
    this.requestUpdate();
    let answer;
    try {
      answer = await this.cr.request(action, payload ?? { entity, to, value }, { timeout: 150000 });
    } catch (err) {
      answer = { result: "failed", text: err?.message ?? String(err) };
    }
    if (answer.result === "done" || answer.result === "sent") {
      this._works.delete(key);
    } else {
      const text = { no_response: "Didn't respond", unfinished: "Started, but didn't finish" }[answer.result] ?? (answer.text || "Didn't work");
      const work = { text, level: "warning", retry: () => this.send(entity, to, { value, key, doing, action, payload }) };
      this._works.set(key, work);
      setTimeout(() => {
        if (this._works.get(key) !== work) return;
        this._works.delete(key);
        this.requestUpdate();
      }, NOTICE_MS);
    }
    this.requestUpdate();
    return answer;
  }

  /** What's going on with an entity right now: {text, level: "busy" | "warning", retry} or undefined. */
  work(key) {
    return this._works.get(key);
  }

  /** Ask a service for something that isn't an entity's; a failure is said in a toast. */
  async ask(action, payload, said = null) {
    try {
      const answer = await this.cr.request(action, payload, { timeout: 90000 });
      if (said) this.say(said);
      return answer;
    } catch (err) {
      this.say(err?.message ?? String(err));
      return null;
    }
  }

  say(message, undo = null) {
    this.cr.request("notify.toast", { message, ...(undo ? { action: { text: "Undo", run: undo } } : {}) }).catch(() => {});
  }

  /** Only say how a hold-to-confirm button works. */
  hint(what) {
    return () => this.say(`Press and hold to ${what}`);
  }

  details(entity) {
    if (entity) this.cr.request("nav.details", { entity }).catch(() => {});
  }

  /** Open a page of this dashboard ("power"), or any address ("/config/devices"). */
  page(view) {
    if (!view) return;
    const dashboard = window.location.pathname.split("/").filter(Boolean)[0];
    const path = String(view).startsWith("/") ? view : dashboard ? `/${dashboard}/${view}` : null;
    if (path) this.cr.request("nav.openHA", { path }).catch(() => {});
  }

  toggleOpen(key) {
    this._open = this._open === key ? undefined : key;
  }

  /** Hide the whole card (nothing to show); Home Assistant closes the gap. */
  hide(hidden) {
    if (this.hidden === hidden) return;
    this.hidden = hidden;
    this.toggleAttribute("hidden", hidden);
    if (hidden && !this.inSight) {
      // hidden before it was ever in sight: nothing on the page would wake it, so it loads by itself
      this.inSight = true;
      queueMicrotask(() => this._freshen());
    }
    this.dispatchEvent(new Event("card-visibility-changed", { bubbles: true, composed: true }));
  }

  // drawing ------------------------------------------------------------------------------------------------------------

  /** The title line, when the config has a title: a page behind it, and something said at its end. */
  head({ title = this.config.title, icon = this.config.icon, side = nothing, press = null } = {}) {
    if (!title && side === nothing) return nothing;
    const page = this.config.page;
    const go = press ?? (page ? { tap: () => this.page(page) } : null);
    const inside = html`${icon ? html`<ha-icon .icon=${icon}></ha-icon>` : nothing}
      ${title ? html`<span class="title">${title}</span>` : nothing}
      <span class="side">${side}</span>
      ${go && !press ? html`<ha-icon class="chev" .icon=${"mdi:chevron-right"}></ha-icon>` : nothing}`;
    return go ? html`<button class="head" .press=${go}>${inside}</button>` : html`<div class="head">${inside}</div>`;
  }

  /** A round icon: a name, or an entity's own (Home Assistant picks it by its state). */
  icon(icon, { state = null, busy = false } = {}) {
    return html`<span class="icon ${busy ? "busy" : ""}">
      ${icon || !state ? html`<ha-icon .icon=${icon || "mdi:circle-small"}></ha-icon>` : html`<ha-state-icon .hass=${this.hass} .stateObj=${state}></ha-state-icon>`}
    </span>`;
  }

  /** One line: an icon, a name, what's said about it, and something at its end. */
  row({ icon, state, level = "normal", on = false, offline = false, busy = false, name, text = nothing, end = nothing, press, title, acts = nothing, cls = "", drawer = nothing }) {
    const inside = html`${icon === null ? nothing : this.icon(icon, { state, busy })}
      <span class="text ${cls.includes("stack") ? "stack" : ""}"><b>${name}</b> <span class="msg">${text}</span></span>${end}`;
    return html`<div class="row ${level} ${on && level === "normal" ? "on" : ""} ${offline ? "offline" : ""} ${press ? "" : "still"} ${cls}">
        ${press ? html`<button class="hit" title=${title ?? nothing} .press=${press}>${inside}</button>` : html`<div class="hit">${inside}</div>`} ${acts}
      </div>
      ${drawer === nothing ? nothing : html`<div class="drawer">${drawer}</div>`}`;
  }

  button(text, press, { icon = null, cls = "", disabled = false, label = null } = {}) {
    return html`<button
      class="btn ${cls} ${text ? "" : "round"}"
      ?disabled=${disabled}
      aria-label=${label ?? (text ? nothing : (press.label ?? "Button"))}
      title=${label ?? nothing}
      .press=${press}
    >
      ${icon ? html`<ha-icon .icon=${icon}></ha-icon>` : nothing}${text ? html`<span>${text}</span>` : nothing}
    </button>`;
  }

  /** A card that is one quiet line (nothing to report, or a problem with the card itself). */
  quiet(icon, name, text = "", level = "normal") {
    return html`<ha-card>${this.head()}${this.row({ icon, name, text, level })}</ha-card>`;
  }

  counts(items) {
    return items.map(({ level, text }) => html`<span class="dot ${level}">${text}</span>`);
  }
}

const DOING = {
  on: "Turning on…",
  off: "Turning off…",
  toggle: "Working…",
  stop: "Stopping…",
  lock: "Locking…",
  unlock: "Unlocking…",
  open: "Opening…",
  close: "Closing…",
  press: "Sending…",
  run: "Starting…",
  set: "Setting…",
  start: "Starting…",
  return: "Returning…",
  install: "Starting…",
};
