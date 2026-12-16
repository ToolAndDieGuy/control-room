// cr-maintenance-card: the dashboard self-check, live from sensor.control_room_maintenance.
//
//   type: custom:cr-maintenance-card
//   title: Dashboard self-check            (optional)
//   entity: sensor.control_room_maintenance (optional)
//
// Everyone sees the counts (they're the sensor's attributes). Administrators also get Scan, Sync parked tiles
// (press and hold, then confirm: it changes the dashboard) and Open Center. ISA-101: grey when all is well, blue when
// the dashboard needs upkeep, amber when something is missing or a template fails.

import { ControlRoomCard, TOKENS_CSS, css, html, nothing, unsafeCSS } from "../../../sdk/index.js";

const ROWS = [
  { key: "missing", label: "Missing entities", level: "warning" },
  { key: "renamed", label: "Renamed entities (auto-fix)", level: "warning" },
  { key: "new_devices", label: "New devices", level: "advisory" },
  { key: "parked", label: "Parked tiles to sync", level: "advisory" },
  { key: "template_errors", label: "Template errors", level: "warning" },
  { key: "slow_templates", label: "Slow templates", level: "advisory" },
  { key: "unavailable", label: "Unavailable (info)", level: "advisory", info: true },
];

export class MaintenanceCard extends ControlRoomCard {
  static properties = { ...ControlRoomCard.properties, _busy: { state: true } };

  static getStubConfig() {
    return { title: "Dashboard self-check" };
  }

  validateConfig(config) {
    return { title: "Dashboard self-check", entity: "sensor.control_room_maintenance", ...config };
  }

  getCardSize() {
    return 4;
  }

  getGridOptions() {
    return { columns: 12, min_columns: 6 };
  }

  async _act(what) {
    if (this._busy) return;
    this._busy = what;
    try {
      if (what === "scan") {
        const report = await this.cr.request("maintenance.scan");
        await this.cr.request("notify.toast", { message: `Control Room: scan done, ${report?.counts?.drift ?? 0} item(s) need attention` });
      } else if (what === "parked") {
        const plan = await this.cr.request("maintenance.plan", { kind: "parked" });
        if (!plan.changes) {
          await this.cr.request("notify.toast", { message: "Parked tiles are already in sync" });
          return;
        }
        const ok = await this.cr.request("notify.confirm", {
          title: "Sync parked tiles?",
          text: `Hide ${plan.toHide.length} tile(s) of parked entities and show ${plan.toShow.length} again. The dashboard is backed up first.`,
          details: [
            ...plan.toHide.map((t) => `hide  ${t.entity}  (${t.path})`),
            ...plan.toShow.map((t) => `show  ${t.entity}  (${t.path})`),
          ],
          confirm: "Sync",
          hold: true,
        });
        if (!ok) return;
        const result = await this.cr.request("maintenance.syncParked");
        await this.cr.request("notify.toast", { message: `Parked tiles synced (${result.changed} changed)` });
      } else if (what === "open") {
        await this.cr.request("nav.go", { page: "maintenance" });
      }
    } catch (err) {
      await this.cr.request("notify.toast", { message: `Control Room: ${err?.message ?? err}` }).catch(() => {});
    } finally {
      this._busy = undefined;
    }
  }

  render() {
    if (!this.config || !this.hass) return nothing;
    const state = this.hass.states[this.config.entity];
    if (!state) return this.renderProblem(`${this.config.entity} not found: is the Control Room integration set up?`);
    const a = state.attributes ?? {};
    const drift = Number(state.state);
    const counts = { ...a, parked: (a.parked_to_hide ?? 0) + (a.parked_to_show ?? 0) };
    const known = Number.isFinite(drift);
    const level = !known ? "normal" : a.missing || a.renamed || a.template_errors ? "warning" : drift > 0 ? "advisory" : "normal";
    const shown = ROWS.filter((row) => (counts[row.key] ?? 0) > 0);
    return html`
      <ha-card class=${level}>
        <div class="head">
          <ha-icon icon=${level === "normal" ? "mdi:clipboard-check-outline" : "mdi:clipboard-alert-outline"}></ha-icon>
          <div class="title">${this.config.title}</div>
          <div class="count">${known ? (drift === 0 ? "All clear" : `${drift} to do`) : state.state}</div>
        </div>
        ${shown.length
          ? html`<div class="rows">
              ${shown.map(
                (row) => html`<div class="row ${row.info ? "info" : row.level}"><span>${row.label}</span><b>${counts[row.key]}</b></div>`,
              )}
            </div>`
          : nothing}
        <div class="foot">
          <span class="meta">${a.refs ?? 0} entities referenced${a.baseline ? "" : " · no baseline yet"}</span>
          ${this.isAdmin
            ? html`<span class="actions">
                <button @click=${() => this._act("scan")} ?disabled=${Boolean(this._busy)}>
                  ${this._busy === "scan" ? "Scanning…" : "Scan"}
                </button>
                ${counts.parked
                  ? html`<button @click=${() => this._act("parked")} ?disabled=${Boolean(this._busy)}>Sync parked</button>`
                  : nothing}
                <button class="primary" @click=${() => this._act("open")}>Open Center</button>
              </span>`
            : nothing}
        </div>
      </ha-card>
    `;
  }

  static styles = css`
    :host {
      ${unsafeCSS(TOKENS_CSS)} display: block;
    }
    ha-card {
      padding: 12px 16px;
      border-left: 4px solid transparent;
    }
    ha-card.advisory {
      border-left-color: var(--cr-advisory);
    }
    ha-card.warning {
      border-left-color: var(--cr-warning);
    }
    .head {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .head ha-icon {
      color: var(--cr-normal);
    }
    ha-card.advisory .head ha-icon {
      color: var(--cr-advisory);
    }
    ha-card.warning .head ha-icon {
      color: var(--cr-warning);
    }
    .title {
      flex: 1;
      font-weight: 500;
      font-size: 1rem;
    }
    .count {
      color: var(--secondary-text-color);
      font-variant-numeric: tabular-nums;
    }
    .rows {
      margin: 10px 0 4px;
      display: grid;
      gap: 4px;
    }
    .row {
      display: flex;
      justify-content: space-between;
      padding: 4px 8px;
      border-radius: 6px;
      background: var(--secondary-background-color, rgba(0, 0, 0, 0.04));
    }
    .row b {
      font-variant-numeric: tabular-nums;
    }
    .row.warning b {
      color: var(--cr-warning);
    }
    .row.advisory b {
      color: var(--cr-advisory);
    }
    .row.info {
      color: var(--secondary-text-color);
    }
    .foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-top: 8px;
      flex-wrap: wrap;
    }
    .meta {
      color: var(--secondary-text-color);
      font-size: 0.85rem;
    }
    .actions {
      display: flex;
      gap: 6px;
    }
    button {
      font: inherit;
      font-size: 0.85rem;
      padding: 4px 12px;
      border-radius: 16px;
      border: 1px solid var(--divider-color);
      background: transparent;
      color: var(--primary-text-color);
      cursor: pointer;
    }
    button.primary {
      border-color: var(--primary-color);
      color: var(--primary-color);
    }
    button:disabled {
      opacity: 0.5;
      cursor: default;
    }
  `;
}
