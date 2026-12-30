// cr-alarms: every alarm, warning and advisory from one sensor, one line each, worst first.
//
//   type: custom:cr-alarms
//   entity: sensor.control_room_alarms   its `items` attribute is the list, described below
//   max_advisories: 6                    more than this fold behind "Show N more"
//   history: true                        what came and went in the last day, folded underneath
//   buttons:                             the usual fix, on the line itself
//     - { system: Mailbox, text: Got it, entity: input_boolean.mail_waiting, to: "off" }
//
// Tap a line to open its page. Hold it for the rest: its details, where it is in the 3D home (when there is one), and quieting it on the dashboard until it clears or
// for a while (alerts Home Assistant sends still go out). One that keeps coming and going is called out.
//
// The alarm sensor is one of your own: its state is how many alarms there are, and its `items` attribute lists them, each
// with `p` (1 alarm, 2 warning, 3 advisory), `sys` and `msg` (its name and text), `icon`, `entity` (what to show when it's
// held), `view` (the page to open: `power`, or a full path), `since` (an ISO time) and `k` (a name for the check behind it
// that stays the same while the text changes; without one, the text itself is used).

import { PackCard, html, nothing } from "../kit/card.js";
import { ownSensor, startsOf } from "../kit/entities.js";
import { TO_OPTIONS, usualTo } from "../kit/doing.js";
import { choose, count, entity, form, list, text, yes } from "../kit/form.js";
import { HOUR, ago, long, plural, span, when } from "../kit/format.js";
import { FLICKERS, applyQuiet, cameAndWent, foldAdvisories, quietKey, readAlarms, tally } from "../models/alarms.js";

const DAY_HOURS = 24;

export class AlarmsCard extends PackCard {
  static properties = { ...PackCard.properties, _more: { state: true }, _past: { state: true }, _showQuiet: { state: true } };
  static defaults = { entity: "sensor.control_room_alarms", max_advisories: 6, history: true };
  static home = true;

  static getStubConfig() {
    return { entity: "sensor.control_room_alarms" };
  }

  static getConfigForm() {
    return form(
      [
        text("title", "Title"),
        { ...entity("entity", "Alarm list", { domain: "sensor" }), required: true },
        count("max_advisories", "Advisories to show before folding the rest", { max: 30 }),
        yes("history", "Show what came and went in the last day"),
        list("buttons", "Buttons that fix it", [
          { ...text("system", "On lines about (e.g. Mailbox)"), required: true },
          { ...text("text", "Button text"), required: true },
          { ...entity("entity", "Works"), required: true },
          choose("to", "Does what", TO_OPTIONS),
          yes("confirm", "Has to be held"),
        ]),
      ],
      { buttons: "A button at the end of matching lines, like “Got it” on Mailbox." },
    );
  }

  check(config) {
    if (typeof config.entity !== "string" || !config.entity.includes(".")) throw new Error("cr-alarms needs an entity");
    if (!(Number(config.max_advisories) >= 0)) throw new Error("max_advisories must be a number, 0 or more");
    return { ...config, max_advisories: Number(config.max_advisories) };
  }

  getCardSize() {
    return 1 + readAlarms(this.hass?.states?.[this.config?.entity]).items.length;
  }

  load() {
    if (!this.config.history) return;
    this.pull("_rows", "history.items", { entity: this.config.entity, hours: DAY_HOURS });
    const own = ownSensor(this.hass);
    if (own) this.pull("_own", "history.states", { entities: [own], hours: DAY_HOURS });
  }

  _fixes(item) {
    const fixes = (this.config.buttons ?? []).filter((b) => b.entity && String(b.system ?? "").toLowerCase() === item.system.toLowerCase());
    return fixes.map((fix) => {
      const key = `${quietKey(item)}|${fix.entity}`;
      const work = this.work(key);
      if (work?.level === "busy") return this.button(work.text, {}, { cls: "act", disabled: true });
      const run = () => this.send(fix.entity, fix.to || usualTo(fix.entity), { key });
      return this.button(work ? `${work.text} · Try again` : fix.text || "Fix", fix.confirm ? { hold: run, confirm: true, tap: this.hint(fix.text) } : { tap: run }, {
        cls: "act",
      });
    });
  }

  async _quiet(item, until) {
    this._open = undefined;
    const key = quietKey(item);
    const done = await this.ask("alarms.quiet", { key, name: `${item.system}: ${item.message}`.slice(0, 200), until });
    if (done) this.say(until ? `Quiet until ${when(until, this.hass)}. Alerts still go out.` : "Quiet until it clears. Alerts still go out.", () => this.ask("alarms.unquiet", { key }));
  }

  _options(item, past) {
    const times = past?.times >= FLICKERS ? `Came and went ${past.times} times in the last day. ` : "";
    const hours = item.level === "alarm" ? 1 : 8;
    return html`<div class="full">
        ${times}${item.since ? html`Since <b>${when(Date.parse(item.since), this.hass)}</b>, ${ago(Date.parse(item.since))}.` : nothing}
      </div>
      ${item.entity ? this.button("Details", { tap: () => this.details(item.entity) }, { icon: "mdi:information-outline" }) : nothing}
      ${
        item.quiet
          ? this.button("Show it again", { tap: () => ((this._open = undefined), this.ask("alarms.unquiet", { key: item.quiet.key })) }, { icon: "mdi:bell-outline" })
          : html`${item.level === "alarm" ? nothing : this.button("Quiet until it clears", { tap: () => this._quiet(item, null) }, { icon: "mdi:bell-sleep-outline" })}
            ${this.button(`Quiet for ${plural(hours, "hour")}`, { tap: () => this._quiet(item, Date.now() + hours * HOUR) }, { icon: "mdi:bell-sleep-outline" })}`
      }
      ${this.locate({ entities: [item.entity], system: item.system, back: "Back to the alarms" })}`;
  }

  _line(item, past) {
    const at = item.since ? Date.parse(item.since) : NaN;
    const flickers = past?.times >= FLICKERS;
    return this.row({
      icon: item.icon,
      level: item.quiet ? "normal" : item.level,
      name: item.system,
      text: html`${item.message}<span class="sr">, ${item.level}</span>${flickers ? html` <span class="note">keeps coming back</span>` : nothing}`,
      end: Number.isFinite(at) ? html`<span class="since">${item.quiet?.until ? `quiet until ${when(Date.parse(item.quiet.until), this.hass)}` : span(Date.now() - at)}</span>` : nothing,
      press: { tap: () => (item.view ? this.page(item.view) : this.details(item.entity)), hold: () => this.toggleOpen(quietKey(item)) },
      title: "Tap to open its page, hold for more",
      acts: item.quiet ? nothing : this._fixes(item),
      drawer: this._open === quietKey(item) ? this._options(item, past) : nothing,
    });
  }

  _pastLine(record) {
    const often = record.times > 1;
    const flickers = record.times >= FLICKERS;
    const lasted = record.stays < 60000 ? "under a minute" : long(record.stays);
    return this.row({
      icon: record.icon,
      level: flickers ? "advisory" : "normal",
      name: record.system,
      text: html`${record.message} <span class="note">${often ? `${record.times} times, ${flickers ? "at most " : "up to "}${lasted}` : `for ${lasted}`}</span>`,
      end: html`<span class="since">${ago(record.last)}</span>`,
      press: record.entity ? { tap: () => this.details(record.entity) } : null,
      title: "Tap for its history",
    });
  }

  render() {
    if (!this.config || !this.hass) return nothing;
    const { status, items } = readAlarms(this.state(this.config.entity));
    if (status === "missing") return this.quiet("mdi:help-circle-outline", "No alarm list", `${this.config.entity} doesn't exist in Home Assistant`, "warning");
    if (status === "offline") return this.quiet("mdi:help-circle-outline", "Alarm list not reporting", "Problems may not show here right now", "warning");

    const { active, quieted } = applyQuiet(items, this.home.quiet);
    const past = this.config.history && this._rows ? cameAndWent(this._rows, { starts: Object.values(this._own ?? {}).flatMap(startsOf) }) : [];
    const byKey = new Map(past.map((record) => [record.key, record]));
    const gone = past.filter((record) => !record.still && !items.some((item) => item.key === record.key));
    const { shown, hidden } = foldAdvisories(active, this.config.max_advisories, this._more);
    const foot = (open, label, toggle) => html`<button class="more" aria-expanded=${open ? "true" : "false"} .press=${{ tap: toggle }}>${label}</button>`;
    return html`<ha-card>
      ${this.head()}
      ${
        active.length
          ? html`<div class="head"><span class="side" style="justify-content:flex-start">${this.counts(tally(active))}</span></div>
              <div class="rows">${shown.map((item) => this._line(item, byKey.get(item.key)))}</div>`
          : this.row({ icon: "mdi:check-circle-outline", name: "All systems nominal", text: quieted.length ? "Nothing but what's quieted" : "No alarms, warnings or advisories" })
      }
      ${hidden || this._more ? foot(this._more, hidden ? `Show ${hidden} more` : "Show fewer", () => (this._more = !this._more)) : nothing}
      ${
        quieted.length
          ? html`${foot(this._showQuiet, `${quieted.length} quieted${this._showQuiet ? "" : " · show"}`, () => (this._showQuiet = !this._showQuiet))}
              ${this._showQuiet ? html`<div class="rows">${quieted.map((item) => this._line(item))}</div>` : nothing}`
          : nothing
      }
      ${
        gone.length
          ? html`${foot(this._past, `${gone.length} came and went in the last day${this._past ? "" : " · show"}`, () => (this._past = !this._past))}
              ${this._past ? html`<div class="rows">${gone.slice(0, 30).map((record) => this._pastLine(record))}</div>` : nothing}`
          : nothing
      }
    </ha-card>`;
  }
}
