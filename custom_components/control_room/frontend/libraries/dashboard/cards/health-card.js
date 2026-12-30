// cr-health: what isn't reporting. First what must never go quiet; everything else that's silent (a TV that's off, a mug
// on the shelf) is one line you can open. One entry for a device, or for a whole integration, with how long it's really
// been gone (from its history: a restart doesn't start the count again) and what to do about it.
//
//   type: custom:cr-health
//   title: Not reporting
//   watched: watched                 the label of what must never go quiet (on a device or any of its entities)
//   away: parked                     the label of what's put away: left out, and mentioned for two days when it's back
//   exclude: [{ integration: mobile_app }]
//   partly: true                     also devices of which only some entities are missing (many always have a few)
//
// Tap a line for its options: reload its integration, open its device, or put it away (that hides its tiles too).

import { PackCard, css, html, nothing } from "../kit/card.js";
import { humanize, items, nameOf, ruleFits } from "../kit/entities.js";
import { exclude, form, text, yes } from "../kit/form.js";
import { plural, span } from "../kit/format.js";
import { cameBack, devicesOf, lastHeard, pulse, survey } from "../models/health.js";

const DAYS = 10;
const PHONES = [{ integration: "mobile_app" }];

export class HealthCard extends PackCard {
  static properties = { ...PackCard.properties, _all: { state: true }, _some: { state: true } };
  static defaults = { title: "Not reporting", watched: "watched", away: "parked" };

  static getStubConfig() {
    return { title: "Not reporting" };
  }

  static getConfigForm() {
    return form(
      [
        text("title", "Title"),
        text("watched", "Label of what must never go quiet"),
        text("away", "Label of what's put away"),
        exclude("Leave out (empty: phones and watches)"),
        yes("partly", "Also list devices of which only a part is missing"),
        yes("hide_empty", "Hide the card when everything watched reports"),
      ],
      { watched: "On a device or any of its entities. These show in amber; the rest stays one line.", partly: "Many devices always have a few that never report." },
    );
  }

  // it reads every entity, so it watches one short text instead of all of them
  shouldUpdate(changed) {
    if (super.shouldUpdate(changed)) return true;
    const now = pulse(this.hass.states);
    if (now === this._pulse) return false;
    this._pulse = now;
    return true;
  }

  _survey() {
    const out = items(this.config.exclude?.length ? this.config.exclude : PHONES);
    return survey(this.hass, { away: this.config.away, watched: this.config.watched, leaveOut: (id) => out.some((rule) => ruleFits(this.hass, id, rule)) });
  }

  load() {
    const { silent, back } = this._survey();
    const ids = [...silent, ...back].map((group) => group.ids[0]).slice(0, 80);
    if (ids.length) this.pull("_past", "history.states", { entities: ids, hours: DAYS * 24 });
    const integrations = [...new Set(silent.map((group) => group.platform).filter(Boolean))].sort();
    if (integrations.length && integrations.join() !== this._asked) {
      this._asked = integrations.join();
      this.pull("_titles", "ha.titles", { integrations });
    }
  }

  _platform(platform) {
    return this._titles?.[platform] || humanize(platform);
  }

  _name(group) {
    return group.kind === "integration" ? this._platform(group.platform) : group.name;
  }

  _quietFor(group) {
    const past = this._past?.[group.ids[0]];
    if (!past?.length) return span(Date.now() - group.since);
    const heard = lastHeard(past);
    return heard === null ? `over ${DAYS} days` : span(Date.now() - heard);
  }

  _reload(group) {
    const [id] = group.ids;
    this._open = undefined;
    this.send(id, "run", {
      key: group.key,
      doing: "Reloading…",
      action: "control.call",
      payload: { action: "homeassistant.reload_config_entry", target: { entity_id: id }, entity: id, expect: { notStates: ["unavailable"] }, timeoutMs: 45000 },
    });
  }

  async _putAway(group, parked) {
    this._open = undefined;
    const name = this._name(group);
    const ids = group.ids;
    const done = await this.ask("maintenance.park", { entityIds: ids, parked, name });
    if (done) this.say(parked ? `${name} is put away. You'll hear when it's back.` : `${name} is back in use`, () => this.ask("maintenance.park", { entityIds: ids, parked: !parked, name }));
  }

  _options(group) {
    const [id] = group.ids;
    const { platform } = group;
    const kin = platform ? devicesOf(this.hass, platform) : 0;
    const reloads = this.isAdmin && platform && this.hass.entities?.[id];
    return html`<div class="full">
        ${group.kind === "integration" ? html`Everything from it is gone: <b>${group.inside.map((thing) => thing.name).join(", ")}</b>.` : html`${platform ? html`From <b>${this._platform(platform)}</b>. ` : nothing}${group.ids.length === 1 ? html`Missing: <b>${nameOf(this.hass, id)}</b>.` : group.ids.length === group.total ? `None of its ${group.total} entities report.` : `${group.ids.length} of its ${group.total} entities are missing.`}`}
      </div>
      ${reloads ? this.button(`Hold: reload ${this._platform(platform)}${kin > 1 ? ` (${kin} devices)` : ""}`, { hold: () => this._reload(group), confirm: true, tap: this.hint(`reload ${this._platform(platform)}`) }, { icon: "mdi:refresh" }) : nothing}
      ${group.device ? this.button("Its device page", { tap: () => this.page(`/config/devices/device/${group.device}`) }, { icon: "mdi:devices" }) : this.button("Details", { tap: () => this.details(id) }, { icon: "mdi:information-outline" })}
      ${this.isAdmin && group.kind !== "integration" ? this.button("Put it away", { tap: () => this._putAway(group, true) }, { icon: "mdi:archive-arrow-down-outline" }) : nothing}
      ${group.kind === "integration" ? nothing : this.locate({ entities: group.ids })}`;
  }

  _line(group, whole) {
    const work = this.work(group.key);
    const loud = group.watched && whole;
    return this.row({
      icon: group.kind === "integration" ? "mdi:puzzle-outline" : "mdi:lan-disconnect",
      level: loud || work?.level === "warning" ? "warning" : "normal",
      offline: !loud,
      busy: work?.level === "busy",
      name: this._name(group),
      text: work
        ? work.text === "Didn't respond"
          ? "Reloaded, still not reporting"
          : work.text
        : group.kind === "integration"
          ? `all of it, ${plural(group.inside.length, group.inside[0].kind === "device" ? "device" : "entity", group.inside[0].kind === "device" ? "devices" : "entities")}`
          : whole
            ? (group.area ?? "")
            : `${group.ids.length} of ${group.total} missing`,
      end: html`<span class="since">${this._quietFor(group)}</span>`,
      press: { tap: () => this.toggleOpen(group.key) },
      title: "Tap for what you can do",
      drawer: this._open === group.key ? this._options(group) : nothing,
    });
  }

  /** Everything it watches, silent or not: the card says how many when all is well. */
  _watched() {
    const label = this.config.watched;
    const carries = (thing) => label && thing?.labels?.includes(label);
    const found = new Set();
    for (const device of Object.values(this.hass.devices ?? {})) if (carries(device)) found.add(device.id);
    for (const entry of Object.values(this.hass.entities ?? {})) if (carries(entry)) found.add(entry.device_id ?? entry.entity_id);
    return found.size;
  }

  render() {
    if (!this.config || !this.hass) return nothing;
    this._pulse = pulse(this.hass.states);
    const { silent, partly, back } = this._survey();
    const now = Date.now();
    const loud = silent.filter((group) => group.watched);
    const rest = silent.filter((group) => !group.watched);
    const returned = back.map((group) => ({ group, at: cameBack(this._past?.[group.ids[0]] ?? [], now) })).filter(({ at }) => at);
    const some = this.config.partly ? partly : [];
    if (this.config.hide_empty) this.hide(!loud.length && !returned.length);
    const total = this._watched();
    const fold = (open, words, toggle) => html`<button class="more" aria-expanded=${open ? "true" : "false"} .press=${{ tap: toggle }}>${words}${open ? "" : " · show"}</button>`;
    return html`<ha-card>
      ${this.head({ side: loud.length ? this.counts([{ level: "warning", text: `${loud.length} of ${total} watched` }]) : total ? `${total} watched` : nothing })}
      ${loud.length ? nothing : this.row({ icon: "mdi:check-circle-outline", name: total ? "Everything watched reports" : "Nothing is watched yet", text: total ? "" : `Give what must never go quiet the label “${this.config.watched}”` })}
      <div class="rows">
        ${loud.map((group) => this._line(group, true))}
        ${returned.map(({ group, at }) =>
          this.row({
            icon: "mdi:archive-arrow-up-outline",
            level: "advisory",
            name: this._name(group),
            text: "was put away and is back",
            end: html`<span class="since">${span(now - at)}</span>`,
            press: { tap: () => (group.device ? this.page(`/config/devices/device/${group.device}`) : this.details(group.ids[0])) },
            acts: this.isAdmin ? this.button("Use it again", { tap: () => this._putAway(group, false) }, { cls: "act", label: `Take ${this._name(group)} back into use` }) : nothing,
          }),
        )}
      </div>
      ${rest.length ? html`${fold(this._all, `${rest.length} other${rest.length === 1 ? "" : "s"} silent`, () => (this._all = !this._all))}${this._all ? html`<div class="rows">${rest.map((group) => this._line(group, true))}</div>` : nothing}` : nothing}
      ${some.length ? html`${fold(this._some, `${plural(some.length, "device")} missing a part`, () => (this._some = !this._some))}${this._some ? html`<div class="rows">${some.map((group) => this._line(group, false))}</div>` : nothing}` : nothing}
    </ha-card>`;
  }

  static styles = [
    ...PackCard.styles,
    css`
      .row .since {
        padding-inline-start: 8px;
      }
    `,
  ];
}
