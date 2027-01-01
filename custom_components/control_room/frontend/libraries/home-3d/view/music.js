// The speakers of the home, read from Music Assistant's players in Home Assistant. No DOM here.
const OUT = new Set(["unavailable", "unknown"]);
const BUSY = new Set(["playing", "buffering"]);
const CAN = { pause: 1, seek: 2, volume: 4, mute: 8, previous: 16, next: 32, play: 16384, shuffle: 32768, repeat: 262144, group: 524288 };
const PAUSED_MS = 10 * 60000;

/** What a speaker is called without what Home Assistant adds to tell two entries of it apart: "Kitchen (MA 2)" is "kitchen". */
export const plain = (name) => name.toLowerCase().replace(/\([^)]*\)/g, " ").replace(/[^a-z0-9 ]+/g, "").replace(/\s+/g, " ").trim();
const clean = (name) => name.replace(/\s*\((MA|offline|old|[\s,\d])*\)\s*$/i, "").trim() || name;

/** `music` in the card's configuration, checked: {players, bar} or null for none. */
export function readMusic(raw) {
  if (raw === false) return null;
  const m = raw === undefined || raw === null || raw === true ? {} : raw;
  if (typeof m !== "object" || Array.isArray(m)) throw new Error("music: must be a list of settings, or false");
  const players = m.players ?? null;
  if (players && (!Array.isArray(players) || players.some((p) => !/^media_player\.[a-z0-9_]+$/.test(p?.entity ?? p)))) throw new Error("music: players must be a list of media players");
  return { bar: m.bar !== false, players: players?.map((p) => (typeof p === "string" ? { entity: p } : p)) ?? null };
}

/**
 * One entry for every real speaker: {entity, name, area, on, paused, title, artist, album, picture, volume, muted, can, ...}.
 * A speaker that Music Assistant reaches in two ways is in Home Assistant twice; the one that plays, or can do most, stands for it.
 */
export function readPlayers(hass, music) {
  if (!music || !hass) return [];
  const { states, entities = {}, devices = {}, areas = {} } = hass;
  const list = music.players ?? Object.keys(states).filter((id) => id.startsWith("media_player.") && entities[id]?.platform === "music_assistant" && !entities[id].hidden).map((entity) => ({ entity, found: true }));
  const best = new Map();
  for (const { entity, name, found } of list) {
    const s = states[entity];
    if (!s || (found && OUT.has(s.state))) continue;
    const a = s.attributes ?? {};
    const f = Number(a.supported_features ?? 0);
    if (found && !(f & CAN.play)) continue; // a screen that only shows things
    const said = a.friendly_name ?? entity;
    const area = entities[entity]?.area_id ?? devices[entities[entity]?.device_id]?.area_id ?? null;
    const p = {
      entity,
      name: name ?? clean(said),
      plain: plain(said),
      area: areas[area]?.name ?? "",
      areaId: area,
      missing: OUT.has(s.state),
      on: BUSY.has(s.state),
      paused: s.state === "paused",
      since: Date.parse(s.last_changed) || 0,
      title: a.media_title ?? "",
      artist: a.media_artist ?? "",
      album: a.media_album_name ?? "",
      picture: a.entity_picture ?? null,
      volume: typeof a.volume_level === "number" ? Math.round(a.volume_level * 100) : null,
      muted: Boolean(a.is_volume_muted),
      long: Number(a.media_duration) || 0,
      at: Number(a.media_position) || 0,
      atTime: Date.parse(a.media_position_updated_at) || 0,
      shuffle: Boolean(a.shuffle),
      repeat: a.repeat ?? "off",
      group: a.mass_player_type === "group",
      with: (a.group_members ?? []).filter((id) => id !== entity),
      can: Object.fromEntries(Object.entries(CAN).map(([k, bit]) => [k, Boolean(f & bit)])),
    };
    const key = found ? plain(said) : entity;
    const worth = (x) => (x.on && x.title ? 8 : 0) + (x.can.group ? 4 : 0) + (x.volume !== null ? 2 : 0) + (x.on ? 1 : 0);
    const had = best.get(key);
    if (!had || worth(p) > worth(had)) best.set(key, p);
  }
  const out = [...best.values()];
  return music.players ? out : out.sort((a, b) => a.group - b.group || a.name.localeCompare(b.name));
}

/** The one to show along the bottom: what plays, else what was paused a moment ago. `chosen`: the one picked by hand. */
export function playing(players, chosen, now = Date.now()) {
  const live = players.filter((p) => p.on || (p.paused && now - p.since < PAUSED_MS));
  return live.find((p) => p.entity === chosen) ?? live.filter((p) => p.on).sort((a, b) => b.since - a.since)[0] ?? live[0] ?? null;
}

/** How far it is, in seconds. */
export const reached = (p, now = Date.now()) => Math.max(0, Math.min(p.long || Infinity, p.at + (p.on && p.atTime ? (now - p.atTime) / 1000 : 0)));
export const clock = (s) => `${s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}` : Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/** What Music Assistant found, in one list: [{uri, type, name, by, image}]. */
export function foundMusic(answer, most = 24) {
  const r = answer?.response ?? answer ?? {};
  const groups = [["artists", "Artist"], ["albums", "Album"], ["tracks", "Song"], ["playlists", "Playlist"], ["radio", "Radio"], ["audiobooks", "Audiobook"], ["podcasts", "Podcast"]];
  const all = groups.map(([key, kind]) => (r[key] ?? []).map((x) => item(x, kind)));
  if (Array.isArray(r.items)) all.push(r.items.map((x) => item(x, "")));
  const out = [];
  for (let i = 0; out.length < most && all.some((l) => i < l.length); i++) for (const l of all) if (l[i] && out.length < most) out.push(l[i]); // the best of each kind first
  return out;
}
const item = (x, kind) => ({ uri: x.uri, type: x.media_type, name: x.name, by: [kind, x.artists?.map((a) => a.name).join(", ")].filter(Boolean).join(", "), image: x.image ?? null });

export const REPEATS = { off: "all", all: "one", one: "off" };
