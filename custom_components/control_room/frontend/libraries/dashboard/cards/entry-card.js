// cr-entry: every way in, and one button that secures them all and checks that they are.
//
//   type: custom:cr-entry
//   title: Entry points
//   entities:
//     - { entity: lock.front_door, battery: sensor.front_door_battery }
//     - { entity: cover.garage_door, blocked_by: binary_sensor.safety_eye }     won't close while that's on
//     - { entity: binary_sensor.kitchen_slider, left_open: 20 }                 amber after 20 minutes open
//   lock_up: true
//
// "Hold to lock up" locks every lock and closes every door it can, watches each until it's done, and says which one
// isn't: a deadbolt that jammed, a door you have to close by hand. Unlocking and opening always have to be held.

import { PackCard, css, html, nothing } from "../kit/card.js";
import { domainOf, isAway, listed, nameOf, whoChanged } from "../kit/entities.js";
import { count, entity, form, list, row, text, yes } from "../kit/form.js";
import { isOffline, listed as said, plural, stateText } from "../kit/format.js";
import { isOn } from "../kit/on.js";

export class EntryCard extends PackCard {
  static properties = { ...PackCard.properties, _locking: { state: true }, _verdict: { state: true } };
  static defaults = { title: "Entry points", lock_up: true, left_open: 15 };

  static getStubConfig(hass) {
    const found = Object.keys(hass?.states ?? {}).filter(
      (id) => /^(lock|cover)\./.test(id) || (id.startsWith("binary_sensor.") && ["door", "window", "garage_door"].includes(hass.states[id].attributes.device_class)),
    );
    return { title: "Entry points", entities: found.slice(0, 6).map((id) => ({ entity: id })) };
  }

  static getConfigForm() {
    return form(
      [
        text("title", "Title"),
        list(
          "entities",
          "Doors, locks and windows",
          row(
            count("left_open", "Amber when open for", { max: 1440, unit: "min" }),
            entity("blocked_by", "Can't close while this is on (a safety eye)", { domain: "binary_sensor" }),
            entity("battery", "Its battery", { domain: "sensor" }),
          ),
        ),
        yes("lock_up", "A button that locks and closes everything"),
        count("left_open", "Amber when open for (unless a line says otherwise)", { max: 1440, unit: "min" }),
      ],
    );
  }

  get _items() {
    return listed(this.hass, this.config).filter((item) => !isAway(this.hass, item.entity));
  }

  load() {
    this.follow(this._items.map((item) => item.entity));
  }

  _kind(item) {
    const domain = domainOf(item.entity);
    return domain === "lock" ? "lock" : domain === "cover" || domain === "valve" ? "cover" : "sensor";
  }

  async _lockUp(open) {
    this._locking = true;
    this._verdict = null;
    const able = open.filter((item) => this._kind(item) !== "sensor" && !(item.blocked_by && isOn(this.hass.states[item.blocked_by])));
    const answers = await Promise.all(able.map(async (item) => ({ item, answer: await this.send(item.entity, this._kind(item) === "lock" ? "lock" : "close") })));
    this._locking = false;
    const failed = answers.filter(({ answer }) => answer.result !== "done").map(({ item }) => item);
    // Judged over every way in, as it is now: one may have been opened meanwhile, and one that is silent isn't known to be closed.
    const items = this._items;
    const silent = items.filter((item) => isOffline(this.state(item.entity)) && !failed.includes(item));
    const left = items.filter((item) => failed.includes(item) || (!silent.includes(item) && !able.includes(item) && isOn(this.state(item.entity))));
    const names = left.map((item) => nameOf(this.hass, item.entity, item.name));
    const unknown = silent.length ? `${said(silent.map((item) => nameOf(this.hass, item.entity, item.name)))} ${silent.length === 1 ? "isn't" : "aren't"} reporting` : "";
    this._verdict = left.length
      ? { level: "warning", text: `Not secured: ${said(names)}${unknown ? `. ${unknown}` : ""}` }
      : unknown
        ? { level: "warning", text: `The rest is locked up. ${unknown}` }
      : { level: "normal", text: `Locked up at ${new Intl.DateTimeFormat(this.hass.locale?.language, { hour: "numeric", minute: "2-digit" }).format(Date.now())}` };
  }

  _line(item) {
    const state = this.state(item.entity);
    const kind = this._kind(item);
    const name = nameOf(this.hass, item.entity, item.name);
    // a jammed lock says so, whatever became of the last try
    const work = state?.state === "jammed" && this.work(item.entity)?.level === "warning" ? null : this.work(item.entity);
    if (!state || isOffline(state)) {
      return this.row({ icon: item.icon, state, name, text: this.silence(state), offline: true, press: { tap: () => this.details(item.entity) } });
    }
    const open = isOn(state);
    const minutes = (Date.now() - this.since(state)) / 60000;
    const patience = Number(item.left_open ?? this.config.left_open);
    const blocked = item.blocked_by && isOn(this.state(item.blocked_by));
    const level = work?.level === "warning" ? "warning" : state.state === "jammed" ? "alarm" : open && patience > 0 && minutes >= patience ? "warning" : open ? "advisory" : "normal";
    const who = whoChanged(this.hass, state);
    const battery = item.battery ? this.state(item.battery) : null;
    const low = battery && Number(battery.state) <= 20;
    const text2 = work
      ? work.text
      : html`${stateText(this.hass, state)}${who ? ` by ${who}` : ""}${blocked && open ? html` · <b class="why">${nameOf(this.hass, item.blocked_by)} is blocked</b>` : nothing}${low ? html` · battery ${stateText(this.hass, battery)}` : nothing}`;
    const busy = work?.level === "busy";
    const press = (to, label) => ({ hold: () => this.send(item.entity, to), confirm: true, tap: this.hint(`${label.toLowerCase()} ${name}`) });
    const act =
      kind === "sensor" || busy
        ? nothing
        : open
          ? this.button(kind === "lock" ? "Lock" : "Close", { tap: () => this.send(item.entity, kind === "lock" ? "lock" : "close") }, { cls: "act", disabled: Boolean(blocked) })
          : this.button(kind === "lock" ? "Unlock" : "Open", press(kind === "lock" ? "unlock" : "open", kind === "lock" ? "Unlock" : "Open"), { cls: "plain", label: `Hold to ${kind === "lock" ? "unlock" : "open"} ${name}` });
    return this.row({
      icon: item.icon,
      state,
      level,
      busy,
      name,
      text: text2,
      end: html`<span class="since">${this.forHow(state)}</span>`,
      press: { tap: () => this.details(item.entity) },
      acts: act,
    });
  }

  render() {
    if (!this.config || !this.hass) return nothing;
    const items = this._items;
    const open = items.filter((item) => isOn(this.state(item.entity)));
    const silent = items.filter((item) => isOffline(this.state(item.entity)));
    const byHand = open.filter((item) => this._kind(item) === "sensor");
    const can = open.filter((item) => this._kind(item) !== "sensor");
    const counts = [...(open.length ? [{ level: "advisory", text: `${open.length} open` }] : []), ...(silent.length ? [{ level: "warning", text: `${silent.length} not reporting` }] : [])];
    const side = counts.length ? this.counts(counts) : items.length ? "All secure" : "";
    return html`<ha-card>
      ${this.head({ side })}
      <div class="rows">${items.map((item) => this._line(item))}</div>
      ${
        this.config.lock_up && (can.length || this._locking || this._verdict)
          ? html`<div class="lockup">
              ${
                can.length || this._locking
                  ? this.button(this._locking ? "Locking up…" : `Hold to lock up (${can.length})`, { hold: () => this._lockUp(open), confirm: true, tap: this.hint("lock and close everything") }, { icon: "mdi:shield-lock-outline", cls: "act on", disabled: this._locking })
                  : nothing
              }
              <span class="note ${this._verdict?.level ?? "normal"}">${this._verdict?.text ?? (byHand.length ? `${said(byHand.map((item) => nameOf(this.hass, item.entity, item.name)))} ${byHand.length === 1 ? "has" : "have"} to be closed by hand` : plural(can.length, "door or lock", "doors and locks").replace(/^/, "Locks and closes "))}</span>
            </div>`
          : nothing
      }
    </ha-card>`;
  }

  static styles = [
    ...PackCard.styles,
    css`
      .lockup {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 4px 8px;
        padding: 10px 8px 4px;
      }
      .lockup .btn {
        min-height: 44px;
        border-radius: 22px;
        padding: 6px 20px;
      }
      .lockup .note.warning {
        color: var(--level);
      }
      .why {
        color: var(--cr-warning);
      }
    `,
  ];
}
