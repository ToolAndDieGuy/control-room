// Finding and naming entities. Every list in the pack can be a fixed list (`entities`), rules (`include`, `exclude`),
// or both; rules are read again whenever Home Assistant's registries change, so a new device shows up by itself.
//
//   include: [{ domain: light, area: kitchen }, { label: watched }, { match: "sensor.*_node_status" }]
// Within a rule everything must fit; a list as a value means any of them.

const many = (value) => (value === undefined || value === null || value === "" ? [] : Array.isArray(value) ? value : [value]);
export const domainOf = (id) => String(id ?? "").split(".")[0];

/** `entities` as written (ids, or objects with an entity) as objects. */
export const items = (list) =>
  many(list)
    .map((item) => (typeof item === "string" ? { entity: item } : item))
    .filter((item) => item && typeof item === "object");

const globs = new Map();
function fits(pattern, id) {
  if (!globs.has(pattern)) {
    globs.set(
      pattern,
      new RegExp(
        `^${String(pattern)
          .replace(/[.+^${}()|[\]\\]/g, "\\$&")
          .replace(/\*/g, ".*")
          .replace(/\?/g, ".")}$`,
      ),
    );
  }
  return globs.get(pattern).test(id);
}

export const areaOf = (hass, id) => {
  const entry = hass?.entities?.[id];
  const area = entry?.area_id ?? hass?.devices?.[entry?.device_id]?.area_id;
  return area ? (hass.areas?.[area] ?? null) : null;
};
export const deviceOf = (hass, id) => hass?.devices?.[hass?.entities?.[id]?.device_id] ?? null;
const same = (wanted, area) => area && (wanted === area.area_id || String(wanted).toLowerCase() === String(area.name).toLowerCase());

/** Does an entity fit a rule? */
export function ruleFits(hass, id, rule) {
  const entry = hass.entities?.[id];
  const state = hass.states?.[id];
  const tests = {
    domain: (v) => domainOf(id) === v,
    area: (v) => same(v, areaOf(hass, id)),
    floor: (v) => areaOf(hass, id)?.floor_id === v,
    label: (v) => Boolean(entry?.labels?.includes(v)) || Boolean(deviceOf(hass, id)?.labels?.includes(v)),
    integration: (v) => entry?.platform === v,
    device_class: (v) => state?.attributes?.device_class === v,
    state: (v) => state?.state === String(v),
    match: (v) => fits(v, id),
    entity: (v) => id === v,
  };
  const keys = Object.keys(tests).filter((key) => many(rule[key]).length);
  return keys.length > 0 && keys.every((key) => many(rule[key]).some((v) => tests[key](v)));
}

/** A broad rule (a room, a kind of device) leaves out what Home Assistant itself keeps in the background. */
const isBroad = (rule) => !["label", "integration", "device_class", "match", "entity"].some((key) => many(rule[key]).length);

const KEEP_MS = 5000;
let kept = { entities: null, found: new Map() };

/** Every entity the rules find, in id order. Looking through a big house takes a moment, so an answer is kept for a few seconds. */
export function find(hass, include, exclude = []) {
  const wanted = items(include);
  const unwanted = items(exclude);
  if (!wanted.length || !hass?.states) return [];
  // what something is or where it stands can wait a few seconds; a rule about its state can't
  if ([...wanted, ...unwanted].some((rule) => many(rule.state).length)) return look(hass, wanted, unwanted);
  if (kept.entities !== hass.entities) kept = { entities: hass.entities, found: new Map() };
  const key = JSON.stringify([wanted, unwanted]);
  const hit = kept.found.get(key);
  if (hit && Date.now() - hit.at < KEEP_MS) return hit.ids;
  const ids = look(hass, wanted, unwanted);
  kept.found.set(key, { at: Date.now(), ids });
  return ids;
}

function look(hass, wanted, unwanted) {
  return Object.keys(hass.states)
    .filter((id) => {
      const entry = hass.entities?.[id];
      if (entry?.hidden) return false;
      return wanted.some((rule) => !(isBroad(rule) && entry?.entity_category) && ruleFits(hass, id, rule));
    })
    .filter((id) => !unwanted.some((rule) => ruleFits(hass, id, rule)))
    .sort();
}

/** A card's list: what's written, then what the rules add (`{entity, name?, ...}`). */
export function listed(hass, config, key = "entities") {
  const fixed = items(config?.[key]);
  const have = new Set(fixed.map((item) => item.entity));
  const found = find(hass, config?.include, config?.exclude).filter((id) => !have.has(id));
  return [...fixed, ...found.map((entity) => ({ entity, found: true }))];
}

/** Put away (it carries the label) and silent right now: its place stays empty until it comes back. */
export function isAway(hass, id, label = "parked") {
  const state = hass?.states?.[id]?.state;
  return (state === undefined || state === "unavailable" || state === "unknown") && Boolean(hass?.entities?.[id]?.labels?.includes(label));
}

export const humanize = (id) => {
  const text = String(id ?? "")
    .split(".")
    .pop()
    .replace(/_+/g, " ")
    .trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
};
export const nameOf = (hass, id, given) => given || hass?.states?.[id]?.attributes?.friendly_name || humanize(id);

/** Control Room's own sensor: silent while Home Assistant starts, so its history tells when that was. */
export const ownSensor = (hass) => Object.values(hass?.entities ?? {}).find((entry) => entry.platform === "control_room" && entry.entity_id.startsWith("sensor."))?.entity_id ?? null;

/** When Home Assistant started (ms), from that history ([{t, s}]). */
export const startsOf = (past = []) => past.filter(({ s }) => s === "unavailable" || s === "unknown").map(({ t }) => t);

/** "Kitchen Island light" in the kitchen is "Island light". */
export function shortName(name, ...prefixes) {
  let out = String(name ?? "");
  for (const prefix of prefixes) {
    const lead = String(prefix ?? "").trim();
    if (lead && out.length > lead.length + 1 && out.toLowerCase().startsWith(`${lead.toLowerCase()} `)) out = out.slice(lead.length + 1);
  }
  return out.charAt(0).toUpperCase() + out.slice(1);
}

/** A person's first name from their login ("you" for whoever is looking), or "". */
export function personOf(hass, userId) {
  if (!userId) return "";
  if (userId === hass.user?.id) return "you";
  const person = Object.values(hass.states ?? {}).find((s) => s.entity_id.startsWith("person.") && s.attributes.user_id === userId);
  return person ? String(person.attributes.friendly_name).split(" ")[0] : "";
}

/** Who changed it last: "you", "Sam", "an automation", or "" (by hand, or on its own). */
export function whoChanged(hass, state) {
  const context = state?.context;
  if (!context || typeof context !== "object") return "";
  if (context.user_id) return personOf(hass, context.user_id);
  return context.parent_id ? "an automation" : "";
}
export const changedAt = (state) => (state?.last_changed ? Date.parse(state.last_changed) : NaN);

/**
 * Since when it has been as it is now, by its history ([{t, s}], oldest first). Home Assistant's own "last changed"
 * starts over whenever it restarts; a gap in the reports between two equal states doesn't count as a change here.
 */
export function heldSince(past, value, changed) {
  const gone = (s) => s === "unavailable" || s === "unknown";
  let from = changed;
  for (let i = (past?.length ?? 0) - 1; i >= 0; i -= 1) {
    if (gone(value)) {
      if (!gone(past[i].s)) break;
      from = Number.isFinite(from) ? Math.min(from, past[i].t) : past[i].t;
      continue;
    }
    if (gone(past[i].s)) continue;
    if (past[i].s !== value) break;
    from = Number.isFinite(from) ? Math.min(from, past[i].t) : past[i].t;
  }
  return from;
}
