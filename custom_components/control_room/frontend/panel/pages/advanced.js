// Advanced: what's rarely needed. Which devices count as reviewed, the old self-check it runs beside, the card
// libraries and packs, cards that watch a lot, and the inside of Control Room itself (every module, its contract and
// state, the architecture's health, and a live trace of the traffic through the coordinator).

import { css, html, nothing } from "../../vendor/lit.js";
import { describePath } from "../../core/describe.js";
import { CrPage, action, chip, formatAge, icon, plural } from "../kit.js";

export const tag = "cr-page-advanced";
export const definition = {
  id: "page:advanced",
  description: "The Advanced page: reviewed devices, libraries and packs, and diagnostics.",
  requires: ["system.*", "ha.callWS", "notify.*", "nav.go", "maintenance.*", "dashboard.load", "libraries.*", "packs.*", "settings.*"],
  listens: ["maintenance.report"],
};

const time = (ms) => new Date(ms).toLocaleTimeString([], { hour12: false });

class AdvancedPage extends CrPage {
  static properties = {
    ...CrPage.properties,
    inspect: { state: true },
    health: { state: true },
    trace: { state: true },
    info: { state: true },
    open: { state: true },
    live: { state: true },
    report: { state: true },
    config: { state: true },
    libs: { state: true },
    packs: { state: true },
    settings: { state: true },
  };

  constructor() {
    super();
    this.trace = [];
    this.open = new Set();
    this.live = true;
    this._timer = null;
  }

  activate() {
    this.listen("maintenance.report", (report) => (this.report = report));
    const get = (name, key, pick = (x) => x) =>
      this.request(name, {}, { timeout: 60000 }).then(
        (x) => (this[key] = pick(x)),
        () => {},
      );
    get("maintenance.report", "report");
    get("dashboard.load", "config", (x) => x.config);
    get("libraries.list", "libs");
    get("packs.list", "packs", (x) => x.packs);
    get("settings.get", "settings");
    this.refresh();
    this.request("ha.callWS", { type: "control_room/info" })
      .then((info) => (this.info = info))
      .catch(() => {});
    clearInterval(this._timer);
    this._timer = setInterval(() => this.live && this.isConnected && this.refreshTrace(), 1500);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    clearInterval(this._timer);
  }

  async refresh() {
    const [inspect, health] = await Promise.all([this.request("system.inspect"), this.request("system.health")]);
    this.inspect = inspect;
    this.health = health;
    await this.refreshTrace();
  }

  async refreshTrace() {
    const rows = await this.request("system.trace", { limit: 300 }).catch(() => null);
    // this page's own polling is left out, so the trace shows everyone else
    if (rows)
      this.trace = rows
        .filter((row) => row.from !== "page:advanced")
        .slice(-150)
        .reverse();
  }

  async copy() {
    const data = { info: this.info, health: this.health, inspect: this.inspect, trace: this.trace.slice(0, 100) };
    await navigator.clipboard?.writeText(JSON.stringify(data, null, 2));
    this.toast("Diagnostics copied (contracts and traffic only, no dashboard content)");
  }

  toggleModule(id) {
    const open = new Set(this.open);
    if (open.has(id)) open.delete(id);
    else open.add(id);
    this.open = open;
  }

  async baseline(what) {
    const ask = {
      accept: [
        "Mark everything as reviewed?",
        "Every device you have now counts as seen; only ones added from now on are suggested.",
        "Mark as reviewed",
        false,
      ],
      import_legacy: [
        "Use the old self-check's list?",
        "The devices your old self-check card knows count as reviewed. The card itself isn't changed.",
        "Use its list",
        false,
      ],
      clear: [
        "Forget which devices are reviewed?",
        "New devices aren't suggested again until you mark everything as reviewed.",
        "Forget",
        true,
      ],
    }[what];
    const ok = await this.confirm({ title: ask[0], text: ask[1], confirm: ask[2], danger: ask[3], hold: ask[3] });
    if (!ok) return;
    await this.run("Reviewed devices", async () => {
      await this.request("maintenance.baseline", { action: what }, { timeout: 60000 });
      this.toast("Done");
    });
  }

  reviewed() {
    const r = this.report;
    const b = r?.baseline;
    const busy = Boolean(this.busy);
    return html`<section class="surface section">
      <h2>Reviewed devices</h2>
      <p class="muted">
        ${b ? `${plural(b.devices, "device")} reviewed (list from ${formatAge(b.created_at)}). Devices added since show up in To do.` : "Nothing is marked as reviewed yet, so new devices aren't suggested."}
      </p>
      <div class="buttons">
        ${action({ icon: "mdi:check-all", label: "Mark everything as reviewed", disabled: busy, run: () => this.baseline("accept") })}
        ${r?.legacy?.can_import && !b ? action({ icon: "mdi:import", label: "Use the old self-check's list", disabled: busy, run: () => this.baseline("import_legacy") }) : nothing}
        ${b ? action({ icon: "mdi:eraser", label: "Forget reviewed devices", danger: true, disabled: busy, run: () => this.baseline("clear") }) : nothing}
      </div>
      ${
        r?.legacy?.drift_helper || r?.legacy?.self_check_cards?.length
          ? html`<p class="muted">
              Your old self-check still runs beside this one and isn't changed:
              ${r.legacy.drift_helper ? html`<span class="mono">sensor.control_room_drift</span>` : nothing}
              ${(r.legacy.self_check_cards ?? []).map(
                (path) =>
                  html`<button class="btn plain" @click=${() => this.request("nav.go", { page: "board", params: { path } })}>
                    ${this.config ? describePath(this.config, path).place : "Its card"}
                  </button>`,
              )}
            </p>`
          : nothing
      }
    </section>`;
  }

  watching() {
    const list = this.report?.templates?.broad ?? [];
    if (!list.length || !this.config) return nothing;
    const byCard = new Map();
    for (const x of list) {
      const at = describePath(this.config, x.path);
      const what = x.all_states ? "everything in Home Assistant" : (x.domains ?? []).map((d) => `every ${d.replace(/_/g, " ")}`).join(", ");
      if (!byCard.has(at.cardPath)) byCard.set(at.cardPath, { at, what: new Set() });
      byCard.get(at.cardPath).what.add(what);
    }
    return html`<section class="surface section">
      <h2>Cards that watch a lot</h2>
      <p class="muted">
        These work themselves out again each time anything they watch changes. Fine while they're quick; if the dashboard feels slow, start
        here.
      </p>
      ${[...byCard].map(
        ([path, x]) =>
          html`<div class="line">
            <button class="btn plain" @click=${() => this.request("nav.go", { page: "board", params: { path } })}>${x.at.text}</button
            ><span class="muted small">watches ${[...x.what].join(", ")}</span>
          </div>`,
      )}
    </section>`;
  }

  libraries() {
    const busy = Boolean(this.busy);
    return html`<section class="surface section">
      <h2>Card libraries and packs</h2>
      ${(this.libs ?? []).map(
        (lib) =>
          html`<label class="line">
            <input
              type="checkbox"
              class="toggle"
              role="switch"
              .checked=${lib.enabled}
              ?disabled=${busy || Boolean(lib.error)}
              @change=${(e) => {
                const enabled = e.target.checked;
                this.run("Library", async () => {
                  this.libs = await this.request("libraries.setEnabled", { id: lib.id, enabled });
                  this.toast("Refresh the browser to apply it");
                });
              }}
            />
            <div>
              <b>${lib.name}</b>
              <span class="muted small"
                >${lib.source === "builtin" ? "comes with Control Room" : `your own, in ${lib.folder}`} ·
                ${plural(lib.cards?.length ?? 0, "card")}</span
              >
              ${lib.error || lib.loadError ? html`<div class="error-box small">${lib.error || lib.loadError}</div>` : nothing}
            </div>
          </label>`,
      )}
      ${(this.packs ?? []).map(
        (p) =>
          html`<div class="line">
            ${icon("mdi:package-variant-closed")}
            <div>
              <b>${p.name}</b>
              <span class="muted small"
                >${[p.version, p.update ? `${p.available} is available in the Marketplace` : ""].filter(Boolean).join(" · ")}</span
              >
              ${p.problems.map((x) => html`<div class="error-box small">${x}</div>`)}
            </div>
          </div>`,
      )}
      <p class="muted small">
        Your own libraries go in <span class="mono">${this.info?.libraries_path ?? "/config/control_room/libraries"}</span>, one folder
        each.
      </p>
      <div class="buttons">
        ${action({
          icon: "mdi:refresh",
          label: "Look for new libraries",
          disabled: busy,
          run: () =>
            this.run("Look", async () => {
              this.libs = await this.request("libraries.rescan");
              this.toast(`Found ${plural(this.libs.length, "library", "libraries")}`);
            }),
        })}
      </div>
    </section>`;
  }

  leftOut() {
    const s = this.settings;
    if (!s?.exclude_paths?.length) return nothing;
    return html`<section class="surface section">
      <h2>Cards left out of the checks</h2>
      ${s.exclude_paths.map(
        (path) =>
          html`<div class="line">
            <div>${this.config ? describePath(this.config, path).text : path}</div>
            ${action({ label: "Check it again", run: () => this.run("Settings", async () => (this.settings = await this.request("settings.update", { changes: { exclude_paths: s.exclude_paths.filter((x) => x !== path) } }))) })}
          </div>`,
      )}
    </section>`;
  }

  render() {
    const h = this.health;
    const modules = this.inspect?.modules ?? [];
    return html`<div class="page">
      <div class="row">
        <button
          class="icon"
          aria-label="Back to Settings"
          title="Back to Settings"
          @click=${() => this.request("nav.go", { page: "settings" })}
        >
          ${icon("mdi:arrow-left", 24)}
        </button>
        <h1>Advanced</h1>
      </div>
      ${this.renderError()} ${this.reviewed()} ${this.watching()} ${this.leftOut()} ${this.libraries()}
      <div class="row">
        <h1>Inside Control Room</h1>
        <span class="spacer"></span>
        ${action({ icon: "mdi:refresh", label: "Refresh", run: () => this.refresh() })}
        ${action({ icon: "mdi:content-copy", label: "Copy for a bug report", run: () => this.copy() })}
      </div>
      <section class="surface section">
        <h2>Versions</h2>
        <div class="small">
          Control Room ${this.info?.version ?? "…"} · build <span class="mono">${this.info?.digest ?? "…"}</span> · Home Assistant
          ${this.info?.ha_version ?? "…"} · ${plural(modules.length, "module")} registered in this tab
        </div>
      </section>
      <section class="surface section">
        <header>
          <h2>
            Architecture health
            ${h ? chip(h.ok ? "contracts met" : plural(h.problems.length, "problem"), h.ok ? "normal" : "warning") : nothing}
          </h2>
        </header>
        ${
          h?.problems?.length
            ? html`<div class="wide">
                <table>
                  <tbody>
                    ${h.problems.map(
                      (p) =>
                        html`<tr>
                          <td class="mono">${p.module}</td>
                          <td>${p.message}</td>
                        </tr>`,
                    )}
                  </tbody>
                </table>
              </div>`
            : nothing
        }
        ${
          h?.notes?.length
            ? html`<details>
                <summary>Notes <span class="chip">${h.notes.length}</span></summary>
                <div class="body">
                  <div class="wide">
                    <table>
                      <tbody>
                        ${h.notes.map(
                          (n) =>
                            html`<tr>
                              <td class="mono">${n.module}</td>
                              <td class="small">${n.message}</td>
                            </tr>`,
                        )}
                      </tbody>
                    </table>
                  </div>
                  <div class="muted small">Unused actions are normal: pages that use them load when opened.</div>
                </div>
              </details>`
            : nothing
        }
      </section>
      <section class="surface section">
        <h2>Modules</h2>
        <div class="wide">
          <table>
            <thead>
              <tr>
                <th>Module</th>
                <th>Kind</th>
                <th>State</th>
                <th class="num">Provides</th>
                <th class="num">Served</th>
                <th class="num">Requested</th>
                <th class="num">Errors</th>
              </tr>
            </thead>
            <tbody>
              ${modules.map(
                (m) =>
                  html`<tr class="clickable" @click=${() => this.toggleModule(m.id)}>
                      <td>
                        <span class="mono">${m.id}</span>${
                          m.capabilities?.length
                            ? html` ${chip(m.capabilities.join(", "), "advisory", "Granted Home Assistant's connection")}`
                            : nothing
                        }
                        <div class="muted small">${m.description}</div>
                      </td>
                      <td>${m.kind}</td>
                      <td>
                        ${chip(m.state, m.state === "failed" ? "warning" : "normal")}${
                          m.error ? html`<div class="small">${m.error.message}</div>` : nothing
                        }
                      </td>
                      <td class="num">${m.provides.length}</td>
                      <td class="num">${m.stats.served}</td>
                      <td class="num">${m.stats.requests}</td>
                      <td class="num">${m.stats.errors}</td>
                    </tr>
                    ${
                      this.open.has(m.id)
                        ? html`<tr>
                            <td colspan="7">
                              <div class="contract">
                                ${[
                                  ["provides", m.provides],
                                  ["requires", m.requires],
                                  ["emits", m.emits],
                                  ["listens", m.listens],
                                ].map(
                                  ([k, list]) =>
                                    html`<div>
                                      <b>${k}</b> ${
                                        list.length
                                          ? list.map((x) => html`<span class="chip mono">${x}</span> `)
                                          : html`<span class="muted">—</span>`
                                      }
                                    </div>`,
                                )}
                              </div>
                            </td>
                          </tr>`
                        : nothing
                    }`,
              )}
            </tbody>
          </table>
        </div>
      </section>
      <section class="surface section">
        <header>
          <h2>Traffic</h2>
          <div class="tools">
            <label class="small"
              ><input type="checkbox" .checked=${this.live} @change=${(e) => (this.live = e.target.checked)} /> live</label
            >
          </div>
        </header>
        <div class="wide">
          <table class="trace">
            <thead>
              <tr>
                <th>Time</th>
                <th>Kind</th>
                <th>From</th>
                <th>To</th>
                <th>Action / event</th>
                <th class="num">ms</th>
                <th>Result</th>
              </tr>
            </thead>
            <tbody>
              ${this.trace.map(
                (row) =>
                  html`<tr class=${row.ok === false ? "bad" : ""}>
                    <td class="mono small">${time(row.at)}</td>
                    <td class="small">${row.kind}</td>
                    <td class="mono small">${row.from ?? row.module ?? ""}</td>
                    <td class="mono small">${row.to ?? ""}</td>
                    <td class="mono small">${row.name}</td>
                    <td class="num small">${row.ms ?? ""}</td>
                    <td class="small">
                      ${
                        row.ok === false
                          ? `${row.code ?? "error"}: ${row.message ?? ""}`
                          : row.kind === "event"
                            ? `${row.delivered ?? 0} listener(s)${row.sticky ? ", sticky" : ""}`
                            : "ok"
                      }
                    </td>
                  </tr>`,
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>`;
  }

  static styles = [
    CrPage.styles,
    css`
      .wide {
        overflow-x: auto;
      }
      .line {
        display: flex;
        align-items: center;
        gap: 12px;
        min-height: 48px;
      }
      .line > div {
        flex: 1;
        min-width: 0;
      }
      p {
        margin: 0 0 10px;
      }
      tr.clickable {
        cursor: pointer;
      }
      tr.clickable:hover td {
        background: var(--secondary-background-color);
      }
      .contract {
        display: grid;
        gap: 6px;
        padding: 4px 0;
      }
      .trace td {
        padding: 3px 8px;
      }
      tr.bad td {
        color: var(--cr-warning);
      }
    `,
  ];
}

if (!customElements.get(tag)) customElements.define(tag, AdvancedPage);
