// Overview: the state of the managed dashboard at a glance, what needs attention, and the quick actions.

import { html, nothing } from "../../vendor/lit.js";
import { CrPage, chip, formatAge, formatBytes, levelFor, plural, stat } from "../kit.js";

export const tag = "cr-page-overview";
export const definition = {
  id: "page:overview",
  description: "The Center's Overview page.",
  requires: [
    "dashboard.tree",
    "maintenance.report",
    "maintenance.scan",
    "maintenance.checkTemplates",
    "libraries.list",
    "packs.list",
    "backups.create",
    "system.health",
    "nav.*",
    "notify.toast",
  ],
  listens: ["maintenance.report", "dashboard.saved"],
};

class OverviewPage extends CrPage {
  static properties = {
    ...CrPage.properties,
    tree: { state: true },
    report: { state: true },
    libs: { state: true },
    packs: { state: true },
    health: { state: true },
  };

  activate() {
    this.listen("maintenance.report", (report) => (this.report = report));
    this.listen("dashboard.saved", () => this.loadTree());
    this.load();
  }

  loadTree() {
    return this.request("dashboard.tree")
      .then((tree) => (this.tree = tree))
      .catch((err) => (this.tree = { error: err.message }));
  }

  async load() {
    await Promise.all([
      this.loadTree(),
      this.request("maintenance.report")
        .then((r) => (this.report = r))
        .catch((err) => (this.report = { error: err.message })),
      this.request("libraries.list")
        .then((l) => (this.libs = l))
        .catch(() => (this.libs = [])),
      this.request("packs.list")
        .then((p) => (this.packs = p))
        .catch(() => (this.packs = { packs: [] })),
      this.request("system.health")
        .then((h) => (this.health = h))
        .catch(() => {}),
    ]);
  }

  go(page, params) {
    this.request("nav.go", { page, params });
  }

  attention() {
    const r = this.report;
    const c = r?.counts;
    const items = [];
    if (!r) return items;
    if (r.error) return [{ level: "warning", text: `The maintenance report couldn't be read: ${r.error}`, page: "maintenance" }];
    if (r.status === "no_dashboard")
      return [
        { level: "warning", text: `There's no dashboard /${r.dashboard?.url_path}. Choose one on the Settings page.`, page: "settings" },
      ];
    if (r.status === "no_config")
      return [
        { level: "warning", text: `/${r.dashboard?.url_path} has never been saved, so there's nothing to check yet.`, page: "settings" },
      ];
    if (!c) return items;
    if (c.renamed)
      items.push({
        level: "warning",
        text: `${plural(c.renamed, "renamed entity", "renamed entities")} can be fixed automatically`,
        page: "maintenance",
        action: "Review",
      });
    if (c.missing)
      items.push({
        level: "warning",
        text: c.missing === 1 ? "1 entity the dashboard uses no longer exists" : `${c.missing} entities the dashboard uses no longer exist`,
        page: "maintenance",
      });
    if (c.template_errors)
      items.push({
        level: "warning",
        text: c.template_errors === 1 ? "1 template fails to render" : `${c.template_errors} templates fail to render`,
        page: "maintenance",
        params: { section: "templates" },
      });
    const parked = c.parked_to_hide + c.parked_to_show;
    if (parked)
      items.push({
        level: "advisory",
        text: `${plural(parked, "parked tile")} ${parked === 1 ? "is" : "are"} out of sync with the label`,
        page: "maintenance",
        action: "Review",
        params: { section: "parked" },
      });
    if (c.new_devices)
      items.push({ level: "advisory", text: `${plural(c.new_devices, "new device")} since the baseline`, page: "maintenance" });
    if (!r.baseline)
      items.push({
        level: "advisory",
        text: r.legacy?.can_import
          ? "No baseline yet: import the one in your legacy self-check card"
          : "No baseline yet: accept the current state",
        page: "maintenance",
      });
    if (c.slow_templates)
      items.push({ level: "advisory", text: `${plural(c.slow_templates, "slow template")} (over the threshold)`, page: "maintenance" });
    if (this.health && !this.health.ok)
      items.push({
        level: "warning",
        text: `The coordinator reports ${plural(this.health.problems.length, "problem")}`,
        page: "diagnostics",
      });
    const updates = (this.packs?.packs ?? []).filter((p) => p.update).length;
    if (updates)
      items.push({ level: "advisory", text: `${plural(updates, "card pack")} with an update in the Marketplace`, page: "libraries" });
    return items;
  }

  render() {
    const r = this.report;
    const c = r?.counts;
    const t = this.tree;
    const templates = r?.templates ?? {};
    const libs = this.libs ?? [];
    const packs = this.packs?.packs ?? [];
    const items = this.attention();
    const driftLevel = c ? (c.missing || c.renamed || c.template_errors ? "warning" : levelFor(c.drift)) : "normal";
    return html`<div class="page">
      <div class="row">
        <div>
          <h1>${t?.title ?? r?.dashboard?.info?.title ?? "Dashboard"}</h1>
          <div class="muted small">
            Managing /${t?.urlPath ?? r?.dashboard?.url_path ?? "…"} ${t?.size ? html`· ${formatBytes(t.size)}` : nothing}
            ${r?.generated_at ? html`· checked ${formatAge(r.generated_at)}` : nothing}
          </div>
        </div>
        <span class="spacer"></span>
        <button class="btn" @click=${() => this.request("nav.openDashboard", {})}>Open dashboard</button>
        <button
          class="btn"
          ?disabled=${Boolean(this.busy)}
          @click=${() =>
            this.run("Backup", async () => {
              const meta = await this.request("backups.create", { reason: "manual from overview" });
              this.toast(`Backed up (${formatBytes(meta.size)})`);
            })}
        >
          Back up now
        </button>
        <button
          class="btn primary"
          ?disabled=${Boolean(this.busy)}
          @click=${() => this.run("Scan", () => this.request("maintenance.scan"))}
        >
          ${this.busy === "Scan" ? "Scanning…" : "Scan now"}
        </button>
      </div>
      ${this.renderError()}
      <div class="grid">
        ${stat({
          label: "Maintenance",
          value: c ? (c.drift + c.template_errors === 0 ? "All clear" : `${c.drift + c.template_errors} to do`) : (r?.status ?? "…"),
          sub: c ? `drift ${c.drift} · template errors ${c.template_errors} · ${c.refs} entities referenced` : "",
          level: driftLevel,
          onClick: () => this.go("maintenance"),
        })}
        ${stat({
          label: "Dashboard",
          value: t?.counts ? `${t.counts.views} views` : t?.error ? "error" : "…",
          sub: t?.counts ? `${t.counts.subviews} subviews · ${t.counts.sections} sections · ${t.counts.cards} cards` : (t?.error ?? ""),
          onClick: () => this.go("organizer"),
        })}
        ${stat({
          label: "Templates",
          value: templates.total ?? "…",
          sub: templates.checked_at
            ? `${templates.errors?.length ?? 0} errors · ${templates.slow?.length ?? 0} slow · ${templates.broad?.length ?? 0} scan all states`
            : "not checked yet",
          level: templates.errors?.length ? "warning" : levelFor(templates.slow?.length),
          onClick: () => this.go("maintenance", { section: "templates" }),
        })}
        ${stat({
          label: "Card libraries",
          value: `${libs.filter((l) => l.enabled).length} of ${libs.length}`,
          sub: `${libs.reduce((n, l) => n + (l.enabled ? (l.cards?.length ?? 0) : 0), 0)} cards ready · ${libs.filter((l) => l.error).length} with errors`,
          level: levelFor(libs.filter((l) => l.error || l.status === "failed").length, "warning"),
          onClick: () => this.go("libraries"),
        })}
        ${stat({
          label: "Card packs",
          value: packs.length,
          sub: `${packs.filter((p) => p.update).length} updates · ${this.packs?.marketplace ? "Marketplace linked" : "from resources"}`,
          level: levelFor(packs.filter((p) => p.update).length),
          onClick: () => this.go("libraries"),
        })}
        ${stat({
          label: "Coordinator",
          value: this.health ? `${this.health.running}/${this.health.modules}` : "…",
          sub: this.health ? (this.health.ok ? "modules running, contracts met" : `${this.health.problems.length} problems`) : "",
          level: this.health && !this.health.ok ? "warning" : "normal",
          onClick: () => this.go("diagnostics"),
        })}
      </div>
      <section class="surface section">
        <header>
          <h2>Needs attention</h2>
          <div class="tools">
            <button
              class="btn small"
              ?disabled=${Boolean(this.busy)}
              @click=${() => this.run("Template check", () => this.request("maintenance.checkTemplates"))}
            >
              ${this.busy === "Template check" ? "Rendering…" : "Check templates"}
            </button>
          </div>
        </header>
        ${items.length
          ? html`<table>
              <tbody>
                ${items.map(
                  (item) =>
                    html`<tr>
                      <td style="width:1%">${chip(item.level === "warning" ? "warning" : "advisory", item.level)}</td>
                      <td>${item.text}</td>
                      <td class="num">
                        <button class="btn small" @click=${() => this.go(item.page, item.params)}>${item.action ?? "Open"}</button>
                      </td>
                    </tr>`,
                )}
              </tbody>
            </table>`
          : html`<div class="empty">${r ? "Nothing needs attention. The dashboard matches its baseline." : "Loading…"}</div>`}
      </section>
      ${t?.views?.length
        ? html`<section class="surface section">
            <header><h2>Views</h2></header>
            <table>
              <thead>
                <tr>
                  <th>View</th>
                  <th>Path</th>
                  <th class="num">Sections</th>
                  <th class="num">Cards</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                ${t.views.map(
                  (v) =>
                    html`<tr>
                      <td>
                        ${v.icon
                          ? html`<ha-icon icon=${v.icon} style="--mdc-icon-size:18px;margin-right:6px"></ha-icon>`
                          : nothing}${v.title}
                        ${v.subview ? chip("subview") : nothing}
                      </td>
                      <td class="mono">${v.urlPath}</td>
                      <td class="num">${v.counts.sections}</td>
                      <td class="num">${v.counts.cards}</td>
                      <td class="num">
                        <button class="btn small" @click=${() => this.go("organizer", { view: v.index })}>Organize</button>
                        <button class="btn small" @click=${() => this.request("nav.openDashboard", { view: v.urlPath })}>Open</button>
                      </td>
                    </tr>`,
                )}
              </tbody>
            </table>
          </section>`
        : nothing}
    </div>`;
  }
}

if (!customElements.get(tag)) customElements.define(tag, OverviewPage);
