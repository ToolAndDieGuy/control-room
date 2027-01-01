// The entries a person put in the drawer: readings, buttons for the whole home, and any dashboard card.
import { css, html, nothing, svg } from "/control_room/sdk.js";
import { kindOf, readState } from "../view/devices.js";
import { drawnAs, sparkline } from "../view/drawer.js";
import { icon } from "./home-3d-card.js";

export function drawEntry(card, x) {
  if (x.card) return hosted(card, x.card);
  const state = card.hass.states[x.entity];
  const kind = kindOf(x.entity, state?.attributes) ?? "sensor";
  const r = readState({ entity: x.entity, kind, name: x.name, icon: x.icon }, card.hass);
  const work = card._works.get(x.entity);
  const text = work?.text ?? r.text;
  const as = drawnAs(x.entity);
  if (as === "button") {
    const to = x.entity.startsWith("button.") || x.entity.startsWith("input_button.") ? "press" : "run";
    return html`<button type="button" class="wide-act" ?disabled=${r.missing || work?.level === "busy"} .press=${x.confirm ? { hold: () => card._send(x.entity, to), confirm: true, tap: card._hint(`run ${r.name}`) } : { tap: () => card._send(x.entity, to) }}>${icon(r.icon)}<span>${r.name}${work ? html`<small>${text}</small>` : nothing}</span></button>`;
  }
  if (as === "switch") return html`<div class="metric"><span>${icon(r.icon)}${r.name}<small>${text}</small></span>${card._toggle(r.name, r.on, () => card._send(x.entity, r.on ? "off" : "on"), r.missing, work?.level === "busy")}</div>`;
  const line = x.graph ? sparkline(card._trends?.get(x.entity)) : "";
  return html`<button type="button" class="metric" title="Details" .press=${{ tap: () => card._more(x.entity) }}><span>${icon(r.icon)}${r.name}</span>${line ? html`<svg class="line" viewBox="0 0 120 28" preserveAspectRatio="none" aria-hidden="true">${svg`<path d=${line}></path>`}</svg>` : nothing}<b>${text}</b></button>`;
}

/** A dashboard card, made once and kept: Home Assistant's own element, which follows its configuration. */
function hosted(card, config) {
  const key = JSON.stringify(config);
  card._hosted ??= new Map();
  let h = card._hosted.get(key);
  if (!h) {
    card._hosted.set(key, (h = {}));
    card.cr.request("cards.host", { config, hass: card.hass, showHidden: false, layout: null }, { timeout: 70000 }).then(
      ({ element }) => ((h.el = element), card.requestUpdate("_layer")),
      (err) => ((h.trouble = err?.message ?? String(err)), card.requestUpdate("_layer")),
    );
  }
  if (h.el && h.el.hass !== card.hass) h.el.hass = card.hass;
  return html`<div class="hosted">${h.el ?? html`<p class="calm">${h.trouble ?? "Loading…"}</p>`}</div>`;
}

export const drawerStyles = css`
  .tabs { display: flex; gap: 4px; margin: -4px 0 10px; padding: 3px; border-radius: 12px; background: var(--h3-fill); }
  .tabs button { flex: 1; min-height: 38px; border-radius: 9px; font-size: 14px; font-weight: 500; color: var(--h3-soft); }
  .tabs button[aria-pressed="true"] { background: var(--h3-card); color: var(--h3-ink); }
  .metric { display: flex; align-items: center; gap: 12px; width: 100%; min-height: 48px; text-align: start; border-bottom: 1px solid var(--h3-line); }
  .metric > span { flex: 1; min-width: 0; display: flex; flex-wrap: wrap; align-items: center; gap: 0 12px; overflow-wrap: anywhere; }
  .metric > span small { flex: 1 0 100%; padding-inline-start: 34px; }
  .metric .icon { color: var(--h3-soft); }
  .metric b { font-size: 17px; font-weight: 600; font-variant-numeric: tabular-nums; text-align: end; }
  .metric .line { width: 84px; height: 26px; flex: none; }
  .metric .line path { fill: none; stroke: var(--h3-accent); stroke-width: 1.5; vector-effect: non-scaling-stroke; }
  .wide-act { display: flex; align-items: center; gap: 12px; width: 100%; min-height: 48px; margin: 8px 0; padding: 4px 14px 4px 12px; border-radius: 12px; background: var(--h3-fill); text-align: start; font-weight: 500; position: relative; overflow: hidden; }
  .wide-act .icon { color: var(--h3-soft); }
  .hosted { margin: 10px 0; }
`;
