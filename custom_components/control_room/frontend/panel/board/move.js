// Choosing a place from a list: a view, then one of its sections. For moving a card without dragging (and on a phone),
// and for placing a new one.

import { LitElement, css, html, nothing } from "../../vendor/lit.js";
import { sectionTitle, viewTitle } from "../../core/describe.js";
import { icon, kitStyles, plural } from "../kit.js";
import { panelHead, partStyles, tell } from "./parts.js";

class BoardMove extends LitElement {
  static properties = {
    config: { attribute: false },
    name: { type: String }, // what's being placed
    from: { type: String }, // the list it's in now
    view: { type: Number },
    working: { type: String },
    _view: { state: true },
  };

  willUpdate(changed) {
    if (changed.has("view")) this._view = this.view ?? 0;
  }

  render() {
    const views = this.config?.views ?? [];
    const view = views[this._view];
    const lists = Array.isArray(view?.sections)
      ? view.sections.map((s, i) => ({
          list: `views.${this._view}.sections.${i}.cards`,
          title: sectionTitle(s, i),
          count: s?.cards?.length ?? 0,
        }))
      : [{ list: `views.${this._view}.cards`, title: viewTitle(view, this._view), count: view?.cards?.length ?? 0 }];
    return html`
      ${panelHead(this, `Where should ${this.name} go?`)}
      <label class="field"
        ><span>View</span>
        <select @change=${(e) => (this._view = Number(e.target.value))}>
          ${views.map((v, i) => html`<option value=${i} ?selected=${i === this._view}>${viewTitle(v, i)}</option>`)}
        </select></label
      >
      <div class="group">
        <h3>Section</h3>
        ${lists.map(
          (x) =>
            html`<button class="choice" ?disabled=${Boolean(this.working)} @click=${() => tell(this, "cr-chosen", { list: x.list })}>
              <div>
                ${x.title}
                <div class="sub">${x.list === this.from ? "It's here now: moves to the end" : plural(x.count, "card")}</div>
              </div>
              ${icon("mdi:arrow-right")}
            </button>`,
        )}
        ${lists.length ? nothing : html`<div class="sub">This view has no sections.</div>`}
      </div>
    `;
  }

  static styles = [
    kitStyles,
    partStyles,
    css`
      select {
        min-height: 44px;
      }
    `,
  ];
}

if (!customElements.get("cr-board-move")) customElements.define("cr-board-move", BoardMove);
