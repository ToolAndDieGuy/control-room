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
import { HOUR, MINUTE, span } from "./format.js";
import { attachPress } from "./press.js";
import { onMinute, onSight } from "./shared.js";
import { kitStyles } from "./styles.js";

export { css, html, nothing, svg } from "../../../sdk/index.js";

const NO_HOME = Object.freeze({ quiet: [], journal: [], later: [] });
const NOTICE_MS = 20000;
const FOLLOW_HOURS = 48;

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
    this._held = {}; // entity -> its last two days [{t, s}], for since()
    this._heldAt = new Map(); // entity -> when that was fetched
    this._asked = new Set(); // whose is wanted next: since() was asked about them
    this._stop = [];
    this._places = new Map(); // what a drawer is about -> where it is in the 3D home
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

  /** Its settings, for Home Assistant's card dialog and the Board; loaded when someone edits a card. */
  static async getConfigElement() {
    const { cardEditor } = await import("./editor.js");
    return cardEditor(this);
  }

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

  updated(changed) {
    super.updated?.(changed);
    if (this._asked.size && this.inSight) this._lookBack();
  }

  /** In load(), when a card knows it will ask since() about these: they're looked up right away, not after the first draw. */
  follow(ids) {
    for (const id of ids) if (id && !this._heldAt.has(id)) this._asked.add(id);
    if (this._asked.size) this._lookBack();
  }

  async _lookBack() {
    const entities = [...this._asked];
    this._asked.clear();
    for (const id of entities) this._heldAt.set(id, Date.now());
    try {
      Object.assign(this._held, await this.cr.request("history.states", { entities, hours: FOLLOW_HOURS }, { timeout: 60000 }));
      this.requestUpdate();
    } catch {
      // without a history, it counts from what Home Assistant says
    }
  }

  /** Since when an entity is as it is now (ms), by its history: a restart doesn't start the count again. */
  since(state) {
    const id = state?.entity_id;
    const changed = changedAt(state);
    const at = this._heldAt.get(id);
    const newer = changed > at; // it changed after its history was looked up
    if (id && (at === undefined || (newer && Date.now() - at > MINUTE))) this._asked.add(id);
    return newer ? changed : heldSince(this._held[id], state?.state, changed);
  }

  /** The same in words: "5 h", or "over 2 days" when it has been so for as long as was looked back. */
  forHow(state) {
    const since = this.since(state);
    const past = this._held[state?.entity_id];
    const all = past?.length && since === past[0].t && since <= this._heldAt.get(state.entity_id) - FOLLOW_HOURS * HOUR + 2 * MINUTE;
    return `${all ? "over " : ""}${span(Date.now() - since)}`;
  }

  /** Why an entity shows nothing: "Not reporting for 3 h", or it isn't there (right after a start it may still come). */
  silence(state) {
    if (!state) return this.hass?.config?.state && this.hass.config.state !== "RUNNING" ? "Home Assistant is starting" : "Doesn't exist";
    const how = this.forHow(state);
    return how === "now" ? "Not reporting" : `Not reporting for ${how}`;
  }

  // doing --------------------------------------------------------------------------------------------------------------

  /** Work an entity and say how it went on its own line. Resolves with the answer (services/control.js). */
  async send(entity, to, { value, key = entity, doing = null, missed = "Didn't respond", action = "control.run", payload = null } = {}) {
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
      const text = { no_response: missed, unfinished: "Started, but didn't finish" }[answer.result] ?? (answer.text || "Didn't work");
      const work = { text, level: "warning", retry: () => this.send(entity, to, { value, key, doing, missed, action, payload }) };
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

  /**
   * For a drawer: a button that shows these entities (or an alarm's system) in the 3D home, for each 3D home that has a
   * place for them. None has: no button. `back` is what the button that leads back here says.
   */
  locate({ entities = [], system = null, back = "Back to the list" }) {
    const wanted = { entities: entities.filter(Boolean), system };
    if (!wanted.entities.length && !system) return nothing;
    const key = JSON.stringify(wanted);
    if (!this._places.has(key)) {
      this._places.set(key, []);
      this.cr
        .request("places.find", wanted)
        .then((places) => {
          this._places.set(key, places);
          if (places.length) this.requestUpdate();
        })
        .catch(() => this._places.delete(key));
    }
    const places = this._places.get(key);
    return places.map(({ path, title }) =>
      this.button(places.length > 1 ? `Show in ${title}` : "Show in the 3D home", { tap: () => this.ask("places.show", { ...wanted, path, back }) }, { icon: "mdi:home-search-outline" }),
    );
  }

  toggleOpen(key) {
    this._open = this._open === key ? undefined : key;
    this._places.clear(); // looked up again each time a drawer opens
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
