// The alarm list, worked out from one sensor. No DOM here, so it's tested on its own.
//
// The sensor's `items` attribute is a list of:
//   { p: 1 | 2 | 3, sys: "Garage", msg: "Door open 20 min", entity, view: "perimeter", icon: "mdi:garage", since: ISO time, k }
// p is the priority: 1 alarm, 2 warning, 3 advisory. k names the check behind it, whatever its text says right now.

import { worst } from "../kit/levels.js";
import { settling } from "./starts.js";

const LEVEL_OF = { 1: "alarm", 2: "warning", 3: "advisory" };
const WORDS = { alarm: ["alarm", "alarms"], warning: ["warning", "warnings"], advisory: ["advisory", "advisories"] };
/** Came and went at least this often within a day: something is flickering, not failing. */
export const FLICKERS = 5;

/** The `items` attribute as a list (a template sensor can hold it as JSON text). */
function listOf(items) {
  if (Array.isArray(items)) return items;
  if (typeof items !== "string") return [];
  try {
    const parsed = JSON.parse(items);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** "Door open 20 min" and "Door open 21 min" say the same. */
const withoutNumbers = (text) => text.replace(/\d+(\.\d+)?/g, "#");

function itemOf(raw, index = 0) {
  const system = String(raw.sys ?? "");
  const message = String(raw.msg ?? "");
  const words = withoutNumbers(`${system}: ${message}`);
  return {
    key: String(raw.k ?? words), // without a check's own name, its words are one
    words,
    index,
    p: LEVEL_OF[raw.p] ? Number(raw.p) : 3,
    level: LEVEL_OF[raw.p] ?? "advisory",
    system,
    message,
    icon: raw.icon || "mdi:alert-circle-outline",
    entity: raw.entity || null,
    view: raw.view || null,
    since: raw.since || null,
  };
}

/** {status: "missing" | "offline" | "clear" | "active", items: [...]}, worst first. */
export function readAlarms(state) {
  if (!state) return { status: "missing", items: [] };
  if (state.state === "unavailable" || state.state === "unknown") return { status: "offline", items: [] };
  const raw = listOf(state.attributes?.items);
  // the sensor's own count is the check: a list that can't be read must never look like "all clear"
  if (!raw.length && Number(state.state) !== 0) return { status: "offline", items: [] };
  const items = raw
    .filter((item) => item && typeof item === "object")
    .map(itemOf)
    .sort((a, b) => a.p - b.p || a.index - b.index);
  return { status: items.length ? "active" : "clear", items };
}

/** "1 warning", "3 advisories": only what there is. */
export function tally(items) {
  return Object.keys(WORDS)
    .map((level) => {
      const n = items.filter((item) => item.level === level).length;
      return { level, n, text: `${n} ${WORDS[level][n === 1 ? 0 : 1]}` };
    })
    .filter((count) => count.n > 0);
}

const saidKey = (item) => (item.key === item.words ? item.key : `${item.key}|${item.words}`).slice(0, 160);
/** What an alarm is quieted under: its entity, its check and its words. One check can say several things (two doors): each is quieted for itself. */
export const quietKey = (item) => (item.entity ? `${item.entity}|${saidKey(item)}` : saidKey(item)).slice(0, 160);

/**
 * Split off what's quieted: until a time, or until it clears. One that came back since then isn't quiet any more, nor is
 * one that says something new ("1 due: filter" that became "2 due: filter, plants").
 */
export function applyQuiet(items, quiet = [], now = Date.now()) {
  const by = new Map(quiet.map((entry) => [entry.key, entry]));
  const said = (item) => `${item.system}: ${item.message}`.slice(0, 200);
  // Two that differ only by a number ("Door 1 open", "Door 2 open") under one key: then it is only the one it was said of.
  const alone = (item, keyOf) => items.filter((other) => keyOf(other) === keyOf(item)).length === 1;
  const kept = (item, keyOf) => {
    const entry = by.get(keyOf(item));
    return entry && (alone(item, keyOf) || entry.name === said(item)) ? entry : null;
  };
  // before 0.3.1 it was kept under the check's name alone: then only if it said the same
  const older = (item) => {
    const entry = by.get(item.key);
    if (!entry || (entry.name && withoutNumbers(entry.name) !== item.words)) return null;
    return alone(item, saidKey) || entry.name === said(item) ? entry : null;
  };
  const found = (item) => kept(item, quietKey) ?? kept(item, saidKey) ?? older(item); // before 0.4.3: without its entity
  const isQuiet = (item) => {
    const entry = found(item);
    if (!entry) return false;
    if (entry.until) return Date.parse(entry.until) > now;
    return !item.since || Date.parse(item.since) <= Date.parse(entry.at);
  };
  return { active: items.filter((item) => !isQuiet(item)), quieted: items.filter(isQuiet).map((item) => ({ ...item, quiet: found(item) })) };
}

/** Alarms and warnings always show; advisories past `max` fold behind a button (never just one: it would fit). */
export function foldAdvisories(items, max, open) {
  const advisories = items.filter((item) => item.level === "advisory");
  if (open || !(max >= 0) || advisories.length <= max + 1) return { shown: items, hidden: 0 };
  const kept = new Set(advisories.slice(0, max));
  return { shown: items.filter((item) => item.level !== "advisory" || kept.has(item)), hidden: advisories.length - max };
}

/** What belongs to a page or to named systems ("Power", "UPS"), with its worst level. */
export function itemsFor(items, { page = null, systems = null } = {}) {
  const names = systems?.length ? new Set(systems.map((name) => String(name).toLowerCase())) : null;
  const mine = items.filter((item) => (names ? names.has(item.system.toLowerCase()) : page !== null && item.view === page));
  return { items: mine, level: worst(mine.map((item) => item.level)) };
}

/**
 * The rows without those of Home Assistant starting up: for some minutes half the house isn't there yet, and what comes
 * and goes then says nothing. Only how it stood at the end of that counts.
 */
function settled(rows, starts) {
  const silent = (row) => row.state === "unavailable" || row.state === "unknown";
  const all = [...starts, ...rows.filter(silent).map((row) => row.t)];
  const told = rows.filter((row) => !silent(row));
  return told.filter((row, i) => !settling(row.t, all) || !told[i + 1] || !settling(told[i + 1].t, all));
}

/**
 * What came and went, from the sensor's own past: [{ key, system, message, icon, entity, view, level, times, last, stays }],
 * the latest first. `times` counts how often it came, `last` is when it last cleared, `stays` how long it lasted at most,
 * `came` when it came, for one that's `still` there.
 * rows: [{ t, state, attributes }] oldest first; starts: when Home Assistant started, and what it wrote then says nothing.
 */
export function cameAndWent(rows, { now = Date.now(), starts = [] } = {}) {
  const seen = new Map(); // key -> record
  let present = null;
  for (const row of settled(rows, starts)) {
    if (!row.attributes || row.attributes.items === undefined) continue;
    const items = new Map(
      listOf(row.attributes.items)
        .filter((item) => item && typeof item === "object")
        .map((raw) => {
          const item = itemOf(raw);
          return [item.key, item];
        }),
    );
    for (const [key, item] of items) {
      let record = seen.get(key);
      if (!record) {
        record = { ...item, times: 0, last: null, stays: 0, from: null };
        seen.set(key, record);
      }
      if (record.from === null) {
        record.from = row.t;
        if (present) record.times += 1; // already there at the start of the window: it didn't come in it
      }
      Object.assign(record, { message: item.message, level: item.level, p: item.p, icon: item.icon });
    }
    if (present) {
      for (const key of present) {
        if (items.has(key)) continue;
        const record = seen.get(key);
        record.last = row.t;
        record.stays = Math.max(record.stays, row.t - record.from);
        record.from = null;
        record.times = Math.max(record.times, 1);
      }
    }
    present = new Set(items.keys());
  }
  return [...seen.values()]
    .map(({ from, index, since, ...record }) => ({ ...record, still: from !== null, came: from, last: record.last ?? (from !== null ? now : null) }))
    .sort((a, b) => b.last - a.last);
}

/** The page an item belongs to, on the dashboard this card is on ("/control-room/overview" + "power" -> "/control-room/power"). */
export function pagePath(view, pathname) {
  if (!view) return null;
  if (view.startsWith("/")) return view;
  const dashboard = pathname.split("/").filter(Boolean)[0];
  return dashboard ? `/${dashboard}/${view}` : null;
}
