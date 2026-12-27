// The past, asked for sparingly. Every card on a page asks here; what they ask for within the same moment goes to
// Home Assistant as one request, and answers are kept for a while, so thirty little graphs cost one question.
//
//   history.trend({ entities, hours })     numbers over time   { id: [[ms, value, lowest, highest], ...] }
//   history.states({ entities, hours })    on/off and texts    { id: [{ t, s }, ...] }  (the first is how it stood at the start)
//   history.daily({ entities, days })      one row a day       { id: [{ t, min, mean, max, change, state }, ...] }
//   history.events({ entities, hours })    the logbook         [{ t, entity, name, message, state, who }, ...] newest first
//   history.items({ entity, hours })       one entity with its attributes over time   [{ t, state, attributes }, ...]
//
// Numbers come from Home Assistant's five-minute (or hourly) statistics when it keeps them, which are already
// averaged, and only from the full history when it doesn't: a sensor that reports every second costs no more than one
// that reports every hour.

import { defineModule } from "../core/contracts.js";

const HOUR = 3600000;
const GATHER_MS = 40;
const KEEP = { trend: 4 * 60000, states: 60000, daily: 30 * 60000, events: 60000, items: 60000 };
const iso = (ms) => new Date(ms).toISOString();
/** Home Assistant's compact history rows: `s` state, `a` attributes, `lu` last updated, `lc` last changed (seconds). */
const at = (row) => (row.lc ?? row.lu) * 1000;

/** At most `points` evenly spaced averages, each keeping the lowest and highest it stands for. */
export function thin(series, points) {
  if (series.length <= points) return series;
  const start = series[0][0];
  const step = (series[series.length - 1][0] - start) / points || 1;
  const out = [];
  let i = 0;
  for (let n = 0; n < points; n += 1) {
    const end = start + step * (n + 1);
    let sum = 0;
    let count = 0;
    let low = Infinity;
    let high = -Infinity;
    while (i < series.length && (series[i][0] < end || n === points - 1)) {
      const [, value, lo = value, hi = value] = series[i];
      sum += value;
      count += 1;
      low = Math.min(low, lo);
      high = Math.max(high, hi);
      i += 1;
    }
    if (count) out.push([Math.round(end - step / 2), sum / count, low, high]);
  }
  return out;
}

/**
 * The full history only has a row when something changed, so a steady value looks like silence: say it again every ten
 * minutes until the next one. Only a real silence (unavailable) stays a gap.
 */
export function held(rows, start, end) {
  const every = 10 * 60000;
  const out = [];
  rows.forEach((row, i) => {
    const value = row.s === "" ? NaN : Number(row.s);
    if (!Number.isFinite(value)) return;
    const until = i + 1 < rows.length ? at(rows[i + 1]) : end;
    for (let t = Math.max(at(row), start); t < until || t === Math.max(at(row), start); t += every) out.push([t, value]);
  });
  return out;
}

export default defineModule({
  id: "history",
  kind: "service",
  description: "The past, asked for sparingly: numbers, states, daily figures and the logbook, gathered, cached and shared.",
  provides: ["history.trend", "history.states", "history.daily", "history.events", "history.items"],
  requires: ["ha.callWS"],
  create(ctx) {
    const kept = new Map(); // "kind|span|entity" -> {at, value: Promise}
    const waiting = new Map(); // "kind|span" -> {ids: Map(id -> resolve/reject), timer}

    const ws = (msg) => ctx.request("ha.callWS", msg, { timeout: 60000 });

    const rawNumbers = async (ids, start) => {
      const rows = await ws({
        type: "history/history_during_period",
        start_time: iso(start),
        entity_ids: ids,
        minimal_response: true,
        no_attributes: true,
        significant_changes_only: false,
      });
      return Object.fromEntries(ids.map((id) => [id, held(rows[id] ?? [], start, Date.now())]));
    };

    const fetchers = {
      trend: async (ids, hours) => {
        const start = Date.now() - hours * HOUR;
        const period = hours <= 48 ? "5minute" : hours <= 24 * 62 ? "hour" : "day";
        const stats = await ws({
          type: "recorder/statistics_during_period",
          start_time: iso(start),
          statistic_ids: ids,
          period,
          types: ["mean", "min", "max", "state"],
        });
        const out = {};
        const missing = [];
        for (const id of ids) {
          // an average belongs in the middle of its period, a meter's reading at its end
          const rows = (stats[id] ?? [])
            .map((row) => (Number.isFinite(row.mean) ? [(row.start + row.end) / 2, row.mean, row.min ?? row.mean, row.max ?? row.mean] : [row.end, row.state]))
            .filter(([, value]) => Number.isFinite(value));
          if (rows.length > 1) out[id] = rows;
          else missing.push(id);
        }
        // what has no statistics comes from the full history, which can be long: at most three days of it
        if (missing.length) Object.assign(out, await rawNumbers(missing, Date.now() - Math.min(hours, 72) * HOUR));
        return out;
      },
      states: async (ids, hours) => {
        const start = Date.now() - hours * HOUR;
        const rows = await ws({
          type: "history/history_during_period",
          start_time: iso(start),
          entity_ids: ids,
          minimal_response: true,
          no_attributes: true,
          significant_changes_only: false,
        });
        return Object.fromEntries(ids.map((id) => [id, (rows[id] ?? []).map((row) => ({ t: Math.max(at(row), start), s: row.s }))]));
      },
      daily: async (ids, days) => {
        const start = new Date();
        start.setHours(0, 0, 0, 0);
        start.setDate(start.getDate() - days + 1);
        const stats = await ws({
          type: "recorder/statistics_during_period",
          start_time: start.toISOString(),
          statistic_ids: ids,
          period: "day",
          types: ["min", "mean", "max", "change", "state"],
        });
        return Object.fromEntries(ids.map((id) => [id, (stats[id] ?? []).map(({ start: t, end: _end, ...row }) => ({ t, ...row }))]));
      },
    };

    /** Ask for one entity; what's asked for within GATHER_MS goes out together. */
    const one = (kind, span, id) => {
      const key = `${kind}|${span}|${id}`;
      const hit = kept.get(key);
      if (hit && Date.now() - hit.at < KEEP[kind]) return hit.value;
      const group = `${kind}|${span}`;
      const value = new Promise((resolve, reject) => {
        let batch = waiting.get(group);
        if (!batch) {
          batch = new Map();
          waiting.set(group, batch);
          setTimeout(async () => {
            waiting.delete(group);
            const ids = [...batch.keys()];
            try {
              const got = await fetchers[kind](ids, span);
              for (const [entity, { resolve: ok }] of batch) ok(got[entity] ?? []);
            } catch (err) {
              for (const { reject: no } of batch.values()) no(err);
            }
          }, GATHER_MS);
        }
        batch.set(id, { resolve, reject });
      });
      kept.set(key, { at: Date.now(), value });
      value.catch(() => kept.delete(key));
      if (kept.size > 800) for (const [k, v] of kept) if (Date.now() - v.at > KEEP.daily) kept.delete(k);
      return value;
    };

    const all = async (kind, span, entities = []) => {
      const ids = [...new Set(entities.filter((id) => typeof id === "string"))];
      const values = await Promise.all(ids.map((id) => one(kind, span, id)));
      return Object.fromEntries(ids.map((id, i) => [id, values[i]]));
    };

    /** Lists that aren't per entity: kept whole. */
    const whole = (kind, key, ask) => {
      const id = `${kind}|${key}`;
      const hit = kept.get(id);
      if (hit && Date.now() - hit.at < KEEP[kind]) return hit.value;
      const value = ask();
      kept.set(id, { at: Date.now(), value });
      value.catch(() => kept.delete(id));
      return value;
    };

    return {
      actions: {
        "history.trend": async ({ entities, hours = 24, points = 120 } = {}) =>
          Object.fromEntries(Object.entries(await all("trend", hours, entities)).map(([id, series]) => [id, thin(series, points)])),
        "history.states": ({ entities, hours = 24 } = {}) => all("states", hours, entities),
        "history.daily": ({ entities, days = 30 } = {}) => all("daily", days, entities),
        "history.events": ({ entities = [], hours = 24 } = {}) => {
          const ids = [...new Set(entities)].sort();
          if (!ids.length) return [];
          return whole("events", `${hours}|${ids.join()}`, async () => {
            const rows = await ws({ type: "logbook/get_events", start_time: iso(Date.now() - hours * HOUR), entity_ids: ids });
            return rows
              .map((row) => ({
                t: row.when * 1000,
                entity: row.entity_id ?? null,
                name: row.name ?? "",
                message: row.message ?? "",
                state: row.state ?? null,
                icon: row.icon ?? null,
                domain: row.domain ?? null,
                who: row.context_user_id ?? null,
                by: row.context_name ?? row.context_entity_id_name ?? null,
              }))
              .reverse();
          });
        },
        "history.items": ({ entity, hours = 24 } = {}) =>
          whole("items", `${hours}|${entity}`, async () => {
            const start = Date.now() - hours * HOUR;
            const rows = await ws({
              type: "history/history_during_period",
              start_time: iso(start),
              entity_ids: [entity],
              minimal_response: false,
              no_attributes: false,
              significant_changes_only: false,
            });
            return (rows[entity] ?? []).map((row) => ({ t: Math.max((row.lu ?? row.lc) * 1000, start), state: row.s, attributes: row.a ?? {} }));
          }),
      },
    };
  },
});
