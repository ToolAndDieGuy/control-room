// cr-level-frame: wraps any card (Home Assistant's own, Mushroom, any pack's) and marks it by ISA-101 level.
// Normal (grey) shows nothing; advisory = blue, warning = amber, alarm = red: a bar on the left, and a tint if asked.
//
//   type: custom:cr-level-frame
//   level_template: "{{ 2 if states('sensor.co2') | int(0) > 1500 else 1 if states('sensor.co2') | int(0) > 1000 else 0 }}"
//   # or: level_entity: sensor.l7_level          (its state: 0..3 or normal/advisory/warning/alarm)
//   # with levels: {"on": advisory, "problem": alarm}  to map other states
//   tint: true                                  (optional: a faint wash of the level's colour)
//   card:
//     type: custom:mushroom-template-card
//     primary: CO2
//     ...
// The template is rendered by Home Assistant (live) through Control Room's coordinator.

import { ControlRoomCard, TOKENS_CSS, css, html, levelName, nothing, unsafeCSS } from "../../../sdk/index.js";

export class LevelFrame extends ControlRoomCard {
  static properties = { ...ControlRoomCard.properties, _child: { state: true }, _childError: { state: true } };

  static getStubConfig(hass) {
    const entity = Object.keys(hass?.states ?? {}).find((id) => id.startsWith("sensor.")) ?? "sun.sun";
    return { level_template: "{{ 1 }}", card: { type: "tile", entity } };
  }

  validateConfig(config) {
    if (!config.card || typeof config.card !== "object" || !config.card.type) throw new Error("cr-level-frame needs a card: with a type");
    if (config.level_template && typeof config.level_template !== "string") throw new Error("level_template must be text");
    return { tint: false, ...config };
  }

  setConfig(config) {
    const previous = this.config;
    super.setConfig(config);
    if (JSON.stringify(previous?.card) !== JSON.stringify(this.config.card)) this._makeChild();
    this.watchTemplate("level", this.config.level_template ?? null);
  }

  async _makeChild() {
    this._childError = undefined;
    try {
      const element = await this.cr.request("cards.create", { config: this.config.card });
      element.hass = this.hass;
      this._child = element;
    } catch (err) {
      this._childError = err?.message ?? String(err);
    }
  }

  hassChanged(hass) {
    if (this._child) this._child.hass = hass;
  }

  get level() {
    const { level_entity: entity, levels = {} } = this.config ?? {};
    if (this.config?.level_template) return levelName(this.templates.level);
    if (entity) {
      const state = this.hass?.states?.[entity]?.state;
      return levelName(levels[state] ?? state);
    }
    return "normal";
  }

  getCardSize() {
    return this._child?.getCardSize?.() ?? 2;
  }

  getGridOptions() {
    return this._child?.getGridOptions?.() ?? { columns: 6 };
  }

  render() {
    if (!this.config) return nothing;
    if (this._childError) return this.renderProblem(`cr-level-frame: ${this._childError}`);
    const level = this.level;
    return html`<div class="frame ${level} ${this.config.tint ? "tint" : ""}" data-level=${level}>
      ${this._child ?? nothing}
      <span class="bar" aria-hidden="true"></span><span class="wash" aria-hidden="true"></span>
    </div>`;
  }

  static styles = css`
    :host {
      ${unsafeCSS(TOKENS_CSS)} display: block;
      height: 100%;
    }
    .frame {
      position: relative;
      height: 100%;
      border-radius: var(--cr-radius);
    }
    .bar,
    .wash {
      position: absolute;
      pointer-events: none;
      display: none;
    }
    .bar {
      left: 0;
      top: 8px;
      bottom: 8px;
      width: 4px;
      border-radius: 2px;
    }
    .wash {
      inset: 0;
      border-radius: var(--cr-radius);
      opacity: 0.12;
    }
    .frame.advisory .bar,
    .frame.warning .bar,
    .frame.alarm .bar {
      display: block;
    }
    .frame.tint.advisory .wash,
    .frame.tint.warning .wash,
    .frame.tint.alarm .wash {
      display: block;
    }
    .advisory .bar,
    .advisory .wash {
      background: var(--cr-advisory);
    }
    .warning .bar,
    .warning .wash {
      background: var(--cr-warning);
    }
    .alarm .bar,
    .alarm .wash {
      background: var(--cr-alarm);
    }
  `;
}
