// Diagnostics: the coordinator from the inside. Every module, its contract and state, the architecture's health
// (requires nothing provides, listeners nothing emits) and a live trace of the traffic through the coordinator.

import { css, html, nothing } from "../../vendor/lit.js";
import { CrPage, chip, plural } from "../kit.js";

export const tag = "cr-page-diagnostics";
export const definition = {
  id: "page:diagnostics",
  description: "The Center's Diagnostics page.",
  requires: ["system.*", "ha.callWS", "notify.toast"],
};

const time = (ms) => new Date(ms).toLocaleTimeString([], { hour12: false });

class DiagnosticsPage extends CrPage {
  static properties = {
    ...CrPage.properties,
    inspect: { state: true },
    health: { state: true },
    trace: { state: true },
    info: { state: true },
    open: { state: true },
    live: { state: true },
  };

  constructor() {
    super();
    this.trace = [];
    this.open = new Set();
    this.live = true;
    this._timer = null;
  }

  activate() {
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
        .filter((row) => row.from !== "page:diagnostics")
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

  render() {
    const h = this.health;
    const modules = this.inspect?.modules ?? [];
    return html`<div class="page">
      <div class="row">
        <h1>Diagnostics</h1>
        <span class="spacer"></span>
        <button class="btn" @click=${() => this.refresh()}>Refresh</button>
        <button class="btn" @click=${() => this.copy()}>Copy as JSON</button>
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
        ${h?.problems?.length
          ? html`<table>
              <tbody>
                ${h.problems.map(
                  (p) =>
                    html`<tr>
                      <td class="mono">${p.module}</td>
                      <td>${p.message}</td>
                    </tr>`,
                )}
              </tbody>
            </table>`
          : nothing}
        ${h?.notes?.length
          ? html`<details>
              <summary>Notes <span class="chip">${h.notes.length}</span></summary>
              <div class="body">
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
                <div class="muted small">Unused actions are normal: pages that use them load when opened.</div>
              </div>
            </details>`
          : nothing}
      </section>
      <section class="surface section">
        <h2>Modules</h2>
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
                      <span class="mono">${m.id}</span>${m.capabilities?.length
                        ? html` ${chip(m.capabilities.join(", "), "advisory", "Granted Home Assistant's connection")}`
                        : nothing}
                      <div class="muted small">${m.description}</div>
                    </td>
                    <td>${m.kind}</td>
                    <td>
                      ${chip(m.state, m.state === "failed" ? "warning" : "normal")}${m.error
                        ? html`<div class="small">${m.error.message}</div>`
                        : nothing}
                    </td>
                    <td class="num">${m.provides.length}</td>
                    <td class="num">${m.stats.served}</td>
                    <td class="num">${m.stats.requests}</td>
                    <td class="num">${m.stats.errors}</td>
                  </tr>
                  ${this.open.has(m.id)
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
                                  <b>${k}</b> ${list.length
                                    ? list.map((x) => html`<span class="chip mono">${x}</span> `)
                                    : html`<span class="muted">—</span>`}
                                </div>`,
                            )}
                          </div>
                        </td>
                      </tr>`
                    : nothing}`,
            )}
          </tbody>
        </table>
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
                    ${row.ok === false
                      ? `${row.code ?? "error"}: ${row.message ?? ""}`
                      : row.kind === "event"
                        ? `${row.delivered ?? 0} listener(s)${row.sticky ? ", sticky" : ""}`
                        : "ok"}
                  </td>
                </tr>`,
            )}
          </tbody>
        </table>
      </section>
    </div>`;
  }

  static styles = [
    CrPage.styles,
    css`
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

if (!customElements.get(tag)) customElements.define(tag, DiagnosticsPage);
