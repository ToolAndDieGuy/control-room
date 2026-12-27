// What's coming up, whatever knows about it: timers, schedules, set times, dates, calendars, the sun. Pure.

import { domainOf } from "../kit/entities.js";

const DAY = 86400000;

/** The next moment an entity is about: {at (ms), what: "ends" | "starts" | null, message} or null. */
export function nextOf(state, now = Date.now()) {
  if (!state) return null;
  const a = state.attributes ?? {};
  const domain = domainOf(state.entity_id);
  const at = (value) => {
    const ms = value ? Date.parse(value) : NaN;
    return Number.isFinite(ms) ? ms : null;
  };
  if (domain === "timer") return state.state === "active" && at(a.finishes_at) ? { at: at(a.finishes_at), what: "ends" } : null;
  if (domain === "schedule") return at(a.next_event) ? { at: at(a.next_event), what: state.state === "on" ? "ends" : "starts" } : null;
  if (domain === "calendar") {
    const start = at(String(a.start_time ?? "").replace(" ", "T"));
    return start ? (start > now ? { at: start, what: null, message: a.message } : { at: at(String(a.end_time ?? "").replace(" ", "T")), what: "ends", message: a.message }) : null;
  }
  if (domain === "sun") {
    const rise = at(a.next_rising);
    const set = at(a.next_setting);
    return rise && set ? { at: Math.min(rise, set), what: null, message: rise < set ? "Sunrise" : "Sunset" } : null;
  }
  if (domain === "input_datetime") {
    if (a.has_date) return { at: at(String(state.state).replace(" ", "T") + (a.has_time ? "" : "T00:00:00")), what: null };
    const [h, m] = String(state.state).split(":").map(Number);
    if (!Number.isFinite(h)) return null;
    const next = new Date(now);
    next.setHours(h, m || 0, 0, 0);
    if (next.getTime() <= now) next.setDate(next.getDate() + 1);
    return { at: next.getTime(), what: null, daily: true };
  }
  if (/^\d\d:\d\d/.test(state.state)) return nextOf({ ...state, entity_id: "input_datetime.x", attributes: { has_date: false } }, now);
  const ms = at(state.state);
  return ms && /^\d{4}-/.test(state.state) ? { at: ms, what: null } : null;
}

/** Everything still to come within `days`, soonest first. entries: [{state, ...}] */
export const upcoming = (entries, { now = Date.now(), days = 14 } = {}) =>
  entries
    .map((entry) => ({ ...entry, next: nextOf(entry.state, now) }))
    .filter(({ next }) => next?.at && next.at >= now - 60000 && next.at <= now + days * DAY)
    .sort((a, b) => a.next.at - b.next.at);
