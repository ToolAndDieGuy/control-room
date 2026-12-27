// cr-functions: your Functions Board from the dashboard: how each function stands, pausing one for a while (it resumes
// by itself, page open or not), its versions, and what's odd about it. New functions appear by themselves.
//
//   type: custom:cr-functions
//   title: Functions
//   only: [navien, freezer_alarms]              just these (their labels on the board); one makes a single line
//   names: [{ function: navien, name: Hot water, icon: mdi:water-boiler }]
//   show: all                                   or troubled: only what's paused, failing or missing something
//
// Tap a function for its options; hold it to open its board.

import { PackCard, css, html, nothing } from "../kit/card.js";
import { choose, form, icon, list, text, typed } from "../kit/form.js";
import { HOUR, ago, clock, plural, when } from "../kit/format.js";
import { rank } from "../kit/levels.js";
import { nameOf } from "../kit/entities.js";
import { functionsOf, standing } from "../models/functions.js";

const RESUME = "functions_board.resume";

export class FunctionsCard extends PackCard {
  static properties = { ...PackCard.properties, _naming: { state: true } };
  static defaults = { show: "all" };
  static home = true;

  static getStubConfig() {
    return { title: "Functions" };
  }

  static getConfigForm() {
    return form(
      [
        text("title", "Title"),
        typed("only", "Only these functions (empty: all of them)", [], { multiple: true }),
        choose("show", "Show", [
          ["all", "Every function"],
          ["troubled", "Only paused ones and ones with trouble"],
        ]),
        list("names", "Your own names and icons", [{ ...text("function", "Function (its label)"), required: true }, text("name", "Name"), icon("icon", "Icon")]),
      ],
      { only: "By label, as in the address of its board: /functions/navien" },
    );
  }

  _tomorrow(hour) {
    const at = new Date();
    if (at.getHours() >= hour) at.setDate(at.getDate() + 1);
    at.setHours(hour, 0, 0, 0);
    return at.getTime();
  }

  _pause(fn, name, until) {
    this._open = undefined;
    this.send(fn.parts.pause, "on", { key: fn.id, doing: "Pausing…", action: "functions.pause", payload: { pause: fn.parts.pause, name, until } });
  }

  async _save(event, fn) {
    event.preventDefault();
    const name = new FormData(event.target).get("name")?.toString().trim();
    if (!name) return;
    this._naming = undefined;
    const answer = await this.send(fn.parts.version, "set", { key: fn.id, doing: "Saving…", action: "functions.saveVersion", payload: { version: fn.parts.version, name } });
    if (answer.result === "done" || answer.result === "sent") this.say(`Saved as “${name}”`);
  }

  _options(fn, now, name, resumes) {
    const { pause, version, back } = fn.parts;
    return html`${now.troubles.length ? html`<div class="full">${now.troubles.map((t) => html`<div>${t.entity ? html`<b>${nameOf(this.hass, t.entity)}</b>: ${t.text}` : html`<b>${t.text}</b>`}</div>`)}</div>` : nothing}
      ${
        !pause
          ? nothing
          : now.paused
            ? html`${this.button("Resume", { tap: () => ((this._open = undefined), this.send(pause, "off", { key: fn.id, doing: "Resuming…", action: "functions.resume", payload: { pause } })) }, { icon: "mdi:play", cls: "act on" })}
              ${resumes ? html`<span class="note">Resumes by itself ${when(Date.parse(resumes.at), this.hass)}</span>` : nothing}`
            : html`<span class="group"><ha-icon .icon=${"mdi:pause-circle-outline"}></ha-icon>Pause for
                ${this.button("1 h", { tap: () => this._pause(fn, name, Date.now() + HOUR) })}
                ${this.button("4 h", { tap: () => this._pause(fn, name, Date.now() + 4 * HOUR) })}
                ${this.button(`until ${clock(this._tomorrow(7), this.hass)}`, { tap: () => this._pause(fn, name, this._tomorrow(7)) })}
                ${this.button("until I resume it", { tap: () => this._pause(fn, name, null) })}</span
              >`
      }
      ${
        version
          ? html`<span class="group"><ha-icon .icon=${"mdi:source-branch"}></ha-icon>
              ${
                now.versions.length
                  ? html`<select aria-label=${`${name}: version`} @change=${(e) => e.target.value && this.send(version, "set", { key: fn.id, doing: "Switching…", action: "functions.useVersion", payload: { version, name: e.target.value } })}>
                      ${now.version ? nothing : html`<option value="">No version chosen</option>`}
                      ${now.versions.map((v) => html`<option value=${v} ?selected=${v === now.version}>${v}${v === now.version && now.changed ? " (changed since)" : ""}</option>`)}
                    </select>`
                  : "No version saved yet"
              }
              ${
                this._naming === fn.id
                  ? html`<form @submit=${(e) => this._save(e, fn)}><input type="text" name="name" required maxlength="60" placeholder="Name it" aria-label="Name for the version" /><button class="btn" type="submit"><span>Save</span></button></form>`
                  : this.button("Save version", { tap: () => (this._naming = fn.id) })
              }
            </span>`
          : nothing
      }
      ${back && now.version && this.state(back)?.state !== "unavailable" ? this.button("Hold: go back", { hold: () => ((this._open = undefined), this.send(back, "press", { key: fn.id, doing: "Going back…", action: "functions.goBack", payload: { back } })), confirm: true, tap: this.hint("make it what it was before its last switch") }, { icon: "mdi:history", cls: "plain" }) : nothing}
      ${this.button("Open its board", { tap: () => this.page(fn.path) }, { icon: "mdi:sitemap-outline" })}`;
  }

  _line({ fn, now, name, icon: own }) {
    const work = this.work(fn.id);
    const resumes = this.home.later.find((item) => item.action === RESUME && item.target?.entity_id?.includes(fn.parts.pause));
    const loud = now.troubles.find((t) => t.level === "warning");
    const odd = now.troubles.filter((t) => t.level === "normal").length;
    const said = [now.paused && resumes ? `Paused until ${when(Date.parse(resumes.at), this.hass)}` : now.words, now.runs ? plural(now.runs, "run") + " today" : null, Number.isFinite(now.last) ? `last ran ${ago(now.last)}` : null, now.changed ? `changed since “${now.version ?? "saved"}”` : null, odd ? `${odd} unusual` : null].filter(Boolean);
    return this.row({
      icon: own || (now.paused ? "mdi:pause" : "mdi:sitemap-outline"),
      level: work?.level === "warning" ? "warning" : now.level,
      busy: work?.level === "busy",
      name,
      text: work ? work.text : html`${loud ? html`<b class="loud">${loud.text}</b> · ` : nothing}${said.join(" · ")}`,
      press: { tap: () => this.toggleOpen(fn.id), hold: () => this.page(fn.path) },
      title: "Tap to pause it or change its version, hold to open its board",
      drawer: this._open === fn.id ? this._options(fn, now, name, resumes) : nothing,
    });
  }

  render() {
    if (!this.config || !this.hass) return nothing;
    const only = [].concat(this.config.only ?? []).filter(Boolean);
    const own = new Map((this.config.names ?? []).map((n) => [n.function, n]));
    const all = functionsOf(this.hass)
      .filter((fn) => !only.length || only.includes(fn.id))
      .map((fn) => ({ fn, now: standing(fn, (id) => this.state(id)), name: own.get(fn.id)?.name || fn.name, icon: own.get(fn.id)?.icon }))
      .sort((a, b) => (only.length ? only.indexOf(a.fn.id) - only.indexOf(b.fn.id) : rank(b.now.level) - rank(a.now.level) || a.name.localeCompare(b.name)));
    if (!all.length) return this.quiet("mdi:sitemap-outline", only.length ? "No such function" : "No functions", only.length ? `The Functions Board has none labelled ${only.join(", ")}` : "They come from the Functions Board integration");
    const shown = this.config.show === "troubled" ? all.filter(({ now }) => now.level !== "normal") : all;
    const sum = (key) => all.reduce((n, { now }) => n + now[key], 0);
    const wrong = all.filter(({ now }) => now.level === "warning").length;
    const resting = all.filter(({ now }) => now.paused).length;
    const side = html`${this.counts([...(wrong ? [{ level: "warning", text: `${wrong} with trouble` }] : []), ...(resting ? [{ level: "advisory", text: `${resting} paused` }] : [])])}<span>${sum("on")} of ${sum("total")} on, ${plural(sum("runs"), "run")} today</span>`;
    return html`<ha-card>
      ${this.config.title ? this.head({ side }) : nothing}
      ${shown.length ? nothing : this.row({ icon: "mdi:check-circle-outline", name: "All running as they should", text: plural(all.length, "function") })}
      <div class="rows">${shown.map((entry) => this._line(entry))}</div>
    </ha-card>`;
  }

  static styles = [
    ...PackCard.styles,
    css`
      .group {
        display: inline-flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px;
        --mdc-icon-size: 18px;
        color: var(--quiet);
      }
      .group .btn {
        padding: 4px 11px;
      }
      form {
        display: inline-flex;
        gap: 6px;
      }
      @container (min-width: 900px) {
        .rows {
          grid-template-columns: 1fr 1fr;
          column-gap: 12px;
        }
      }
    `,
  ];
}
