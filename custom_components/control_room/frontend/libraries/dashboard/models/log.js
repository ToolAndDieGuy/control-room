// One readable log from two sources: what entities did (Home Assistant's logbook) and what people wrote (the operator
// log). An entity that keeps flipping is one line with a count. Pure.

const BURST_GAP = 30 * 60000; // changes this close together belong to one burst
const BURST = 6; // from this many on (three times on and off), a burst is one line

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
