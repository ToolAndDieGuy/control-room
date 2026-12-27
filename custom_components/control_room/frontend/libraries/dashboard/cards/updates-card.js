// cr-updates: what can be updated, from which version to which, installed from here with a backup first; what you
// skipped (which Home Assistant otherwise hides), and what still waits for a restart, with the restart.
//
//   type: custom:cr-updates
//   title: Updates
//   backup: true                     make a backup first, wherever the update can
//   exclude: [{ entity: update.zigbee_bridge }]      it finds every update by itself

import { PackCard, css, html, nothing } from "../kit/card.js";
import { shareBar } from "../kit/draw.js";
import { isAway, listed, nameOf } from "../kit/entities.js";
import { exclude, form, include, text, yes } from "../kit/form.js";
import { listed as sentenceOf, plural } from "../kit/format.js";
import { step, updateOf } from "../models/updates.js";

const EVERY = [{ domain: "update" }];
const STEPS = { major: "a big step", minor: "new features", patch: "a small fix" };

export class UpdatesCard extends PackCard {
  static properties = { ...PackCard.properties, _skipped: { state: true } };
  static defaults = { title: "Updates", backup: true };

  static getStubConfig() {
    return { title: "Updates" };
  }

  static getConfigForm() {
    return form([
      text("title", "Title"),
      yes("backup", "Make a backup first, wherever that's possible"),
      yes("hide_empty", "Hide the card when everything is up to date"),
      include("Look for (empty: every update)"),
      exclude(),
    ]);
  }

  load() {
    if (this.isAdmin) this.pull("_waiting", "updates.waiting", {});
  }

  get _updates() {
    // updates belong to devices as settings do, so a broad rule must find them too
    const config = { ...this.config, include: this.config.include?.length ? this.config.include : EVERY };
    const found = listed(this.hass, config);
    const every = this.config.include?.length ? found : [...found, ...Object.keys(this.hass.states).filter((id) => id.startsWith("update.") && !this.hass.entities?.[id]?.hidden && !found.some((f) => f.entity === id)).map((entity) => ({ entity }))];
    const out = new Set((this.config.exclude ?? []).map((rule) => rule.entity).filter(Boolean));
    return every
      .filter(({ entity }) => entity.startsWith("update.") && !out.has(entity) && !isAway(this.hass, entity))
      .map((item) => ({ item, state: this.state(item.entity) }))
      .filter(({ state }) => state)
      .map(({ item, state }) => ({ ...updateOf(state), name: item.name || state.attributes.title || nameOf(this.hass, item.entity).replace(/\s*update$/i, "") }))
      .sort((a, b) => b.busy - a.busy || a.name.localeCompare(b.name));
  }

  _options(update) {
    const size = STEPS[step(update.from, update.to)];
    const saves = update.backup && this.config.backup;
    return html`<div class="full">
        ${size ? html`From ${update.from} to <b>${update.to}</b>, ${size}. ` : nothing}${update.summary ? html`${update.summary.slice(0, 400)}${update.summary.length > 400 ? "…" : ""} ` : nothing}${update.auto ? "It also updates by itself." : nothing}
      </div>
      ${
        update.install && this.isAdmin
          ? this.button(saves ? "Hold: back up, then install" : "Hold: install", { hold: () => ((this._open = undefined), this.send(update.id, "install", { action: "updates.install", payload: { entity: update.id, backup: this.config.backup }, doing: saves ? "Backing up first…" : "Starting…" })), confirm: true, tap: this.hint(`install ${update.name} ${update.to}`) }, { icon: "mdi:download", cls: "act on" })
          : nothing
      }
      ${this.button("What's new", { tap: () => this.details(update.id) }, { icon: "mdi:text-box-outline" })}
      ${this.isAdmin ? this.button("Skip this version", { tap: () => ((this._open = undefined), this.send(update.id, "skip", { action: "updates.skip", payload: { entity: update.id }, doing: "Skipping…" })) }, { icon: "mdi:skip-next-outline", cls: "plain" }) : nothing}`;
  }

  _line(update) {
    const work = this.work(update.id);
    return this.row({
      icon: update.busy ? "mdi:progress-download" : "mdi:package-up",
      state: null,
      level: work?.level === "warning" ? "warning" : "advisory",
      busy: work?.level === "busy" || (update.busy && update.percent === null),
      name: update.name,
      text: work ? work.text : update.busy ? html`Installing ${update.to}${update.percent === null ? "…" : html`<span class="far">${shareBar(update.percent / 100, "advisory")}</span>`}` : html`<span class="versions">${update.from ?? "?"} → ${update.to ?? "?"}</span>`,
      press: update.busy ? { tap: () => this.details(update.id) } : { tap: () => this.toggleOpen(update.id) },
      title: "Tap to install or skip it",
      drawer: this._open === update.id && !update.busy ? this._options(update) : nothing,
    });
  }

  _restart() {
    const names = [...new Set((this._waiting ?? []).map((entry) => entry.name))];
    if (!names.length) return nothing;
    const work = this.work("restart");
    return this.row({
      icon: "mdi:restart-alert",
      level: "advisory",
      busy: work?.level === "busy",
      name: "Waiting for a restart",
      text: work ? work.text : sentenceOf(names),
      acts: this.button("Hold: restart", { hold: () => this.send("restart", "run", { action: "updates.restart", payload: {}, doing: "Home Assistant is restarting…" }), confirm: true, tap: this.hint("restart Home Assistant") }, { cls: "act" }),
    });
  }

  render() {
    if (!this.config || !this.hass) return nothing;
    const all = this._updates;
    const open = all.filter((update) => update.waits || update.busy);
    const skipped = all.filter((update) => update.skipped);
    const waiting = this._restart();
    if (this.config.hide_empty) this.hide(!open.length && waiting === nothing);
    return html`<ha-card>
      ${this.head({ side: open.length ? this.counts([{ level: "advisory", text: plural(open.length, "update") }]) : "Up to date" })}
      ${waiting}
      ${open.length || waiting !== nothing ? nothing : this.row({ icon: "mdi:check-circle-outline", name: "Everything is up to date", text: `${all.length} checked` })}
      <div class="rows">${open.map((update) => this._line(update))}</div>
      ${
        skipped.length
          ? html`<button class="more" aria-expanded=${this._skipped ? "true" : "false"} .press=${{ tap: () => (this._skipped = !this._skipped) }}>${skipped.length} skipped${this._skipped ? "" : " · show"}</button>
              ${
                this._skipped
                  ? html`<div class="rows">${skipped.map((update) =>
                      this.row({
                        icon: "mdi:skip-next-outline",
                        name: update.name,
                        text: `${update.from} → ${update.to}`,
                        press: { tap: () => this.details(update.id) },
                        acts: this.isAdmin ? this.button("Offer it again", { tap: () => this.send(update.id, "offer", { action: "updates.offer", payload: { entity: update.id }, doing: "Asking…" }) }) : nothing,
                      }),
                    )}</div>`
                  : nothing
              }`
          : nothing
      }
    </ha-card>`;
  }

  static styles = [
    ...PackCard.styles,
    css`
      .versions {
        font-variant-numeric: tabular-nums;
      }
      .far {
        display: block;
        max-width: 260px;
        margin-top: 5px;
      }
      .row .text .msg {
        display: block;
      }
    `,
  ];
}
