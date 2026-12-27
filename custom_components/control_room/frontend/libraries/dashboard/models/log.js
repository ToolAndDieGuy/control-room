// One readable log from two sources: what entities did (Home Assistant's logbook) and what people wrote (the operator
// log). An entity that keeps flipping is one line with a count. Pure.

import { settling } from "./starts.js";

const SHORT = 10 * 60000; // a silence shorter than this isn't news
const BURST_GAP = 30 * 60000; // changes this close together belong to one burst
const BURST = 6; // from this many on (three times on and off), a burst is one line

const silent = (s) => s === "unavailable" || s === "unknown";
const UNDERWAY = new Set(["opening", "closing", "locking", "unlocking"]); // it says so again when it's done

/**
 * Leaves out what only looks like a change: after a restart (or a short silence) a door that was closed is "closed"
 * again. A long silence stays, and so does its end (`back`). past: {entity: [{t, s}]}, oldest first; starts: when Home
 * Assistant started. What only finds its way back to how it was before that isn't told either.
 */
export function realChanges(events, past = {}, starts = []) {
  const newer = new Set(); // entities that did something after the one being looked at
  return events.flatMap((event) => {
    const done = newer.has(event.entity);
    newer.add(event.entity);
    if (UNDERWAY.has(event.state) && done) return [];
    const rows = past[event.entity];
    if (!rows?.length || event.state === null || event.state === undefined) return [event];
    const start = settling(event.t, starts);
    if (start && rows.filter((row) => row.t < start && !silent(row.s)).pop()?.s === event.state) return [];
    // the history has this very change too: what counts is what was before it
    const earlier = rows.filter((row) => row.t < event.t - 500);
    if (silent(event.state)) {
      const heard = rows.find((row) => row.t > event.t + 500 && !silent(row.s));
      return heard && heard.t - event.t < SHORT ? [] : [event];
    }
    let i = earlier.length - 1;
    let gone = null;
    while (i >= 0 && silent(earlier[i].s)) {
      gone = earlier[i].t;
      i -= 1;
    }
    if (i < 0 || earlier[i].s !== event.state) return [event];
    return gone !== null && event.t - gone >= SHORT ? [{ ...event, back: true }] : [];
  });
}

/**
 * events: [{t, entity, name, message, state, who, by}] newest first; journal: [{id, at, text, kind, by, about, user_id}]
 * Returns [{t, first, n, kind: "event" | "note" | "done" | ..., entity, name, state, message, who, by, id, text}], newest first.
 */
export function entries(events, journal = [], { since = 0 } = {}) {
  const lines = new Map(); // entity -> the burst being put together (going back in time)
  const out = [];
  const settle = (burst) => {
    if (burst.length >= BURST) {
      const last = burst[0];
      out.push({ ...last, kind: "event", n: burst.length, first: burst[burst.length - 1].t });
    } else for (const event of burst) out.push({ ...event, kind: "event", n: 1, first: event.t });
  };
  for (const event of events) {
    if (event.t < since) continue;
    const key = event.entity ?? event.name;
    const burst = lines.get(key);
    if (burst && burst[burst.length - 1].t - event.t <= BURST_GAP) burst.push(event);
    else {
      if (burst) settle(burst);
      lines.set(key, [event]);
    }
  }
  for (const burst of lines.values()) settle(burst);
  for (const entry of journal) {
    const t = Date.parse(entry.at);
    if (t >= since) out.push({ ...entry, t, first: t, n: 1, entity: entry.about ?? null });
  }
  return out.sort((a, b) => b.t - a.t);
}

/** [[midnight, entries], ...]: a log by day, today first. */
export function byDay(list, dayStart) {
  const days = new Map();
  for (const entry of list) {
    const day = dayStart(entry.t);
    days.set(day, [...(days.get(day) ?? []), entry]);
  }
  return [...days];
}
