// Settings: what Control Room manages and how the maintenance check judges it. Saved through the integration, which
// validates everything before keeping any of it.

import { css, html, nothing } from "../../vendor/lit.js";
import { LEVELS } from "../../core/tokens.js";
import { CrPage } from "../kit.js";

export const tag = "cr-page-settings";
export const definition = {
  id: "page:settings",
  description: "The Center's Settings page.",
  requires: ["settings.*", "dashboard.list", "ha.callWS", "notify.*"],
  listens: ["settings.changed"],
};

const LISTS = [
  ["ignore_device_integrations", "Integrations whose new devices aren't news", "Churn, like music_assistant."],
  ["unavailable_ignore_integrations", "Integrations left out of the unavailable list", "e.g. cast, mobile_app"],
  ["unavailable_ignore_domains", "Domains left out of the unavailable list", "e.g. media_player"],
  ["unavailable_ignore_labels", "Labels left out of the unavailable list", "e.g. needs_review"],
  ["unavailable_ignore_entities", "Entities left out of the unavailable list (patterns)", "e.g. switch.dishwasher_*"],
];
const DEFAULT_COLORS = { normal: "#9e9e9e", advisory: "#2196f3", warning: "#ffc107", alarm: "#f44336" };
const split = (text) => [
  ...new Set(
    String(text)
      .split(/[\s,]+/)
      .map((s) => s.trim())
      .filter(Boolean),
  ),
];

class SettingsPage extends CrPage {
  static properties = {
    ...CrPage.properties,
    settings: { state: true },
    draft: { state: true },
    dashboards: { state: true },
    labels: { state: true },
  };

  activate() {
    this.listen("settings.changed", (settings) => {
      this.settings = settings;
      if (!this.draft) this.draft = structuredClone(settings);
    });
    this.run("Load", async () => {
      const [settings, dashboards, labels] = await Promise.all([
        this.request("settings.get", { force: true }),
        this.request("dashboard.list"),
        this.request("ha.callWS", { type: "config/label_registry/list" }).catch(() => []),
      ]);
      this.settings = settings;
      this.draft = structuredClone(settings);
      this.dashboards = dashboards;
      this.labels = labels;
    });
  }

  set(key, value) {
    this.draft = { ...this.draft, [key]: value };
  }

  get dirty() {
    return this.draft && this.settings && JSON.stringify(this.draft) !== JSON.stringify(this.settings);
  }

  save() {
    return this.run("Save settings", async () => {
      const changes = {};
      for (const [key, value] of Object.entries(this.draft)) {
        if (JSON.stringify(value) !== JSON.stringify(this.settings[key])) changes[key] = value;
      }
      this.settings = await this.request("settings.update", { changes });
      this.draft = structuredClone(this.settings);
      this.toast("Settings saved");
    });
  }

  render() {
    const d = this.draft;
    if (!d)
      return html`<div class="page">
        ${this.renderError()}
        <div class="empty">Loading…</div>
      </div>`;
    const admin = this.isAdmin;
    return html`<div class="page">
      <div class="row">
        <h1>Settings</h1>
        <span class="spacer"></span>
        <button class="btn" ?disabled=${!this.dirty} @click=${() => (this.draft = structuredClone(this.settings))}>Undo changes</button>
        <button class="btn primary" ?disabled=${!this.dirty || !admin || Boolean(this.busy)} @click=${() => this.save()}>Save</button>
      </div>
      ${this.renderError()}
      <section class="surface section form">
        <h2>Dashboard</h2>
        <label class="field"
          ><span>The dashboard Control Room manages</span>
          <select .value=${d.dashboard} @change=${(e) => this.set("dashboard", e.target.value)}>
            ${(this.dashboards ?? []).map(
              (x) =>
                html`<option value=${x.url_path} ?selected=${x.url_path === d.dashboard}>${x.title} (/${x.url_path}, ${x.mode})</option>`,
            )}
            ${(this.dashboards ?? []).some((x) => x.url_path === d.dashboard)
              ? nothing
              : html`<option value=${d.dashboard} selected>/${d.dashboard} (not found)</option>`}
          </select></label
        >
        <div class="two">
          <label class="field"
            ><span>Sidebar title</span
            ><input type="text" maxlength="40" .value=${d.panel_title} @input=${(e) => this.set("panel_title", e.target.value)}
          /></label>
          <label class="field"
            ><span>Sidebar icon</span
            ><input type="text" .value=${d.panel_icon} @input=${(e) => this.set("panel_icon", e.target.value.trim())}
          /></label>
        </div>
      </section>
      <section class="surface section form">
        <h2>Maintenance</h2>
        <label class="field"
          ><span>The label that parks an entity (its tiles hide until it's back)</span>
          <select .value=${d.parked_label} @change=${(e) => this.set("parked_label", e.target.value)}>
            <option value="" ?selected=${!d.parked_label}>(none: don't manage parked tiles)</option>
            ${(this.labels ?? []).map(
              (l) => html`<option value=${l.label_id} ?selected=${l.label_id === d.parked_label}>${l.name} (${l.label_id})</option>`,
            )}
            ${d.parked_label && !(this.labels ?? []).some((l) => l.label_id === d.parked_label)
              ? html`<option value=${d.parked_label} selected>${d.parked_label} (no such label yet)</option>`
              : nothing}
          </select></label
        >
        ${LISTS.map(
          ([key, label, hint]) =>
            html`<label class="field"
              ><span>${label}</span>
              <input
                type="text"
                .value=${(d[key] ?? []).join(", ")}
                placeholder=${hint}
                @change=${(e) => this.set(key, split(e.target.value))}
            /></label>`,
        )}
        <label class="field"
          ><span>Dashboard paths left out of the checks (one per line, e.g. views.9.sections.9.cards.5)</span>
          <textarea
            rows="3"
            .value=${(d.exclude_paths ?? []).join("\n")}
            @change=${(e) => this.set("exclude_paths", split(e.target.value))}
          ></textarea>
        </label>
        <div class="two">
          <label class="field"
            ><span>A template is slow from (ms)</span>
            <input
              type="number"
              min="5"
              max="10000"
              .value=${String(d.slow_template_ms)}
              @change=${(e) => this.set("slow_template_ms", Number(e.target.value))}
          /></label>
          <label class="field"
            ><span>Backups kept per dashboard</span>
            <input
              type="number"
              min="1"
              max="500"
              .value=${String(d.backup_keep)}
              @change=${(e) => this.set("backup_keep", Number(e.target.value))}
          /></label>
        </div>
        <label class="check"
          ><input type="checkbox" .checked=${d.auto_scan} @change=${(e) => this.set("auto_scan", e.target.checked)} /> Scan automatically
          (registry changes, dashboard saves, every 15 minutes). Off: only when asked.</label
        >
      </section>
      <section class="surface section form">
        <h2>Colours (ISA-101)</h2>
        <div class="muted small">Grey is normal; colour only for the abnormal. Empty follows the theme.</div>
        <div class="colors">
          ${LEVELS.map(
            (level) =>
              html`<label class="field"
                ><span>${level}</span>
                <div class="row">
                  <input
                    type="color"
                    .value=${d.colors?.[level] || DEFAULT_COLORS[level]}
                    @input=${(e) => this.set("colors", { ...d.colors, [level]: e.target.value })}
                  />
                  <span class="mono small">${d.colors?.[level] || "theme"}</span>
                  ${d.colors?.[level]
                    ? html`<button class="btn small" @click=${() => this.set("colors", { ...d.colors, [level]: "" })}>Theme</button>`
                    : nothing}
                </div></label
              >`,
          )}
        </div>
      </section>
    </div>`;
  }

  static styles = [
    CrPage.styles,
    css`
      .form {
        display: grid;
        gap: 12px;
      }
      .two {
        display: grid;
        gap: 12px;
        grid-template-columns: 1fr 1fr;
      }
      :host([narrow]) .two {
        grid-template-columns: 1fr;
      }
      .colors {
        display: grid;
        gap: 12px;
        grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
      }
      .check {
        display: flex;
        gap: 8px;
        align-items: center;
      }
      input[type="color"] {
        width: 44px;
        height: 32px;
        padding: 0;
        border: none;
        background: none;
      }
    `,
  ];
}

if (!customElements.get(tag)) customElements.define(tag, SettingsPage);
