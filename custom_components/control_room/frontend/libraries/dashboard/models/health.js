// What isn't reporting, the way a person thinks of it: one line for a device, not twelve for its entities, and one for
// an integration when everything it brings is gone. Pure.

const GONE = "unavailable";
const has = (thing, label) => Boolean(label && thing?.labels?.includes(label));
const TINY = 3; // this many entities without a device before "all of them" says something about their integration

/**
 * { silent: [group], partly: [group], back: [group] }
 * group: { key, kind: "device" | "entity" | "integration", name, platform, ids, total, watched, area, device, since, inside }
 *   silent   everything of it is gone                 partly   some of it still reports
 *   back     put away (label `away`), yet all of it reports again
 */
export function survey(hass, { away = "parked", watched = null, leaveOut = () => false } = {}) {
  const things = new Map();
  for (const [id, state] of Object.entries(hass?.states ?? {})) {
    const entry = hass.entities?.[id];
    if (entry?.hidden || leaveOut(id)) continue;
    const device = hass.devices?.[entry?.device_id] ?? null;
    const key = device ? `device:${device.id}` : `entity:${id}`;
    let thing = things.get(key);
    if (!thing) {
      thing = {
        key,
        kind: device ? "device" : "entity",
        name: device ? device.name_by_user || device.name : state.attributes?.friendly_name || id,
        platform: entry?.platform ?? null,
        area: hass.areas?.[entry?.area_id ?? device?.area_id]?.name ?? null,
        device: device?.id ?? null,
        watched: has(device, watched),
        put: has(device, away),
        ids: [],
        aside: [],
        total: 0,
        since: 0,
      };
      things.set(key, thing);
    }
    if (has(entry, watched)) thing.watched = true;
    const gone = state.state === GONE;
    if (thing.put || has(entry, away)) {
      thing.aside.push({ id, gone });
      continue;
    }
    thing.total += 1;
    if (!gone) continue;
    thing.ids.push(id);
    thing.since = Math.max(thing.since, Date.parse(state.last_changed) || 0);
  }

  const all = [...things.values()].map((thing) => ({ ...thing, inside: [thing] }));
  const back = all
    .filter(({ aside }) => aside.length && aside.every(({ gone }) => !gone))
    .map(({ aside, ...group }) => ({ ...group, ids: aside.map(({ id }) => id) }));
  const silent = all.filter(({ total, ids }) => total > 0 && ids.length === total);
  const partly = all.filter(({ total, ids }) => ids.length > 0 && ids.length < total);

  // an integration of which nothing is left: that's one problem, not one for each device
  const kin = new Map();
  for (const thing of all) if (thing.platform && thing.total) kin.set(`${thing.kind}|${thing.platform}`, [...(kin.get(`${thing.kind}|${thing.platform}`) ?? []), thing]);
  const joined = [];
  const covered = new Set();
  for (const mine of kin.values()) {
    if (mine.length < (mine[0].kind === "device" ? 2 : TINY) || !mine.every((thing) => thing.ids.length === thing.total)) continue;
    for (const thing of mine) covered.add(thing.key);
    joined.push({
      ...mine[0],
      key: `integration:${mine[0].kind}:${mine[0].platform}`,
      kind: "integration",
      name: mine[0].platform,
      area: null,
      device: null,
      ids: mine.flatMap((thing) => thing.ids),
      total: mine.reduce((sum, thing) => sum + thing.total, 0),
      watched: mine.some((thing) => thing.watched),
      since: Math.max(...mine.map((thing) => thing.since)),
      inside: mine,
    });
  }
  const byWeight = (a, b) => b.watched - a.watched || b.since - a.since || a.name.localeCompare(b.name);
  return {
    silent: [...joined, ...silent.filter(({ key }) => !covered.has(key))].sort(byWeight),
    partly: partly.sort(byWeight),
    back: back.sort(byWeight),
  };
}

/** How many devices an integration has: what reloading it for one of them takes along. */
export const devicesOf = (hass, platform) => {
  const found = new Set();
  for (const entry of Object.values(hass?.entities ?? {})) if (entry.platform === platform && entry.device_id) found.add(entry.device_id);
  return found.size;
};

/** When it was last heard from, from its own past ([{t, s}], oldest first): ms, or null when that's before it starts. */
export function lastHeard(states) {
  for (let i = states.length - 1; i >= 0; i -= 1) {
    if (states[i].s !== GONE && states[i].s !== "unknown") return states[i + 1]?.t ?? null;
  }
  return null;
}

/**
 * When something came back after being gone for a while (at least `least`), or null when it has been here all along or
 * that's longer ago than `news`. Things put away for the season come and go; it's only worth a word for a day or two.
 */
export function cameBack(states, now, { least = 6 * 3600000, news = 2 * 86400000 } = {}) {
  for (let i = states.length - 1; i > 0; i -= 1) {
    if (states[i].s === GONE || states[i - 1].s !== GONE) continue;
    let from = i - 1;
    while (from > 0 && states[from - 1].s === GONE) from -= 1;
    if (states[i].t - states[from].t >= least) return now - states[i].t <= news ? states[i].t : null;
  }
  return null;
}

/** Everything that decides what `survey` says, in one short text: a card only looks closer when it changed. */
export const pulse = (states) => {
  let out = "";
  for (const id in states) if (states[id].state === GONE) out += `${id},`;
  return out;
};
