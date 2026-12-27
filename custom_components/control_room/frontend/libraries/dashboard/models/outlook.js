// Where a number is heading: worked out from its last hours, and only said when the data really says so. Pure.

import { nextLimit } from "../kit/levels.js";

const HOUR = 3600000;

/** Least squares on [[ms, value], ...]: {perHour, fit (0..1, r squared)}; null with too little to go on. */
export function line(series) {
  const n = series.length;
  if (n < 4) return null;
  const t0 = series[0][0];
  const xs = series.map(([t]) => (t - t0) / HOUR);
  const ys = series.map(([, v]) => v);
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (let i = 0; i < n; i += 1) {
    sxx += (xs[i] - mx) ** 2;
    sxy += (xs[i] - mx) * (ys[i] - my);
    syy += (ys[i] - my) ** 2;
  }
  if (!sxx) return null;
  const perHour = sxy / sxx;
  return { perHour, fit: syy ? (sxy * sxy) / (sxx * syy) : 1 };
}

/** The part since it was last emptied or refilled: after the last jump of more than `share` of its whole spread. */
export function sinceReset(series, share = 0.35) {
  if (series.length < 3) return series;
  const values = series.map(([, v]) => v);
  const spread = Math.max(...values) - Math.min(...values);
  if (!spread) return series;
  // which way it usually goes; a jump the other way is a reset
  const steps = values.slice(1).map((v, i) => v - values[i]);
  const usual = Math.sign(steps.filter((s) => Math.abs(s) < spread * share).reduce((a, b) => a + b, 0)) || 1;
  for (let i = steps.length - 1; i >= 0; i -= 1) {
    if (Math.sign(steps[i]) === -usual && Math.abs(steps[i]) > spread * share) return series.slice(i + 1);
  }
  return series;
}

/** The lowest and highest of a series, spikes its averages hide included. */
export const lowHigh = (series) =>
  series.length
    ? { low: Math.min(...series.map(([, v, lo = v]) => lo)), high: Math.max(...series.map(([, v, , hi = v]) => hi)) }
    : null;

/**
 * {direction: "rising" | "falling" | "steady", perHour, reaches: {at (the limit), level, inMs} | null}
 * from the last `window` hours; `reaches` only when it's truly on its way there and within `within` hours.
 */
export function outlook(series, value, limits = {}, { now = Date.now(), window = 2, within = 12 } = {}) {
  const steady = { direction: "steady", perHour: 0, reaches: null };
  const spread = lowHigh(series);
  const recent = series.filter(([t]) => t >= now - window * HOUR);
  const fitted = line(recent);
  if (!fitted || !spread) return steady;
  const moved = Math.abs(fitted.perHour * window);
  if (!moved || moved < Math.max((spread.high - spread.low) * 0.1, Math.abs(value) * 0.002)) return steady;
  const rising = fitted.perHour > 0;
  const out = { direction: rising ? "rising" : "falling", perHour: fitted.perHour, reaches: null };
  if (fitted.fit < 0.6) return out;
  const next = nextLimit(value, limits, rising);
  if (next) {
    const inMs = ((next.at - value) / fitted.perHour) * HOUR;
    if (inMs > 0 && inMs <= within * HOUR) out.reaches = { ...next, inMs };
  }
  return out;
}
