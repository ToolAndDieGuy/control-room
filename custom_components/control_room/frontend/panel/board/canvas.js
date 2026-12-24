// The board: one view of the dashboard drawn as Home Assistant draws it (sections, the 12-column grid, real cards),
// under a layer that catches every click. Pointing at a card selects it; dragging moves it; "+" adds one. Cards that
// are hidden right now are drawn faint, with the reason. It only tells the Board what was chosen (cr-* events).

import { LitElement, css, html, nothing } from "../../vendor/lit.js";
import { cardColumns, cardName, conditionsMet, namer, sectionTitle, typeName } from "../../core/describe.js";
import { isParkedCondition } from "../../core/transforms.js";
import { icon, kitStyles } from "../kit.js";
import { tell } from "./parts.js";
import "./live-card.js";

const SECTION_MIN = 320;

class BoardCanvas extends LitElement {
  static properties = {
    ctx: { attribute: false },
    hass: { attribute: false },
    view: { attribute: false }, // the view's config (with any draft applied)
    index: { type: Number },
    selected: { attribute: false }, // a card path
    problems: { attribute: false }, // card path -> {level, items}
    stills: { attribute: false }, // card path -> why it isn't drawn
    parked: { attribute: false }, // Set of entity ids put away
    drafts: { attribute: false }, // {list, index, cards}: cards about to be added
    picking: { type: Boolean }, // choosing a place: every "+" says "Put it here"
    aslist: { type: Boolean },
    phone: { type: Boolean, reflect: true },
    _columns: { state: true },
    _sizes: { state: true },
    _drop: { state: true },
    _menu: { state: true },
  };

  constructor() {
    super();
    this._columns = 1;
    this._sizes = new Map(); // path -> the grid options the card itself asks for
    this._resize = new ResizeObserver(([entry]) => {
      this._columns = Math.max(1, Math.floor((entry.contentRect.width + 24) / (SECTION_MIN + 24)));
    });
  }

  connectedCallback() {
    super.connectedCallback();
    this._resize.observe(this);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this._resize.disconnect();
  }

  willUpdate(changed) {
    if (changed.has("index")) {
      this._sizes = new Map();
      this._menu = false;
    }
    if (changed.has("selected")) this._menu = false;
    this._nameOf = namer(this.hass?.states);
  }

  updated(changed) {
    const was = changed.get("drafts");
    if (changed.has("drafts") && this.drafts?.cards.length && (was?.list !== this.drafts.list || !was?.cards.length)) {
      this.renderRoot.querySelector(".draft")?.scrollIntoView({ block: this.phone ? "start" : "nearest", behavior: "smooth" });
    }
    if (changed.has("selected") && this.selected) {
      const slot = this.renderRoot.querySelector(".chosen");
      const bar = slot?.querySelector(".acts");
      if (bar) bar.classList.toggle("right", slot.offsetLeft + bar.offsetWidth > this.offsetWidth);
    }
  }

  /** Bring a card into view (called by the Board). */
  async reveal(path, block = "center") {
    await this.updateComplete;
    this.renderRoot
      .querySelector(`[data-path="${CSS.escape(path)}"], [data-section="${CSS.escape(path)}"]`)
      ?.scrollIntoView({ block, behavior: "smooth" });
  }

  _hidden(config) {
    const conditions = config?.visibility;
    if (!Array.isArray(conditions) || !conditions.length) return null;
    if (conditionsMet(conditions, { states: this.hass?.states, userId: this.hass?.user?.id }) !== false) return null;
    return conditions.some((c) => isParkedCondition(c, config.entity) && this.parked?.has(config.entity)) ? "Put away" : "Hidden right now";
  }

  _size(path, event) {
    const old = this._sizes.get(path);
    const { columns, rows } = event.detail;
    if (old && old.columns === columns && old.rows === rows) return;
    this._sizes = new Map(this._sizes).set(path, { columns, rows });
  }

  // dragging ------------------------------------------------------------------------------------------------------

  _dragStart(event, path) {
    this._dragging = path;
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/cr-card", path);
    tell(this, "cr-drag", { path });
  }

  _dragOver(event, list, index, whole = false) {
    if (!this._dragging) return;
    event.preventDefault();
    let at = index;
    if (!whole) {
      const box = event.currentTarget.getBoundingClientRect();
      const wide = box.width > this.offsetWidth / 2 / Math.max(1, this._columns);
      const after = wide ? event.clientY > box.top + box.height / 2 : event.clientX > box.left + box.width / 2;
      if (after) at += 1;
    }
    if (this._drop?.list !== list || this._drop?.index !== at) this._drop = { list, index: at };
  }

  _dragDrop(event) {
    if (!this._dragging || !this._drop) return;
    event.preventDefault();
    tell(this, "cr-move", { from: this._dragging, ...this._drop });
    this._dragEnd();
  }

  _dragEnd() {
    this._dragging = null;
    this._drop = null;
    tell(this, "cr-drag", { path: null });
  }

  // drawing -------------------------------------------------------------------------------------------------------

  _acts(path) {
    const act = (what, label, name) =>
      html`<button class="btn plain" @click=${() => ((this._menu = false), tell(this, "cr-act", { what, path }))}>
        ${icon(name)}<span>${label}</span>
      </button>`;
    return html`<div class="acts" role="toolbar" aria-label="What to do with this card">
      ${act("edit", "Edit", "mdi:pencil")} ${act("duplicate", "Duplicate", "mdi:content-copy")}
      <button class="btn plain" aria-expanded=${this._menu ? "true" : "false"} @click=${() => (this._menu = !this._menu)}>
        ${icon("mdi:dots-horizontal")}<span>More</span>
      </button>
      ${this._menu ? html`<div class="menu">${act("move", "Move to…", "mdi:arrow-right-bold-box-outline")} ${act("delete", "Delete", "mdi:trash-can-outline")}</div>` : nothing}
    </div>`;
  }

  _slot(config, list, i, total, kind = "card") {
    const path = `${list}.${i}`;
    const name = cardName(config, this._nameOf);
    const problem = this.problems?.get(path);
    const hidden = this._hidden(config);
    const gone = config?.type === "tile" && problem?.items.some((x) => x.kind === "gone"); // Home Assistant only says "not found"
    const chosen = this.selected === path;
    const own = this._sizes.get(path);
    const columns = cardColumns(config, own);
    const rows = config?.grid_options?.rows ?? own?.rows;
    const fit = kind === "card" && typeof rows === "number";
    const span = columns === "full" ? "1 / -1" : `span ${Math.min(columns, total)}`;
    const dropping = this._drop?.list === list && this._drop.index === i;
    const style = kind === "badge" ? "" : `grid-column:${span};${fit ? `grid-row:span ${rows};height:${rows * 64 - 8}px` : ""}`;
    return html`<div
      class="slot ${kind} ${problem ? problem.level : ""} ${hidden ? "ghost" : ""} ${chosen ? "chosen" : ""} ${dropping ? "drop" : ""}"
      data-path=${path}
      style=${style}
      @cr-size=${(e) => this._size(path, e)}
      @dragover=${(e) => this._dragOver(e, list, i)}
      @drop=${this._dragDrop}
    >
      <cr-live-card
        .ctx=${this.ctx}
        .hass=${this.hass}
        .config=${config}
        .kind=${kind}
        .label=${name}
        .still=${this.stills?.get(path)}
        ?fit=${fit}
      ></cr-live-card>
      <button
        class="cover"
        draggable=${kind === "card" && !this.phone ? "true" : "false"}
        aria-label="${name}${hidden ? `, ${hidden.toLowerCase()}` : ""}${problem ? ", needs fixing" : ""}"
        aria-pressed=${chosen ? "true" : "false"}
        title=${name}
        @click=${() => tell(this, "cr-select", { path: chosen ? null : path })}
        @dragstart=${(e) => this._dragStart(e, path)}
        @dragend=${this._dragEnd}
      ></button>
      ${gone ? html`<span class="why which">${name}</span>` : nothing}
      ${hidden ? html`<span class="why">${icon("mdi:eye-off-outline", 14)} ${hidden}</span>` : nothing}
      ${
        problem
          ? html`<button class="fix" @click=${() => tell(this, "cr-select", { path, fix: true })}>${icon("mdi:wrench", 16)}Fix</button>`
          : nothing
      }
      ${chosen && !this.phone ? this._acts(path) : nothing}
    </div>`;
  }

  _row(config, list, i) {
    const path = `${list}.${i}`;
    const problem = this.problems?.get(path);
    const hidden = this._hidden(config);
    const columns = cardColumns(config, this._sizes.get(path));
    return html`<button
      class="row ${this.selected === path ? "chosen" : ""} ${problem ? problem.level : ""}"
      data-path=${path}
      aria-pressed=${this.selected === path ? "true" : "false"}
      @click=${() => tell(this, "cr-select", { path: this.selected === path ? null : path })}
    >
      <span class="what"
        >${cardName(config, this._nameOf)}<small>${typeName(typeof config === "string" ? "entity" : config?.type)}</small></span
      >
      ${hidden ? html`<span class="chip">${hidden}</span>` : nothing}
      ${problem ? html`<span class="chip ${problem.level}">Needs fixing</span>` : nothing}
      <span class="wide">${columns === "full" ? "Full width" : columns >= 12 ? "Medium" : "Small"}</span>
    </button>`;
  }

  _plus(list, index, label) {
    const here = this._drop?.list === list && this._drop.index === index;
    return html`<button
      class="plus ${this.picking ? "picking" : ""} ${here ? "over" : ""}"
      @click=${() => tell(this, "cr-place", { list, index })}
      @dragover=${(e) => this._dragOver(e, list, index, true)}
      @drop=${this._dragDrop}
    >
      ${icon(this.picking ? "mdi:map-marker-plus-outline" : "mdi:plus")}<span>${this.picking ? "Put it here" : label}</span>
    </button>`;
  }

  _cards(cards, list, total) {
    const draft = this.drafts?.list === list ? this.drafts : null;
    if (this.aslist) {
      return html`<div class="rows">${cards.map((c, i) => this._row(c, list, i))}${this._plus(list, cards.length, "Add a card")}</div>`;
    }
    const drawn = cards.map((c, i) => this._slot(c, list, i, total));
    if (draft) {
      const at = Math.min(draft.index ?? cards.length, cards.length);
      const made = draft.cards.map((config) => {
        const columns = cardColumns(config);
        return html`<div class="slot draft" style="grid-column:${columns === "full" ? "1 / -1" : `span ${Math.min(columns, total)}`}">
          <cr-live-card .ctx=${this.ctx} .hass=${this.hass} .config=${config} .label=${cardName(config, this._nameOf)}></cr-live-card>
          <span class="why new">New</span>
        </div>`;
      });
      drawn.splice(at, 0, ...made);
    }
    return html`<div class="cards" style="grid-template-columns:repeat(${total}, minmax(0, 1fr))">
      ${drawn} ${this._plus(list, cards.length, "Add a card")}
    </div>`;
  }

  render() {
    const view = this.view;
    if (!view) return nothing;
    const base = `views.${this.index}`;
    if (view.strategy) return html`<div class="empty">This view is made by a strategy, so its cards can't be changed here.</div>`;
    const sections = Array.isArray(view.sections) ? view.sections : null;
    const badges = Array.isArray(view.badges) ? view.badges : [];
    const loose = Array.isArray(view.cards) ? view.cards : [];
    const count = this.aslist ? Math.min(2, this._columns) : Math.min(this._columns, view.max_columns ?? 4);
    return html`
      ${badges.length ? html`<div class=${this.aslist ? "rows" : "badges"}>${badges.map((b, i) => (this.aslist ? this._row(b, `${base}.badges`, i) : this._slot(b, `${base}.badges`, i, 12, "badge")))}</div>` : nothing}
      ${
        sections
          ? html`<div
              class="sections"
              style="grid-template-columns:repeat(${count}, minmax(0, 1fr));${view.dense_section_placement ? "grid-auto-flow:dense" : ""}"
            >
              ${sections.map((section, si) => {
                const span = this.aslist ? 1 : Math.min(section?.column_span ?? 1, count);
                const path = `${base}.sections.${si}`;
                const hidden = this._hidden(section);
                const name = sectionTitle(section, si);
                const heads = section?.cards?.[0]?.type === "heading" && !this.aslist; // it says its own name
                const shared = heads && cardColumns(section.cards[0], this._sizes.get(`${path}.cards.0`)) !== "full"; // with cards beside it
                return html`<section
                  class=${hidden ? "ghosted" : ""}
                  style="grid-column:span ${span}"
                  aria-label=${name}
                  data-section=${path}
                >
                  ${heads ? nothing : html`<div class="sname">${name}</div>`}
                  ${hidden ? html`<div class="sname">${icon("mdi:eye-off-outline", 14)} ${hidden}</div>` : nothing}
                  <button
                    class="icon stool ${shared ? "up" : ""}"
                    aria-label="Change the section ${name}"
                    title="Change this section"
                    @click=${() => tell(this, "cr-section", { path })}
                  >
                    ${icon("mdi:pencil-outline", 18)}
                  </button>
                  ${this._cards(Array.isArray(section?.cards) ? section.cards : [], `${path}.cards`, 12 * span)}
                </section>`;
              })}
            </div>`
          : nothing
      }
      ${loose.length || !sections ? html`<section>${this._cards(loose, `${base}.cards`, 12 * Math.min(3, this._columns))}</section>` : nothing}
      ${
        sections && !this.picking
          ? html`<button class="plus tall" @click=${() => tell(this, "cr-section", { path: null })}>
              ${icon("mdi:plus")}<span>Add a section</span>
            </button>`
          : nothing
      }
    `;
  }

  static styles = [
    kitStyles,
    css`
      :host {
        display: flex;
        flex-direction: column;
        gap: 24px;
      }
      .sections {
        display: grid;
        gap: 28px 24px;
        align-items: start;
      }
      section {
        position: relative;
        min-width: 0;
      }
      .ghosted > .cards {
        opacity: 0.45;
      }
      .sname {
        display: flex;
        align-items: center;
        gap: 4px;
        min-height: 32px;
        padding: 0 40px 4px 4px;
        color: var(--secondary-text-color);
      }
      .stool {
        position: absolute;
        top: -16px;
        right: 0;
        z-index: 2;
        width: 40px;
        height: 40px;
      }
      .stool.up {
        top: -36px;
      }
      :host([phone]) .stool {
        width: 44px;
        height: 44px;
      }
      .cards {
        display: grid;
        gap: 8px;
        grid-auto-rows: auto;
      }
      .badges {
        display: flex;
        flex-wrap: wrap;
        gap: 10px 8px;
      }
      .slot {
        scroll-margin: 16px;
        position: relative;
        min-width: 0;
        border-radius: var(--ha-card-border-radius, 12px);
      }
      .cover {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        min-height: 20px;
        padding: 0;
        border: none;
        border-radius: inherit;
        background: none;
        cursor: pointer;
      }
      .cover:hover {
        box-shadow: 0 0 0 2px color-mix(in srgb, var(--primary-color) 55%, transparent);
      }
      .cover:focus-visible {
        outline: 3px solid var(--primary-color);
        outline-offset: 2px;
      }
      .slot.warning {
        box-shadow: 0 0 0 2px var(--cr-warning);
      }
      .slot.advisory {
        box-shadow: 0 0 0 2px var(--cr-advisory);
      }
      .slot.chosen {
        box-shadow: 0 0 0 3px var(--primary-color);
        z-index: 3;
      }
      .slot.drop::before {
        content: "";
        position: absolute;
        inset: 0 auto 0 -6px;
        width: 4px;
        border-radius: 2px;
        background: var(--primary-color);
      }
      .slot.ghost {
        outline: 1px dashed var(--secondary-text-color);
        outline-offset: -1px;
      }
      .slot.ghost cr-live-card {
        opacity: 0.4;
      }
      .slot.draft {
        box-shadow: 0 0 0 2px var(--primary-color);
      }
      .why {
        position: absolute;
        right: 8px;
        bottom: 6px;
        display: inline-flex;
        align-items: center;
        gap: 4px;
        padding: 2px 8px;
        border-radius: 10px;
        font-size: 0.75rem;
        background: var(--primary-background-color);
        color: var(--primary-text-color);
        pointer-events: none;
      }
      .why.which {
        left: 52px;
        bottom: 3px;
        padding: 0;
        background: none;
        font-size: 0.72rem;
        line-height: 1.2;
      }
      .badge .why {
        display: none;
      }
      .why.new {
        background: var(--primary-color);
        color: var(--cr-on-primary);
      }
      .fix {
        position: absolute;
        top: -12px;
        right: 8px;
        z-index: 2;
        display: inline-flex;
        align-items: center;
        gap: 4px;
        min-height: 28px;
        padding: 0 12px;
        border: none;
        border-radius: 14px;
        background: var(--cr-warning);
        color: #1b1400;
        font: inherit;
        font-size: 0.85rem;
        font-weight: 500;
        cursor: pointer;
      }
      .fix::after {
        content: "";
        position: absolute;
        inset: -8px;
      }
      .acts {
        position: absolute;
        left: 0;
        bottom: calc(100% + 8px);
        z-index: 5;
        display: flex;
        padding: 3px;
        border-radius: 25px;
        background: var(--card-background-color);
        border: 1px solid var(--divider-color);
        box-shadow: 0 4px 14px rgba(0, 0, 0, 0.45);
      }
      .acts.right {
        left: auto;
        right: 0;
      }
      .acts button.btn {
        color: var(--primary-text-color);
        white-space: nowrap;
      }
      .menu {
        position: absolute;
        top: calc(100% + 4px);
        right: 0;
        display: grid;
        padding: 4px;
        border-radius: 14px;
        background: var(--card-background-color);
        border: 1px solid var(--divider-color);
        box-shadow: 0 4px 14px rgba(0, 0, 0, 0.45);
      }
      .menu button.btn {
        justify-content: flex-start;
        min-width: 160px;
      }
      .plus {
        grid-column: span 6;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        min-height: 56px;
        padding: 0 8px;
        border: 1px dashed var(--secondary-text-color);
        border-radius: var(--ha-card-border-radius, 12px);
        background: none;
        color: var(--secondary-text-color);
        font: inherit;
        font-size: 0.9rem;
        cursor: pointer;
      }
      .plus:hover,
      .plus.over,
      .plus.picking {
        border-color: var(--primary-color);
        color: var(--primary-color);
      }
      .plus.over,
      .plus.picking {
        background: color-mix(in srgb, var(--primary-color) 14%, transparent);
      }
      .rows .plus,
      .plus.tall {
        grid-column: auto;
      }
      .rows {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: 4px;
      }
      .row {
        display: flex;
        align-items: center;
        gap: 10px;
        min-height: 48px;
        padding: 4px 12px;
        border: 1px solid transparent;
        border-radius: 10px;
        background: var(--ha-card-background, var(--card-background-color));
        color: inherit;
        font: inherit;
        text-align: left;
        cursor: pointer;
      }
      .row.warning {
        border-color: var(--cr-warning);
      }
      .row.chosen {
        border-color: var(--primary-color);
        box-shadow: inset 0 0 0 1px var(--primary-color);
      }
      .what {
        flex: 1;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .what small {
        display: block;
        color: var(--secondary-text-color);
      }
      .wide {
        flex: none;
        width: 76px;
        text-align: right;
        color: var(--secondary-text-color);
        font-size: 0.8rem;
      }
    `,
  ];
}

if (!customElements.get("cr-board-canvas")) customElements.define("cr-board-canvas", BoardCanvas);
