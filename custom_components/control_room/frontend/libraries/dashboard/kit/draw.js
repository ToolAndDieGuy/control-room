// Small drawings shared by the cards: a line of the last day, a value on its range, on-and-off over time.
// They stretch to the space they're given (the strokes don't), and colour only what's out of its normal range.

import { html, nothing, svg } from "../../../sdk/index.js";

const W = 100;
const H = 100;
const round = (n) => Math.round(n * 100) / 100;

/** The bottom and top of a graph for these numbers: a little room around them, and never a flat line blown up. */
export function extent(values, { min = null, max = null, include = [] } = {}) {
  const all = [...values, ...include.filter((v) => Number.isFinite(v))];
  if (!all.length) return [0, 1];
  let lo = Math.min(...all);
  let hi = Math.max(...all);
  const least = Math.max(Math.abs(hi), Math.abs(lo)) * 0.02 || 1;
  if (hi - lo < least) {
    const mid = (hi + lo) / 2;
    lo = mid - least / 2;
    hi = mid + least / 2;
  }
  const room = (hi - lo) * 0.08;
  return [min ?? lo - room, max ?? hi + room];
}

/** series [[ms, value], ...] as SVG points in a 100 x 100 box. */
export function path(series, [from, to], [lo, hi]) {
  const x = (t) => round(((t - from) / (to - from || 1)) * W);
  const y = (v) => round(H - ((v - lo) / (hi - lo || 1)) * H);
  return series.map(([t, v]) => `${x(t)},${y(Math.max(lo, Math.min(hi, v)))}`).join(" ");
}

/** The last day as a thin line, its normal range behind it. `level` colours the line when it's out of range now. */
export function sparkline(series, { range = [null, null], level = "normal", hours = 24, now = Date.now() } = {}) {
  if (!series || series.length < 2) return html`<svg class="spark" viewBox="0 0 ${W} ${H}" aria-hidden="true"></svg>`;
  const values = series.map(([, v]) => v);
  const [lo, hi] = extent(values);
  const span = [now - hours * 3600000, now];
  const y = (v) => round(H - ((v - lo) / (hi - lo)) * H);
  const top = range[1] === null ? 0 : Math.max(0, y(range[1]));
  const bottom = range[0] === null ? H : Math.min(H, y(range[0]));
  const banded = (range[0] !== null || range[1] !== null) && bottom > top && (top > 0 || bottom < H);
  const points = path(series, span, [lo, hi]);
  const last = values[values.length - 1];
  return html`<svg class="spark ${level}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
    ${banded ? svg`<rect class="band" x="0" y=${top} width=${W} height=${bottom - top}></rect>` : nothing}
    <polyline points="${points} ${W},${y(last)}"></polyline>
  </svg>`;
}

/** A value on its whole range: the normal part lighter, a mark at the value, ticks at today's lowest and highest. */
export function gaugeBar(value, { min, max, range = [null, null], low = null, high = null } = {}) {
  const at = (v) => Math.max(0, Math.min(100, ((v - min) / (max - min || 1)) * 100));
  const from = range[0] === null ? 0 : at(range[0]);
  const to = range[1] === null ? 100 : at(range[1]);
  return html`<div class="gauge" aria-hidden="true">
    <span class="ok" style="left:${from}%;width:${Math.max(0, to - from)}%"></span>
    ${
      low !== null && high !== null
        ? html`<span class="seen" style="left:${at(low)}%;width:${Math.max(0, at(high) - at(low))}%"></span>`
        : nothing
    }
    <span class="mark" style="left:${at(value)}%"></span>
  </div>`;
}

/** A share of a whole as a bar (0..1). */
export const shareBar = (share, level = "normal") =>
  html`<span class="share ${level}" aria-hidden="true"><span style="width:${round(Math.max(0, Math.min(1, share || 0)) * 100)}%"></span></span>`;

/** Stretches of time: [{from, to, cls, title}] between start and end. */
export function strip(stretches, start, end) {
  const x = (t) => ((t - start) / (end - start || 1)) * 100;
  return html`<div class="strip">
    ${stretches.map((part) => {
      const left = Math.max(0, x(part.from));
      const width = Math.min(100, x(part.to)) - left;
      return width > 0 ? html`<span class=${part.cls} title=${part.title ?? ""} style="left:${round(left)}%;width:${round(width)}%"></span>` : nothing;
    })}
  </div>`;
}
