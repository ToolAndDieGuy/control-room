// Where one can speak live: the speakers, by room. No DOM here.
import { plain } from "./music.js";

const PLAYS = 512; // a media player that can be given an address to play
const ID = /^media_player\.[a-z0-9_]+$/;

/** `talk` in the card's configuration, checked: {speakers, everywhere, volume}, or null when it is switched off. */
export function readTalk(raw) {
  if (raw === false) return null;
  const t = raw === undefined || raw === null || raw === true ? {} : raw;
  if (typeof t !== "object" || Array.isArray(t)) throw new Error("talk: must be a list of settings, or false");
  const speakers = t.speakers?.map?.((s) => (typeof s === "string" ? { entity: s } : s)) ?? null;
  if (t.speakers && (!speakers || speakers.some((s) => !ID.test(s?.entity ?? "")))) throw new Error("talk: speakers must be a list of media players");
  if (t.everywhere && !ID.test(t.everywhere)) throw new Error("talk: everywhere must be a media player, such as a group of all speakers");
  const volume = t.volume === undefined || t.volume === null || t.volume === "" ? null : Number(t.volume);
  if (volume !== null && !(volume >= 1 && volume <= 100)) throw new Error("talk: volume must be between 1 and 100");
  return { speakers, everywhere: t.everywhere ?? null, covers: Array.isArray(t.covers) ? t.covers : null, volume };
}

/** The places to speak to: [{id, name, speakers: [entity]}], one for each room. Without a list these are the Google Cast speakers. */
export function places(hass, talk) {
  if (!talk || !hass) return [];
  const { states, entities = {}, devices = {}, areas = {} } = hass;
  const list = talk.speakers ?? Object.keys(states).filter((id) => id.startsWith("media_player.") && entities[id]?.platform === "cast" && !entities[id].hidden && id !== talk.everywhere && devices[entities[id].device_id]?.model !== "Google Cast Group").map((entity) => ({ entity }));
  const out = new Map();
  for (const { entity, name } of list) {
    const s = states[entity];
    if (!s || s.state === "unavailable" || !(Number(s.attributes?.supported_features ?? 0) & PLAYS)) continue;
    const area = entities[entity]?.area_id ?? devices[entities[entity]?.device_id]?.area_id;
    const label = name ?? areas[area]?.name ?? s.attributes.friendly_name ?? entity;
    if (!out.has(label)) out.set(label, { id: label, name: label, speakers: [] });
    out.get(label).speakers.push(entity);
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Which speakers a choice comes down to. `chosen`: names of places; none is everywhere. */
export function reach(all, chosen, talk, hass) {
  const group = talk.everywhere && hass.states[talk.everywhere];
  if (!chosen.length && group && group.state !== "unavailable") {
    // A group plays in step; what isn't in it is called by itself.
    const inGroup = new Set(talk.covers ?? []);
    return [talk.everywhere, ...(inGroup.size ? all.flatMap((p) => p.speakers).filter((id) => !inGroup.has(id)) : [])];
  }
  return all.filter((p) => !chosen.length || chosen.includes(p.id)).flatMap((p) => p.speakers);
}

/** What plays there now and has to go on afterwards: the players that are the same speaker, by its name. */
export function interrupted(players, speakers, talk, hass) {
  if (speakers.includes(talk.everywhere)) return players.filter((p) => p.on).map((p) => p.entity);
  const names = new Set(speakers.map((id) => plain(hass.states[id]?.attributes?.friendly_name ?? id)));
  return players.filter((p) => p.on && (speakers.includes(p.entity) || names.has(p.plain))).map((p) => p.entity);
}
