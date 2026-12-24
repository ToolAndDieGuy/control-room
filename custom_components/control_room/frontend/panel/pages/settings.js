// Settings: which dashboard Control Room looks after, what it should stay quiet about, and how it looks. Saved through
// the integration, which checks everything before keeping any of it.

import { css, html, nothing } from "../../vendor/lit.js";
import { namer, typeName } from "../../core/describe.js";
import { LEVELS } from "../../core/tokens.js";
import { CrPage, action, icon } from "../kit.js";

export const tag = "cr-page-settings";
export const definition = {
  id: "page:settings",
  description: "The Settings page.",
  requires: ["settings.*", "dashboard.list", "ha.callWS", "cards.elements", "nav.go", "notify.*"],
  listens: ["settings.changed"],
};

const DEFAULT_COLORS = { normal: "#9e9e9e", advisory: "#2196f3", warning: "#ffc107", alarm: "#f44336" };
const COLOR_NAMES = { normal: "Normal", advisory: "Running or for your information", warning: "Warning", alarm: "Alarm" };

class SettingsPage extends CrPage {
  static properties = {
    ...CrPage.properties,
    settings: { state: true },
    draft: { state: true },
    dashboards: { state: true },
    labels: { state: true },
    integrations: { state: true },
    elements: { state: true },
  };

  activate() {
    this.listen("settings.changed", (settings) => {
      const dirty = this.dirty;
      this.settings = settings;
      if (!this.draft || !dirty) this.draft = structuredClone(settings);
    });
    this.run("Load", async () => {
      const [settings, dashboards, labels, entries] = await Promise.all([
        this.request("settings.get", { force: true }),
        this.request("dashboard.list"),
        this.request("ha.callWS", { type: "config/label_registry/list" }).catch(() => []),
        this.request("ha.callWS", { type: "config_entries/get" }).catch(() => []),
      ]);
      this.settings = settings;
      if (!this.draft) this.draft = structuredClone(settings);
      this.dashboards = dashboards;
      this.labels = labels;
      this.integrations = [...new Set(entries.map((e) => e.domain))].sort();
      this.elements = await this.request("cards.elements", { names: ["ha-icon-picker"] }, { timeout: 40000 }).catch(() => ({}));
    });
  }

  set(key, value) {
    this.draft = { ...this.draft, [key]: value };
  }

  get dirty() {
    return Boolean(this.draft && this.settings) && JSON.stringify(this.draft) !== JSON.stringify(this.settings);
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

  _integration(domain) {
    const name = this.hass?.localize?.(`component.${domain}.title`);
    return name || typeName(domain);
  }

  /** A list as named chips, with a picker to add one. */
  _list(key, label, options, nameOf) {
    const list = this.draft[key] ?? [];
    const left = options.filter((o) => !list.includes(o));
    return html`<div class="field">
      <span>${label}</span>
      <div class="picked">
        ${list.map(
          (id) =>
            html`<span class="one"
              >${nameOf(id)}<button
                class="icon"
                aria-label="Take out ${nameOf(id)}"
                title="Take out"
                @click=${() =>
                  this.set(
                    key,
                    list.filter((x) => x !== id),
                  )}
              >
                ${icon("mdi:close", 18)}
              </button></span
            >`,
        )}
        <select
          aria-label="Add to: ${label}"
          .value=${""}
          @change=${(e) => (e.target.value && this.set(key, [...list, e.target.value]), (e.target.value = ""))}
        >
          <option value="">Add…</option>
          ${left.map((o) => html`<option value=${o}>${nameOf(o)}</option>`)}
        </select>
      </div>
    </div>`;
  }

  render() {
    const d = this.draft;
    if (!d)
      return html`<div class="page">
        ${this.renderError()}
        <div class="empty">Loading…</div>
      </div>`;
    const states = Object.keys(this.hass?.states ?? {});
    const nameOf = namer(this.hass?.states);
    const domains = [...new Set(states.map((id) => id.split(".")[0]))].sort();
    const labelName = (id) => (this.labels ?? []).find((l) => l.label_id === id)?.name ?? id;
    const silent = d.unavailable_ignore_entities ?? [];
    return html`<div class="page">
        <h1>Settings</h1>
        ${this.renderError()}
        <section class="surface section form">
          <h2>Dashboard</h2>
          <label class="field"
            ><span>The dashboard to look after</span>
            <select @change=${(e) => this.set("dashboard", e.target.value)}>
              ${(this.dashboards ?? []).map((x) => html`<option value=${x.url_path} ?selected=${x.url_path === d.dashboard}>${x.title}</option>`)}
              ${(this.dashboards ?? []).some((x) => x.url_path === d.dashboard) ? nothing : html`<option value=${d.dashboard} selected>${d.dashboard} (not found)</option>`}
            </select></label
          >
          <div class="two">
            <label class="field"
              ><span>Name in the sidebar</span
              ><input type="text" maxlength="40" .value=${d.panel_title} @input=${(e) => this.set("panel_title", e.target.value)}
            /></label>
            ${
              this.elements?.["ha-icon-picker"]
                ? html`<div class="field">
                    <span>Icon in the sidebar</span>
                    <ha-icon-picker
                      .hass=${this.hass}
                      .value=${d.panel_icon}
                      @value-changed=${(e) => (e.stopPropagation(), e.detail.value && this.set("panel_icon", e.detail.value))}
                    ></ha-icon-picker>
                  </div>`
                : html`<label class="field"
                    ><span>Icon in the sidebar</span
                    ><input type="text" .value=${d.panel_icon} @input=${(e) => this.set("panel_icon", e.target.value.trim())}
                  /></label>`
            }
          </div>
        </section>

        <section class="surface section form">
          <h2>New devices</h2>
          ${this._list("ignore_device_integrations", "Never tell me about new devices from", this.integrations ?? [], (x) => this._integration(x))}
        </section>

        <section class="surface section form">
          <h2>Putting things away</h2>
          <label class="field"
            ><span>The label that marks something as put away</span>
            <select @change=${(e) => this.set("parked_label", e.target.value)}>
              <option value="" ?selected=${!d.parked_label}>Don't use this</option>
              ${(this.labels ?? []).map((l) => html`<option value=${l.label_id} ?selected=${l.label_id === d.parked_label}>${l.name}</option>`)}
              ${
                d.parked_label && !(this.labels ?? []).some((l) => l.label_id === d.parked_label)
                  ? html`<option value=${d.parked_label} selected>${typeName(d.parked_label)} (made when first used)</option>`
                  : nothing
              }
            </select></label
          >
        </section>

        <section class="surface section form">
          <h2>Things that are often offline</h2>
          <p class="muted">Entities on the dashboard with no reading are listed under “Worth knowing”, except these.</p>
          ${this._list("unavailable_ignore_integrations", "Everything from", this.integrations ?? [], (x) => this._integration(x))}
          ${this._list("unavailable_ignore_domains", "Every", domains, (x) => typeName(x))}
          ${this._list(
            "unavailable_ignore_labels",
            "Everything labelled",
            (this.labels ?? []).map((l) => l.label_id),
            labelName,
          )}
          ${
            silent.length
              ? html`<div class="field">
                  <span>These entities</span>
                  <div class="picked">
                    ${silent.map(
                      (id) =>
                        html`<span class="one"
                          >${/[*?[]/.test(id) ? id : nameOf(id)}<button
                            class="icon"
                            aria-label="Take out ${id}"
                            title="Take out"
                            @click=${() =>
                              this.set(
                                "unavailable_ignore_entities",
                                silent.filter((x) => x !== id),
                              )}
                          >
                            ${icon("mdi:close", 18)}
                          </button></span
                        >`,
                    )}
                  </div>
                </div>`
              : nothing
          }
        </section>

        <section class="surface section form">
          <h2>Checks and undo</h2>
          <label class="line"
            ><input
              type="checkbox"
              class="toggle"
              role="switch"
              .checked=${d.auto_scan}
              @change=${(e) => this.set("auto_scan", e.target.checked)}
            /><span>Check by itself, whenever something changes</span></label
          >
          <div class="two">
            <label class="field"
              ><span>Changes you can undo (kept per dashboard)</span
              ><input
                type="number"
                id="keep"
                min="1"
                max="500"
                .value=${String(d.backup_keep)}
                @change=${(e) => this.set("backup_keep", Number(e.target.value))}
            /></label>
            <label class="field"
              ><span>A template is slow from (milliseconds)</span
              ><input
                type="number"
                id="slow"
                min="5"
                max="10000"
                .value=${String(d.slow_template_ms)}
                @change=${(e) => this.set("slow_template_ms", Number(e.target.value))}
            /></label>
          </div>
        </section>

        <section class="surface section form">
          <h2>Colours</h2>
          <p class="muted">Grey means normal. Colour only appears when something is happening.</p>
          <div class="colors">
            ${LEVELS.map(
              (level) =>
                html`<div class="line">
                  <input
                    type="color"
                    aria-label="${COLOR_NAMES[level]} colour"
                    .value=${d.colors?.[level] || DEFAULT_COLORS[level]}
                    @input=${(e) => this.set("colors", { ...d.colors, [level]: e.target.value })}
                  />
                  <span>${COLOR_NAMES[level]}</span>
                  ${d.colors?.[level] ? action({ plain: true, label: "Use the theme's", run: () => this.set("colors", { ...d.colors, [level]: "" }) }) : nothing}
                </div>`,
            )}
          </div>
        </section>
        <div>${action({ icon: "mdi:stethoscope", label: "Advanced", run: () => this.request("nav.go", { page: "advanced" }) })}</div>
      </div>
      ${
        this.dirty
          ? html`<div class="savebar">
              <span>You have changes that aren't saved.</span>
              <div class="buttons">
                ${action({ label: "Discard", run: () => (this.draft = structuredClone(this.settings)) })}
                ${action({ primary: true, icon: "mdi:check", label: "Save", disabled: !this.isAdmin || Boolean(this.busy), run: () => this.save() })}
              </div>
            </div>`
          : nothing
      }`;
  }

  static styles = [
    CrPage.styles,
    css`
      .page {
        max-width: 820px;
      }
      .form {
        display: grid;
        gap: 14px;
      }
      p {
        margin: 0;
      }
      .field {
        display: grid;
        gap: 6px;
        min-width: 0;
      }
      .field > span {
        font-size: 0.875rem;
        color: var(--secondary-text-color);
      }
      input[type="text"],
      input[type="number"],
      select {
        min-height: 44px;
        width: 100%;
      }
      .two {
        display: grid;
        gap: 14px;
        grid-template-columns: 1fr 1fr;
        align-items: end;
      }
      :host([size="phone"]) .two {
        grid-template-columns: 1fr;
      }
      .picked {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        align-items: center;
      }
      .picked select {
        width: auto;
        border-radius: 22px;
      }
      .one {
        display: inline-flex;
        align-items: center;
        min-height: 44px;
        padding-left: 16px;
        border-radius: 22px;
        background: var(--secondary-background-color);
        overflow-wrap: anywhere;
      }
      .line {
        display: flex;
        align-items: center;
        gap: 12px;
        min-height: 44px;
      }
      input[type="color"] {
        width: 52px;
        height: 44px;
        padding: 0;
        border: none;
        background: none;
      }
      .savebar {
        position: sticky;
        bottom: 0;
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: center;
        gap: 10px 20px;
        padding: 12px 16px;
        background: var(--ha-card-background, var(--card-background-color));
        border-top: 1px solid var(--divider-color);
      }
    `,
  ];
}

if (!customElements.get(tag)) customElements.define(tag, SettingsPage);
