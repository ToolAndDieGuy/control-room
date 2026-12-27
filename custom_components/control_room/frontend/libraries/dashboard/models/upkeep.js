// Jobs that come round: how long until each is due, worked out from whatever counts it. Pure.
//
//   a counter that counts down days          180 ... 0
//   a date or time                            a sensor or an input_datetime
//   something that fills or empties           a percentage, with `full: 100` or `empty: 0`: due when it gets there

import { isNumeric, isTime } from "../kit/format.js";
import { line, sinceReset } from "./outlook.js";

const DAY = 86400000;

/**
 * {days (until due; 0 = due now, null = can't tell), at (ms, or null), share (0..1 of it used up), every (days), kind, value}
 */
export function job(item, state, { series = [], now = Date.now() } = {}) {
  const unknown = { days: null, at: null, share: null, every: null, kind: "unknown", value: null };
  if (!state) return unknown;
  const domain = String(item.entity).split(".")[0];
  if (domain === "counter") {
    const left = Number(state.state);
    if (!Number.isFinite(left)) return unknown;
    const every = Number(item.every) || Number(state.attributes.initial) || Number(state.attributes.maximum) || Math.max(left, 1);
    return { days: Math.max(0, left), at: left > 0 ? now + left * DAY : null, share: Math.min(1, Math.max(0, 1 - left / every)), every, kind: "days", value: left };
  }
  if (isTime(state) || domain === "input_datetime") {
    const at = Date.parse(/T|\d \d/.test(state.state) ? state.state : `${state.state}T00:00:00`);
    if (!Number.isFinite(at)) return unknown;
    const days = (at - now) / DAY;
    const every = Number(item.every) || null;
    return { days: Math.max(0, days), at, share: every ? Math.min(1, Math.max(0, 1 - days / every)) : null, every, kind: "date", value: at };
  }
  if (isNumeric(state)) {
    const value = Number(state.state);
    const filling = item.full !== undefined && item.full !== null && item.full !== "";
    const end = filling ? Number(item.full) : Number(item.empty ?? 0);
    const start = filling ? Number(item.empty ?? 0) : Number(item.from ?? 100);
    const share = Math.min(1, Math.max(0, (value - start) / (end - start || 1)));
    if (filling ? value >= end : value <= end) return { days: 0, at: null, share: 1, every: null, kind: "level", value };
    const recent = sinceReset(series);
    const fitted = recent.length >= 6 ? line(recent) : null;
    const perDay = fitted ? fitted.perHour * 24 : 0;
    const days = fitted && fitted.fit > 0.5 && Math.sign(perDay) === Math.sign(end - value) ? (end - value) / perDay : null;
    return { days, at: days === null ? null : now + days * DAY, share, every: null, kind: "level", value };
  }
  return unknown;
}

/** due (0 days), soon (the last `share` of its time, or within `soonDays`), or fine. */
export function urgency(found, { soonShare = 0.15, soonDays = null } = {}) {
  if (found.kind === "unknown") return "unknown";
  if (found.days === 0 || (found.kind === "level" && found.share >= 1)) return "due";
  if (found.days !== null && found.days <= (soonDays ?? 1)) return "soon";
  if (found.share !== null && 1 - found.share <= soonShare) return "soon";
  return "fine";
}
