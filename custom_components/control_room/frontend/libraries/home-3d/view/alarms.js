// The alarm list and where each alarm goes in the home. No DOM here.
//
// It reads the same sensor as Control Room's Alarms card, whose `items` attribute lists what's wrong:
//   { p: 1 alarm | 2 warning | 3 advisory, sys, msg, entity, view, icon, since, k }
// readAlarms, quietKey and applyQuiet follow that card's own (libraries/dashboard/models/alarms.js), so an alarm that was
// quieted there is quiet here too, and the other way round.

const LEVEL_OF = { 1: "alarm", 2: "warning", 3: "advisory" };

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

const withoutNumbers = (text) => text.replace(/\d+(\.\d+)?/g, "#");

/** {status: "missing" | "offline" | "clear" | "active", items}, worst first. */
export function readAlarms(state) {
  if (!state) return { status: "missing", items: [] };
  if (state.state === "unavailable" || state.state === "unknown") return { status: "offline", items: [] };
  const raw = listOf(state.attributes?.items);
  if (!raw.length && Number(state.state) !== 0) return { status: "offline", items: [] }; // never "all clear" by mistake
  const items = raw
    .filter((item) => item && typeof item === "object")
    .map((item, index) => {
      const system = String(item.sys ?? "");
      const message = String(item.msg ?? "");
      const words = withoutNumbers(`${system}: ${message}`);
      const p = LEVEL_OF[item.p] ? Number(item.p) : 3;
      return { key: String(item.k ?? words), words, index, p, level: LEVEL_OF[p], system, message, entity: item.entity || null, view: item.view || null, since: item.since || null };
    })
    .sort((a, b) => a.p - b.p || a.index - b.index);
  return { status: items.length ? "active" : "clear", items };
}

const saidKey = (item) => (item.key === item.words ? item.key : `${item.key}|${item.words}`).slice(0, 160);
/** What an alarm is quieted under: its entity, its check and its words. */
export const quietKey = (item) => (item.entity ? `${item.entity}|${saidKey(item)}` : saidKey(item)).slice(0, 160);

/** Split off what's quieted: until a time, or until it clears (one that came back since isn't quiet any more). */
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

/**
 * The room each alarm belongs to: where the config says its system or entity is (`alarm_rooms`; false for nowhere), else
 * where its device is placed (or a device it's part of), else the room of its Home Assistant area. `at` is the device's
 * own spot when there is one.
 */
export function placeAlarms(items, { rooms = {}, placed = [], roomForArea = () => null, areaOf = () => null } = {}) {
  return items.map((item) => {
    const said = rooms[item.entity] ?? rooms[item.system];
    const device = item.entity ? placed.find((d) => d.entity === item.entity || Object.values(d).includes(item.entity)) : null;
    if (said === false) return { ...item, room: null, at: null };
    const room = said ?? device?.room ?? roomForArea(areaOf(item.entity)) ?? null;
    return { ...item, room, at: device && device.room === room ? device.at : null };
  });
}
