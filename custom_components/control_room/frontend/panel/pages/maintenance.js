// Maintenance: the built-in "Update Control Room" procedure. The integration's engine keeps the report current
// (registry changes, dashboard saves, every 15 minutes); this page shows it and applies the fixes:
// renames (automatic), parked tiles (sync), new devices (mark known), the baseline (accept / import legacy),
// template checks (errors, slow, scans of all states) and the dashboard backups (restore, download, delete).

import { css, html, nothing } from "../../vendor/lit.js";
import { CrPage, chip, formatAge, formatBytes, levelFor, plural } from "../kit.js";

export const tag = "cr-page-maintenance";
export const definition = {
  id: "page:maintenance",
  description: "The Center's Maintenance page.",
  requires: ["maintenance.*", "backups.*", "nav.*", "notify.*"],
  listens: ["maintenance.report", "backups.changed"],
};

const paths = (item, go) =>
  html`${(item.paths ?? [])
    .slice(0, 3)
    .map((p) => html`<div><button class="link-btn mono small" @click=${() => go(p)}>${p}</button></div>`)}
  ${(item.uses ?? 0) > 3 ? html`<div class="muted small">… ${item.uses - 3} more</div>` : nothing}`;

class MaintenancePage extends CrPage {
  static properties = { ...CrPage.properties, report: { state: true }, backups: { state: true } };

  activate() {
    this.listen("maintenance.report", (report) => (this.report = report));
    this.listen("backups.changed", () => this.loadBackups());
    this.run(
      "Load",
      async () => {
        this.report = await this.request("maintenance.report");
      },
      { quiet: true },
    );
    this.loadBackups();
    if (this.params?.section) {
      this.updateComplete.then(() =>
        this.renderRoot.querySelector(`#${CSS.escape(this.params.section)}`)?.scrollIntoView({ block: "start" }),
      );
    }
  }

  loadBackups() {
    return this.request("backups.list", {})
      .then((list) => (this.backups = list))
      .catch(() => (this.backups = []));
  }

  openPath(path) {
    this.request("nav.go", { page: "organizer", params: { path } });
  }

  async applyRenames() {
    const plan = await this.request("maintenance.plan", { kind: "renames" });
    if (!plan.changes) return this.toast("Nothing to rename");
    const ok = await this.confirm({
      title: `Rename ${plural(plan.renames.length, "entity", "entities")} in the dashboard?`,
      text: `${plural(plan.changes, "place")} will be rewritten, templates included. The dashboard is backed up first.`,
      details: plan.renames.map((r) => `${r.from}  →  ${r.to}   (${plural(r.uses, "use")})`),
      confirm: "Rename",
    });
    if (!ok) return undefined;
    return this.run("Rename", async () => {
      const result = await this.request("maintenance.applyRenames", { renames: plan.renames.map(({ from, to }) => ({ from, to })) });
      this.toast(`Renamed: ${plural(result.changed, "place")} rewritten`);
    });
  }

  async syncParked() {
    const plan = await this.request("maintenance.plan", { kind: "parked" });
    if (!plan.changes) return this.toast("Parked tiles are already in sync");
    const ok = await this.confirm({
      title: "Sync parked tiles?",
      text: `Hide ${plural(plan.toHide.length, "tile")} of parked entities and show ${plural(plan.toShow.length, "tile")} again. The dashboard is backed up first.`,
      details: [...plan.toHide.map((t) => `hide  ${t.entity}   ${t.path}`), ...plan.toShow.map((t) => `show  ${t.entity}   ${t.path}`)],
      confirm: "Sync",
    });
    if (!ok) return undefined;
    return this.run("Sync", async () => {
      const result = await this.request("maintenance.syncParked");
      this.toast(`Parked tiles synced (${result.changed} changed)`);
    });
  }

  async baseline(action, deviceIds) {
    if (action === "accept" || action === "import_legacy") {
      const ok = await this.confirm({
        title: action === "accept" ? "Accept the current state as the baseline?" : "Import the baseline from the legacy self-check card?",
        text:
          action === "accept"
            ? "Everything the dashboard references now, every device and every parked entity become the baseline. New devices then count from here."
            : "The refs, known and synced lists embedded in your self-check card become Control Room's baseline. The card itself isn't changed.",
        confirm: action === "accept" ? "Accept" : "Import",
      });
      if (!ok) return undefined;
    }
    if (action === "clear") {
      const ok = await this.confirm({
        title: "Clear the baseline?",
        text: "New devices stop being reported until a baseline is accepted again.",
        confirm: "Clear",
        danger: true,
      });
      if (!ok) return undefined;
    }
    return this.run("Baseline", async () => {
      await this.request("maintenance.baseline", { action, deviceIds });
      this.toast(action === "add_devices" ? `Marked ${plural(deviceIds.length, "device")} known` : "Baseline updated");
    });
  }

  async restore(backup) {
    const ok = await this.confirm({
      title: "Restore this backup?",
      text: `The dashboard goes back to how it was ${formatAge(backup.created_at)} (${backup.reason}). What's there now is backed up first, so this can be undone the same way.`,
      confirm: "Restore",
      danger: true,
      hold: true,
    });
    if (!ok) return undefined;
    return this.run("Restore", async () => {
      await this.request("backups.restore", { id: backup.id });
      this.toast("Backup restored");
    });
  }

  async download(backup) {
    await this.run("Download", async () => {
      const full = await this.request("backups.get", { id: backup.id });
      const blob = new Blob([JSON.stringify(full.config, null, 2)], { type: "application/json" });
      const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `${backup.id}.json` });
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    });
  }

  async deleteBackup(backup) {
    const ok = await this.confirm({
      title: "Delete this backup?",
      text: `${backup.reason}, ${formatAge(backup.created_at)}`,
      confirm: "Delete",
      danger: true,
      hold: true,
    });
    if (ok) await this.run("Delete", () => this.request("backups.delete", { id: backup.id }));
  }

  section(id, title, count, level, body, { open = false, tools = nothing } = {}) {
    return html`<details id=${id} ?open=${open || count > 0}>
      <summary>${title} ${chip(String(count), count > 0 ? level : "normal")}<span class="spacer"></span>${tools}</summary>
      <div class="body">${body}</div>
    </details>`;
  }

  render() {
    const r = this.report;
    if (!r)
      return html`<div class="page">
        ${this.renderError()}
        <div class="empty">Loading the maintenance report…</div>
      </div>`;
    if (!r.counts) {
      return html`<div class="page">
        <h1>Maintenance</h1>
        <div class="surface section">
          <div class="error-box">
            ${r.status === "no_dashboard"
              ? html`There's no dashboard <b>/${r.dashboard?.url_path}</b>. Choose the dashboard on the Settings page.`
              : html`<b>/${r.dashboard?.url_path}</b> has never been saved, so there's nothing to check yet.`}
          </div>
        </div>
      </div>`;
    }
    const c = r.counts;
    const t = r.templates ?? {};
    const admin = this.isAdmin;
    const busy = Boolean(this.busy);
    const parked = r.parked ?? { members: [], to_hide: [], to_show: [] };
    return html`<div class="page">
      <div class="row">
        <div>
          <h1>Maintenance</h1>
          <div class="muted small">
            /${r.dashboard?.url_path} · checked ${formatAge(r.generated_at)} · ${plural(c.refs, "entity", "entities")} referenced ·
            ${r.structure ? `${r.structure.views} views, ${r.structure.cards} cards, ${r.structure.templates} templates` : ""}
          </div>
        </div>
        <span class="spacer"></span>
        <button class="btn" ?disabled=${busy} @click=${() => this.run("Template check", () => this.request("maintenance.checkTemplates"))}>
          ${this.busy === "Template check" ? "Rendering…" : "Check templates"}
        </button>
        <button class="btn primary" ?disabled=${busy} @click=${() => this.run("Scan", () => this.request("maintenance.scan"))}>
          ${this.busy === "Scan" ? "Scanning…" : "Scan now"}
        </button>
      </div>
      ${this.renderError()}
      <div class="row">
        ${chip(`drift ${c.drift}`, c.missing || c.renamed ? "warning" : levelFor(c.drift))}
        ${chip(`missing ${c.missing}`, levelFor(c.missing, "warning"))} ${chip(`renamed ${c.renamed}`, levelFor(c.renamed, "warning"))}
        ${chip(`new devices ${c.new_devices}`, levelFor(c.new_devices))}
        ${chip(`parked to sync ${c.parked_to_hide + c.parked_to_show}`, levelFor(c.parked_to_hide + c.parked_to_show))}
        ${chip(`template errors ${c.template_errors}`, levelFor(c.template_errors, "warning"))} ${chip(`unavailable ${c.unavailable}`)}
      </div>

      <section class="surface section">
        <header>
          <h2>Baseline</h2>
          <div class="tools">
            ${admin
              ? html`${r.legacy?.can_import && !r.baseline
                    ? html`<button class="btn small" ?disabled=${busy} @click=${() => this.baseline("import_legacy")}>
                        Import from legacy card
                      </button>`
                    : nothing}
                  <button class="btn small" ?disabled=${busy} @click=${() => this.baseline("accept")}>Accept current state</button>
                  ${r.baseline
                    ? html`<button class="btn small danger" ?disabled=${busy} @click=${() => this.baseline("clear")}>Clear</button>`
                    : nothing}`
              : nothing}
          </div>
        </header>
        ${r.baseline
          ? html`<div class="small">
              Set ${formatAge(r.baseline.created_at)} (${r.baseline.source}): ${plural(r.baseline.refs, "reference")},
              ${plural(r.baseline.devices, "known device")}, ${plural(r.baseline.parked, "parked entity", "parked entities")}.
            </div>`
          : html`<div class="small muted">
              No baseline yet, so new devices aren't reported.
              ${r.legacy?.can_import
                ? "Your legacy self-check card holds one: import it to carry on exactly where the hand-run procedure left off."
                : "Accept the current state once the dashboard looks right."}
            </div>`}
        ${r.legacy?.drift_helper || r.legacy?.self_check_cards?.length
          ? html`<div class="small muted" style="margin-top:6px">
              Running alongside the legacy check:
              ${r.legacy.drift_helper ? html`<span class="mono">sensor.control_room_drift</span> (template helper)` : nothing}
              ${r.legacy.self_check_cards?.length
                ? html` and the self-check card at
                  ${r.legacy.self_check_cards.map(
                    (p) => html`<button class="link-btn mono" @click=${() => this.openPath(p)}>${p}</button> `,
                  )}`
                : nothing}.
              Both are left untouched; <span class="mono">sensor.control_room_maintenance</span> is the new count.
            </div>`
          : nothing}
      </section>

      <section class="surface section">
        ${this.section(
          "renamed",
          "Renamed entities",
          c.renamed,
          "warning",
          r.renamed.length
            ? html`<table>
                <thead>
                  <tr>
                    <th>Was</th>
                    <th>Now</th>
                    <th>Used at</th>
                  </tr>
                </thead>
                <tbody>
                  ${r.renamed.map(
                    (x) =>
                      html`<tr>
                        <td class="mono">${x.from}</td>
                        <td class="mono">${x.to}</td>
                        <td>${paths(x, (p) => this.openPath(p))}</td>
                      </tr>`,
                  )}
                </tbody>
              </table>`
            : html`<div class="muted small">
                None. Home Assistant reports every rename; Control Room also remembers each referenced entity's registry id, so renames made
                while it wasn't running are caught too.
              </div>`,
          {
            tools:
              admin && r.renamed.length
                ? html`<button class="btn small primary" ?disabled=${busy} @click=${(e) => (e.preventDefault(), this.applyRenames())}>
                    Apply all
                  </button>`
                : nothing,
          },
        )}
        ${this.section(
          "missing",
          "Missing entities",
          c.missing,
          "warning",
          r.missing.length
            ? html`<table>
                <thead>
                  <tr>
                    <th>Entity</th>
                    <th>Used at</th>
                  </tr>
                </thead>
                <tbody>
                  ${r.missing.map(
                    (x) =>
                      html`<tr>
                        <td class="mono">${x.entity_id}</td>
                        <td>${paths(x, (p) => this.openPath(p))}</td>
                      </tr>`,
                  )}
                </tbody>
              </table>`
            : html`<div class="muted small">Every entity the dashboard uses exists.</div>`,
        )}
        ${this.section(
          "parked",
          "Parked tiles",
          c.parked_to_hide + c.parked_to_show,
          "advisory",
          html`${parked.members.length
            ? html`<table>
                <thead>
                  <tr>
                    <th>Parked entity</th>
                    <th>State</th>
                    <th class="num">Tiles</th>
                    <th class="num">Hidden</th>
                  </tr>
                </thead>
                <tbody>
                  ${parked.members.map(
                    (m) =>
                      html`<tr>
                        <td class="mono">${m.entity_id}</td>
                        <td>${m.state ?? "—"}</td>
                        <td class="num">${m.tiles}</td>
                        <td class="num">${m.hidden}</td>
                      </tr>`,
                  )}
                </tbody>
              </table>`
            : html`<div class="muted small">No entity carries the parked label.</div>`}
          ${parked.to_hide.length || parked.to_show.length
            ? html`<div class="small" style="margin-top:8px">
                ${parked.to_hide.map(
                  (x) =>
                    html`<div>
                      hide <span class="mono">${x.entity}</span> at
                      <button class="link-btn mono" @click=${() => this.openPath(x.path)}>${x.path}</button>
                    </div>`,
                )}
                ${parked.to_show.map(
                  (x) =>
                    html`<div>
                      show <span class="mono">${x.entity}</span> at
                      <button class="link-btn mono" @click=${() => this.openPath(x.path)}>${x.path}</button>
                    </div>`,
                )}
              </div>`
            : nothing}`,
          {
            open: parked.members.length > 0,
            tools:
              admin && (parked.to_hide.length || parked.to_show.length)
                ? html`<button class="btn small primary" ?disabled=${busy} @click=${(e) => (e.preventDefault(), this.syncParked())}>
                    Sync
                  </button>`
                : nothing,
          },
        )}
        ${this.section(
          "devices",
          "New devices",
          c.new_devices,
          "advisory",
          r.new_devices.length
            ? html`<table>
                <thead>
                  <tr>
                    <th>Device</th>
                    <th>Area</th>
                    <th>Integration</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  ${r.new_devices.map(
                    (d) =>
                      html`<tr>
                        <td>
                          ${d.name ?? d.id}
                          <div class="muted small">${[d.manufacturer, d.model].filter(Boolean).join(" · ")}</div>
                        </td>
                        <td>${d.area ?? html`<span class="muted">no area</span>`}</td>
                        <td class="small">${(d.integrations ?? []).join(", ")}</td>
                        <td class="num">
                          ${admin
                            ? html`<button class="btn small" ?disabled=${busy} @click=${() => this.baseline("add_devices", [d.id])}>
                                Known
                              </button>`
                            : nothing}
                        </td>
                      </tr>`,
                  )}
                </tbody>
              </table>`
            : html`<div class="muted small">
                ${r.baseline ? "No devices have appeared since the baseline." : "Reported once a baseline is set."}
              </div>`,
          {
            tools:
              admin && r.new_devices.length > 1
                ? html`<button
                    class="btn small"
                    ?disabled=${busy}
                    @click=${(e) => (
                      e.preventDefault(),
                      this.baseline(
                        "add_devices",
                        r.new_devices.map((d) => d.id),
                      )
                    )}
                  >
                    Mark all known
                  </button>`
                : nothing,
          },
        )}
        ${this.section(
          "templates",
          "Templates",
          (t.errors?.length ?? 0) + (t.slow?.length ?? 0),
          t.errors?.length ? "warning" : "advisory",
          t.checked_at
            ? html`<div class="small muted">
                  ${plural(t.rendered, "template")} rendered of ${t.total} in ${t.duration_ms} ms,
                  ${formatAge(t.checked_at)}${t.partial ? " (stopped at the time budget)" : ""} · ${plural(t.warnings ?? 0, "warning")}
                </div>
                ${t.errors?.length
                  ? html`<h3>Errors</h3>
                      <table>
                        <tbody>
                          ${t.errors.map(
                            (e) =>
                              html`<tr>
                                <td style="width:35%">
                                  <button class="link-btn mono small" @click=${() => this.openPath(e.path)}>${e.path}</button>
                                </td>
                                <td class="small">${e.error}</td>
                              </tr>`,
                          )}
                        </tbody>
                      </table>`
                  : nothing}
                ${t.slow?.length
                  ? html`<h3>Slow (over the threshold)</h3>
                      <table>
                        <tbody>
                          ${t.slow.map(
                            (e) =>
                              html`<tr>
                                <td><button class="link-btn mono small" @click=${() => this.openPath(e.path)}>${e.path}</button></td>
                                <td class="num">${e.ms} ms</td>
                              </tr>`,
                          )}
                        </tbody>
                      </table>`
                  : nothing}
                ${t.broad?.length
                  ? html`<h3>Scan every state or a whole domain</h3>
                      <div class="muted small">Fine when bounded; these re-render on every change in what they scan.</div>
                      <table>
                        <tbody>
                          ${t.broad.map(
                            (e) =>
                              html`<tr>
                                <td><button class="link-btn mono small" @click=${() => this.openPath(e.path)}>${e.path}</button></td>
                                <td class="small">${e.all_states ? "all states" : (e.domains ?? []).join(", ")}</td>
                              </tr>`,
                          )}
                        </tbody>
                      </table>`
                  : nothing}`
            : html`<div class="muted small">Not checked yet.</div>`,
        )}
        ${this.section(
          "unavailable",
          "Unavailable entities (information)",
          c.unavailable,
          "normal",
          r.unavailable.length
            ? html`<table>
                <tbody>
                  ${r.unavailable.map(
                    (x) =>
                      html`<tr>
                        <td class="mono">${x.entity_id}</td>
                        <td>${x.state}</td>
                        <td class="num small">${plural(x.uses, "use")}</td>
                      </tr>`,
                  )}
                </tbody>
              </table>`
            : html`<div class="muted small">
                Nothing referenced is unavailable (parked entities and the ignore lists from Settings are left out).
              </div>`,
        )}
        ${r.disabled?.length
          ? this.section(
              "disabled",
              "Disabled entities still referenced",
              r.disabled.length,
              "advisory",
              html`<table>
                <tbody>
                  ${r.disabled.map(
                    (x) =>
                      html`<tr>
                        <td class="mono">${x.entity_id}</td>
                        <td>${paths(x, (p) => this.openPath(p))}</td>
                      </tr>`,
                  )}
                </tbody>
              </table>`,
            )
          : nothing}
      </section>

      <section class="surface section" id="backups">
        <header>
          <h2>Dashboard backups</h2>
          <div class="tools">
            ${admin
              ? html`<button
                  class="btn small"
                  ?disabled=${busy}
                  @click=${() => this.run("Backup", () => this.request("backups.create", { reason: "manual" }))}
                >
                  Back up now
                </button>`
              : nothing}
          </div>
        </header>
        <div class="muted small">
          Taken before every change the Center makes; kept in /config/control_room/backups/ (inside Home Assistant's own backups).
        </div>
        ${this.backups?.length
          ? html`<table>
              <thead>
                <tr>
                  <th>When</th>
                  <th>Why</th>
                  <th class="num">Size</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                ${this.backups.slice(0, 30).map(
                  (b) =>
                    html`<tr>
                      <td title=${b.created_at}>${formatAge(b.created_at)}</td>
                      <td>${b.reason}</td>
                      <td class="num">${formatBytes(b.size)}</td>
                      <td class="num nowrap">
                        <button class="icon" title="Download" @click=${() => this.download(b)}>
                          <ha-icon icon="mdi:download"></ha-icon>
                        </button>
                        ${admin
                          ? html`<button class="icon" title="Restore" ?disabled=${busy} @click=${() => this.restore(b)}>
                                <ha-icon icon="mdi:backup-restore"></ha-icon>
                              </button>
                              <button class="icon" title="Delete" ?disabled=${busy} @click=${() => this.deleteBackup(b)}>
                                <ha-icon icon="mdi:delete-outline"></ha-icon>
                              </button>`
                          : nothing}
                      </td>
                    </tr>`,
                )}
              </tbody>
            </table>`
          : html`<div class="empty small">No backups yet.</div>`}
      </section>

      ${r.history?.length
        ? html`<section class="surface section">
            <header><h2>History</h2></header>
            <table>
              <thead>
                <tr>
                  <th>Since</th>
                  <th class="num">Drift</th>
                  <th class="num">Missing</th>
                  <th class="num">Renamed</th>
                  <th class="num">New devices</th>
                  <th class="num">Parked</th>
                  <th class="num">Template errors</th>
                </tr>
              </thead>
              <tbody>
                ${[...r.history]
                  .reverse()
                  .slice(0, 15)
                  .map(
                    (h) =>
                      html`<tr>
                        <td title=${h.at}>${formatAge(h.at)}</td>
                        <td class="num">${h.drift}</td>
                        <td class="num">${h.missing}</td>
                        <td class="num">${h.renamed}</td>
                        <td class="num">${h.new_devices}</td>
                        <td class="num">${h.parked}</td>
                        <td class="num">${h.template_errors}</td>
                      </tr>`,
                  )}
              </tbody>
            </table>
          </section>`
        : nothing}
    </div>`;
  }

  static styles = [
    CrPage.styles,
    css`
      h3 {
        font-size: 0.9rem;
        font-weight: 500;
        margin: 12px 0 4px;
      }
      .nowrap {
        white-space: nowrap;
      }
      summary .spacer {
        flex: 1;
      }
    `,
  ];
}

if (!customElements.get(tag)) customElements.define(tag, MaintenancePage);
