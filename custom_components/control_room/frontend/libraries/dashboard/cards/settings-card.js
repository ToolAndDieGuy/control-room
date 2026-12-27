// cr-settings: numbers, choices, switches and times you set, with a way back.
//
//   type: custom:cr-settings
//   title: Recirculation
//   locked: true            nothing changes until you tap Change (it locks itself again after two minutes)
//   review: true            several changes at once: they wait, marked "100 → 105", until you Apply or Discard them
//   entities:
//     - { entity: input_number.call_below, usual: 100, note: Lower saves gas; higher is hot sooner }
//     - input_select.mode
//     - automation.morning
//     - input_datetime.restart_time
//
// One that isn't at its usual value says so and offers to put it back; tap its name to see what it was before, and when
// it was changed, from Home Assistant's own history.

import { PackCard, css, html, nothing } from "../kit/card.js";
import { domainOf, isAway, listed, nameOf } from "../kit/entities.js";
import { decimal, form, include, list, row, text, yes } from "../kit/form.js";
import { ago, isOffline, number, plural, stateParts, stateText, valueText, when } from "../kit/format.js";
import { isOn } from "../kit/on.js";

const SETTLE_MS = 800;
const LOCK_MS = 120000;
const SWITCHES = new Set(["input_boolean", "switch", "automation", "light", "fan"]);
const NUMBERS = new Set(["input_number", "number", "counter"]);
const CHOICES = new Set(["input_select", "select"]);

const places = (step) => Math.min(6, String(step).split(".")[1]?.length ?? 0);

export class SettingsCard extends PackCard {
  static properties = { ...PackCard.properties, _unlocked: { state: true } };

  constructor() {
    super();
    this._drafts = new Map(); // entity -> the value waiting to be sent
    this._timers = new Map();
  }

  static getStubConfig(hass) {
    const found = Object.keys(hass?.states ?? {}).filter((id) => /^(input_number|input_select|input_boolean|input_datetime)\./.test(id));
    return { title: "Settings", entities: found.slice(0, 5).map((entity) => ({ entity })) };
  }

  static getConfigForm() {
    return form(
      [
        text("title", "Title"),
        list("entities", "Settings", row(text("usual", "Its usual value"), text("note", "What it's for, in a few words"), decimal("step", "One tap changes it by (empty: its own)")), { note: "note" }),
        include(),
        yes("locked", "Locked until you tap Change"),
        yes("review", "Collect changes, then apply them together"),
      ],
      { review: "For settings that belong together: nothing is sent until you press Apply." },
    );
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    for (const timer of this._timers.values()) clearTimeout(timer);
    clearTimeout(this._lockTimer);
    clearInterval(this._repeat);
  }

  get _items() {
    return listed(this.hass, this.config).filter((item) => !isAway(this.hass, item.entity));
  }

  _unlock() {
    this._unlocked = true;
    clearTimeout(this._lockTimer);
    this._lockTimer = setTimeout(() => (this._unlocked = false), LOCK_MS);
  }

  /** A new value: sent a moment after the last tap, or kept until Apply. */
  _set(id, value, now = false) {
    this._drafts.set(id, value);
    if (this.config.locked) this._unlock();
    clearTimeout(this._timers.get(id));
    if (!this.config.review) this._timers.set(id, setTimeout(() => this._commit(id), now ? 0 : SETTLE_MS));
    this.requestUpdate();
  }

  async _commit(id) {
    if (!this._drafts.has(id)) return null;
    const value = this._drafts.get(id);
    const domain = domainOf(id);
    const answer = SWITCHES.has(domain) ? await this.send(id, value ? "on" : "off", { doing: "Setting…" }) : await this.send(id, "set", { value });
    if (this._drafts.get(id) === value) this._drafts.delete(id);
    this.requestUpdate();
    return answer;
  }

  async _apply() {
    const ids = [...this._drafts.keys()];
    const before = new Map(ids.map((id) => [id, this._now(id)]));
    const answers = await Promise.all(ids.map((id) => this._commit(id)));
    const good = answers.filter((answer) => answer?.result === "done" || answer?.result === "sent").length;
    const undo = () => {
      for (const [id, value] of before) this._drafts.set(id, value);
      this._apply();
    };
    this.say(good === ids.length ? `${plural(good, "setting")} changed` : `${good} of ${ids.length} settings changed`, undo);
  }

  /** The value as this card sends it. */
  _now(id) {
    const state = this.hass.states[id];
    const domain = domainOf(id);
    if (NUMBERS.has(domain)) return Number(state.state);
    if (SWITCHES.has(domain)) return isOn(state);
    if (domain === "input_datetime") {
      const { has_date: hasDate, has_time: hasTime } = state.attributes;
      const [first, second] = String(state.state).split(" ");
      return { ...(hasDate ? { date: first } : {}), ...(hasTime ? { time: hasDate ? second : first } : {}) };
    }
    return state.state;
  }

  /** The usual value, in the same form; undefined when none was given. */
  _usual(item) {
    if (item.usual === undefined || item.usual === null || item.usual === "") return undefined;
    const domain = domainOf(item.entity);
    if (NUMBERS.has(domain)) return Number(item.usual);
    if (SWITCHES.has(domain)) return ["on", "true", "yes"].includes(String(item.usual).toLowerCase());
    if (domain === "input_datetime") {
      const [a, b] = String(item.usual).split(" ");
      return /:/.test(a) ? { time: a.length === 5 ? `${a}:00` : a } : { date: a, ...(b ? { time: b } : {}) };
    }
    return String(item.usual);
  }

  _say(id, value) {
    const state = this.hass.states[id];
    const domain = domainOf(id);
    if (NUMBERS.has(domain)) return valueText(this.hass, state, Number(value));
    if (SWITCHES.has(domain)) return value ? "on" : "off";
    if (domain === "input_datetime") return stateText(this.hass, { ...state, state: [value.date, value.time].filter(Boolean).join(" ") });
    return this.hass.formatEntityState?.(state, String(value)) ?? String(value);
  }

  _nudge(item, state, way) {
    const step = Number(item.step) || Number(state.attributes.step) || 1;
    const { min = -Infinity, max = Infinity } = state.attributes;
    const from = this._drafts.has(item.entity) ? this._drafts.get(item.entity) : Number(state.state);
    const to = Math.min(max, Math.max(min, Number((Math.round((from + way * step) / step) * step).toFixed(places(step)))));
    if (to !== from) this._set(item.entity, to);
  }

  _hold(item, state, way) {
    clearInterval(this._repeat);
    this._repeat = setInterval(() => this._nudge(item, state, way), 110);
    const stop = () => {
      clearInterval(this._repeat);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
  }

  _field(item, state, value) {
    const id = item.entity;
    const domain = domainOf(id);
    const fixed = this.config.locked && !this._unlocked;
    const name = nameOf(this.hass, id, item.name);
    if (NUMBERS.has(domain)) {
      const { min, max } = state.attributes;
      const step = (way, icon) => ({
        icon,
        cls: "round",
        label: `${way > 0 ? "Raise" : "Lower"} ${name}`,
        disabled: fixed || (way > 0 ? value >= max : value <= min),
      });
      const shown = { ...state, state: String(value) };
      const parts = stateParts(this.hass, shown);
      return html`${this.button("", { tap: () => this._nudge(item, state, -1), hold: () => this._hold(item, state, -1) }, step(-1, "mdi:minus"))}
        <span class="value amount">${Number.isFinite(value) ? number(value, this.hass, Math.max(places(state.attributes.step ?? 1), 0)) : "—"}${parts.unit ? html`<small>${parts.unit}</small>` : nothing}</span>
        ${this.button("", { tap: () => this._nudge(item, state, 1), hold: () => this._hold(item, state, 1) }, step(1, "mdi:plus"))}`;
    }
    if (SWITCHES.has(domain))
      return html`<button class="switch" role="switch" aria-checked=${value ? "true" : "false"} aria-label=${name} ?disabled=${fixed} .press=${{ tap: () => this._set(id, !value, true) }}></button>`;
    if (CHOICES.has(domain))
      return html`<select aria-label=${name} ?disabled=${fixed} @change=${(e) => this._set(id, e.target.value, true)}>
        ${(state.attributes.options ?? []).map((option) => html`<option value=${option} ?selected=${option === value}>${this.hass.formatEntityState?.(state, option) ?? option}</option>`)}
      </select>`;
    if (domain === "input_datetime") {
      const { has_date: hasDate, has_time: hasTime } = state.attributes;
      return html`${hasDate ? html`<input type="date" aria-label=${name} ?disabled=${fixed} .value=${value.date ?? ""} @change=${(e) => e.target.value && this._set(id, { ...value, date: e.target.value }, true)} />` : nothing}
      ${hasTime ? html`<input type="time" aria-label=${name} ?disabled=${fixed} .value=${String(value.time ?? "").slice(0, 5)} @change=${(e) => e.target.value && this._set(id, { ...value, time: `${e.target.value}:00` }, true)} />` : nothing}`;
    }
    if (domain === "input_text" || domain === "text")
      return html`<input type="text" aria-label=${name} ?disabled=${fixed} .value=${String(value ?? "")} @change=${(e) => this._set(id, e.target.value, true)} />`;
    return html`<span class="value">${stateText(this.hass, state)}</span>`;
  }

  async _look(item) {
    this.toggleOpen(item.entity);
    if (this._open !== item.entity) return;
    const got = await this.ask("history.states", { entities: [item.entity], hours: 240 });
    const rows = (got?.[item.entity] ?? []).filter((r) => r.s !== "unavailable" && r.s !== "unknown");
    // Home Assistant writes its history a few seconds behind: what it is now belongs at the end
    const now = this.hass.states[item.entity];
    if (rows.length && rows[rows.length - 1].s !== now.state) rows.push({ t: Date.parse(now.last_changed), s: now.state });
    let i = rows.length - 1;
    while (i > 0 && rows[i - 1].s === rows[i].s) i -= 1;
    this._before = { id: item.entity, was: i > 0 ? rows[i - 1].s : null, at: i > 0 ? rows[i].t : null, since: rows[0]?.t };
    this.requestUpdate();
  }

  /** `told`: its note already stands on its line. */
  _past(item, state, told) {
    const known = this._before?.id === item.entity ? this._before : null;
    const domain = domainOf(item.entity);
    const back = () => {
      const value = NUMBERS.has(domain) ? Number(known.was) : SWITCHES.has(domain) ? known.was === "on" : known.was;
      if (domain === "input_datetime") {
        const [a, b] = known.was.split(" ");
        return this._set(item.entity, /:/.test(a) ? { time: a } : { date: a, ...(b ? { time: b } : {}) }, true);
      }
      return this._set(item.entity, value, true);
    };
    const was = known?.was === undefined || known?.was === null ? null : NUMBERS.has(domain) ? valueText(this.hass, state, Number(known.was)) : (this.hass.formatEntityState?.(state, known.was) ?? known.was);
    return html`<div class="full">
        ${item.note && !told ? html`${item.note}<br />` : nothing}
        ${!known ? "Looking at its history…" : was !== null ? html`Was <b>${was}</b> until ${when(known.at, this.hass)}, ${ago(known.at)}.` : `Not changed in the last ${known.since ? (Date.now() - known.since < 1.5 * 86400000 ? "day" : `${Math.round((Date.now() - known.since) / 86400000)} days`) : "ten days"}.`}
      </div>
      ${was !== null ? this.button(`Put back ${was}`, { tap: back }, { icon: "mdi:undo", disabled: this.config.locked && !this._unlocked }) : nothing}
      ${this.button("Details", { tap: () => this.details(item.entity) }, { icon: "mdi:information-outline" })}`;
  }

  _line(item) {
    const id = item.entity;
    const state = this.state(id);
    const name = nameOf(this.hass, id, item.name);
    if (!state || isOffline(state)) {
      if (state?.state !== "unknown" || !NUMBERS.has(domainOf(id))) return this.row({ icon: item.icon || null, name, text: state ? "Not reporting" : "Doesn't exist", offline: true, press: { tap: () => this.details(id) } });
    }
    const now = this._now(id);
    const drafted = this._drafts.has(id);
    const value = drafted ? this._drafts.get(id) : now;
    const usual = this._usual(item);
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const unusual = usual !== undefined && !same(usual, value);
    const work = this.work(id);
    const waiting = drafted && this.config.review && !same(value, now);
    const said = work
      ? work.text
      : waiting
        ? html`${this._say(id, now)} → ${this._say(id, value)}`
        : unusual
          ? html`Usually ${this._say(id, usual)}`
          : (item.note ?? nothing);
    return html`<div class="row setting ${work?.level === "warning" ? "warning" : waiting ? "waiting" : unusual ? "unusual" : ""}">
        <button class="hit" title="Tap for what it was before" .press=${{ tap: () => this._look(item) }}>
          ${item.icon ? this.icon(item.icon) : nothing}<span class="text stack"><b>${name}</b><span class="msg">${said}</span></span>
        </button>
        <span class="acts">
          ${unusual && !waiting && !work && !(this.config.locked && !this._unlocked) ? this.button("Put back", { tap: () => this._set(id, usual, true) }, { icon: "mdi:undo", cls: "plain back", label: `Put back to ${this._say(id, usual)}` }) : nothing}
          ${this._field(item, state, value)}
        </span>
      </div>
      ${this._open === id ? html`<div class="drawer">${this._past(item, state, said === item.note)}</div>` : nothing}`;
  }

  render() {
    if (!this.config || !this.hass) return nothing;
    const items = this._items;
    const fixed = this.config.locked && !this._unlocked;
    const waiting = this.config.review ? [...this._drafts].filter(([id, value]) => JSON.stringify(value) !== JSON.stringify(this._now(id))).length : 0;
    const side = this.config.locked
      ? fixed
        ? this.button("Change", { tap: () => this._unlock() }, { icon: "mdi:lock-outline" })
        : this.button("Lock", { tap: () => (this._unlocked = false) }, { icon: "mdi:lock-open-variant-outline" })
      : nothing;
    return html`<ha-card>
      ${this.head({ side })}
      ${items.length ? nothing : this.row({ icon: "mdi:tune", name: "No settings chosen", text: "Edit this card to add some" })}
      <div class="rows grid">${items.map((item) => this._line(item))}</div>
      ${
        waiting
          ? html`<div class="foot">
              <span class="note">${plural(waiting, "change")} waiting</span>
              ${this.button("Discard", { tap: () => (this._drafts.clear(), this.requestUpdate()) }, { cls: "plain" })}
              ${this.button("Apply", { tap: () => this._apply() }, { icon: "mdi:check", cls: "act on" })}
            </div>`
          : nothing
      }
    </ha-card>`;
  }

  static styles = [
    ...PackCard.styles,
    css`
      .setting .hit {
        min-height: 52px;
      }
      .amount {
        min-width: 62px;
        text-align: center;
        font-weight: 500;
      }
      .acts .btn.round {
        width: 40px;
        min-height: 40px;
        border-radius: 20px;
      }
      .unusual .msg,
      .waiting .msg {
        color: var(--cr-advisory) !important;
      }
      .waiting {
        background: color-mix(in srgb, var(--cr-advisory) 10%, transparent);
      }
      .foot {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 8px;
        padding: 10px 8px 4px;
      }
      .foot .note {
        flex: 1;
      }
      select {
        max-width: 170px;
      }
      @container (min-width: 760px) {
        .grid {
          grid-template-columns: 1fr 1fr;
          column-gap: 16px;
        }
      }
      @container (max-width: 420px) {
        .back span {
          display: none;
        }
        .back {
          padding: 0;
        }
        .acts input[type="date"] {
          max-width: 132px;
        }
      }
    `,
  ];
}
