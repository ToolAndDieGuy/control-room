// Scales and ticks for the charts: round numbers up the side, clock times and days along the bottom. Pure.

import { DAY, HOUR, clock, date, dayStart, weekday } from "./format.js";

/** Three to five round numbers covering lo..hi. */
export function niceTicks(lo, hi, wanted = 4) {
  const span = hi - lo || Math.abs(hi) || 1;
  const rough = span / wanted;
  const size = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * size).find((s) => span / s <= wanted + 0.5) ?? 10 * size;
  const out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-6; v += step) out.push(Number(v.toPrecision(12)));
  return out;
}

/** As many decimals as these ticks need: 0 for 50, 100; 3 for 0.005, 0.01. */
export function tickDecimals(ticks) {
  for (let d = 0; d < 6; d += 1) if (ticks.every((v) => Math.abs(v * 10 ** d - Math.round(v * 10 ** d)) < 1e-6)) return d;
  return 6;
}

/** The range of the values with a little air, starting at zero when they nearly do (and always for `zero`). */
export function niceRange(values, { zero = false, include = [] } = {}) {
  const all = [...values, ...include].filter(Number.isFinite);
  if (!all.length) return [0, 1];
  let lo = Math.min(...all);
  let hi = Math.max(...all);
  if (!lo && !hi) return [0, 1.2];
  if (zero || (lo > 0 && lo < (hi - lo) * 0.25)) lo = Math.min(0, lo);
  const least = Math.max(Math.abs(hi) * 0.02, 0.5e-3);
  if (hi - lo < least) {
    lo -= least / 2;
    hi += least / 2;
  }
  const air = (hi - lo) * 0.06;
  return [lo === 0 ? 0 : lo - air, hi + air];
}

/** [{t, text, strong}]: times a person would pick, as many as fit. */
export function timeTicks(from, to, width, hass) {
  const span = to - from;
  const fit = Math.max(2, Math.floor(width / 72));
  const out = [];
  if (span > 2.2 * DAY) {
    const days = Math.max(1, Math.ceil(span / DAY / fit));
    const every = [1, 2, 3, 5, 7, 14, 30].find((n) => n >= days) ?? days;
    for (let t = dayStart(to); t >= from; t = dayStart(t - every * DAY + 12 * HOUR)) out.unshift({ t, text: span > 8 * DAY ? date(t, hass) : weekday(t, hass) });
    return out;
  }
  const hours = [1, 2, 3, 4, 6, 12, 24].find((n) => span / HOUR / n <= fit) ?? 24;
  const start = new Date(from);
  start.setMinutes(0, 0, 0);
  start.setHours(Math.floor(start.getHours() / hours) * hours);
  for (let t = start.getTime(); t <= to; t += hours * HOUR) {
    if (t < from) continue;
    const midnight = new Date(t).getHours() === 0;
    out.push({ t, text: midnight ? weekday(t, hass) : clock(t, hass).replace(":00", ""), strong: midnight });
  }
  return out;
}

/** Split a series where nothing was reported for a while, so a gap isn't drawn as a straight line. */
export function pieces(series) {
  if (series.length < 3) return [series];
  const steps = series.slice(1).map((p, i) => p[0] - series[i][0]).sort((a, b) => a - b);
  const usual = steps[Math.floor(steps.length / 2)];
  const out = [[series[0]]];
  for (let i = 1; i < series.length; i += 1) {
    if (series[i][0] - series[i - 1][0] > Math.max(usual * 4, 40 * 60000)) out.push([]);
    out[out.length - 1].push(series[i]);
  }
  return out;
}

/** The point nearest in time. */
export function nearest(series, t) {
  if (!series.length) return null;
  let lo = 0;
  let hi = series.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (series[mid][0] < t) lo = mid;
    else hi = mid;
  }
  return Math.abs(series[lo][0] - t) <= Math.abs(series[hi][0] - t) ? series[lo] : series[hi];
}
