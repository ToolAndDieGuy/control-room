// Devices: what each entity is, what its state means, and where it goes. No DOM here.
import { ICONS } from "./icons.js";
import { findOpening, middle, roomAt, spread } from "./plan.js";

// Most useful first. `layer` is the tab a device shows under.
export const LAYERS = [
  { id: "lights", name: "Home", icon: "light" },
  { id: "climate", name: "Temperature", icon: "temperature" },
  { id: "security", name: "Security", icon: "lock" },
  { id: "power", name: "Power", icon: "power" },
  { id: "more", name: "Equipment", icon: "machine" },
];

const KIND_LAYER = {
  light: "lights",
  lock: "security",
  door: "security",
  window: "security",
  garage: "security",
  climate: "climate",
  temperature: "climate",
  motion: "security",
  leak: "security",
  smoke: "security",
  camera: "security",
  machine: "more",
  media: "more",
  fan: "more",
  cover: "more",
  power: "power",
  switch: "more",
  sensor: "more",
};
export const KINDS = Object.keys(KIND_LAYER);
export const layerOf = (kind) => KIND_LAYER[kind] ?? "more";
/** The other entities a device is read from: a machine's thermometer, a plug, a lamp's power reading. */
export const PARTS = ["watts", "temperature", "plug", "alarm", "part_of", "battery", "fan"];
/** Every entity whose change can change the picture. */
export const entitiesOf = (d) => [d.entity, ...PARTS.map((k) => d[k])].filter((id) => typeof id === "string");
/** Does it show in this view? What has a power reading is also in the power view. */
export const inLayer = (d, layer) => layerOf(d.kind) === layer || (layer === "power" && Boolean(d.watts));

const WORKED = new Set(["light", "switch", "fan", "lock", "cover", "valve", "climate", "media_player", "vacuum", "lawn_mower", "humidifier", "water_heater", "siren", "input_boolean", "scene", "script", "automation", "button", "input_button", "number", "input_number", "select", "input_select", "remote"]);
/** Can it be told to do something? Only then it has a dot in the picture. `dot` on the device says otherwise. */
export const worked = (d) => d.dot ?? (WORKED.has(d.entity.split(".")[0]) || Boolean(d.fan));

const BINARY = {
  door: "door",
  opening: "door",
  garage_door: "garage",
  window: "window",
  motion: "motion",
  occupancy: "motion",
  presence: "motion",
  moisture: "leak",
  smoke: "smoke",
  gas: "smoke",
  carbon_monoxide: "smoke",
};
const LIGHT_SWITCH = /(^|_)(lights?|lamps?|sconces?|christmas)(_|$)/;

/** What kind of device an entity is, or null when the model has no use for it. */
export function kindOf(entityId, attributes = {}) {
  const [domain, name] = entityId.split(".");
  const cls = attributes.device_class;
  switch (domain) {
    case "light":
    case "lock":
    case "climate":
    case "camera":
    case "fan":
      return domain;
    case "media_player":
      return "media";
    case "cover":
      return cls === "garage" || cls === "gate" ? "garage" : cls === "door" ? "door" : cls === "window" ? "window" : "cover";
    case "binary_sensor":
      return BINARY[cls] ?? null;
    case "sensor":
      return cls === "temperature" ? "temperature" : null; // power readings are listed by hand: circuits and plugs overlap
    case "switch":
      return LIGHT_SWITCH.test(name) ? "light" : null; // a guess from its name: a relay or plug that feeds a light
    default:
      return null;
  }
}

export function readDevices(raw, plan) {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new Error("devices: must be a list");
  const seen = new Set();
  return raw.map((d, i) => {
    if (!d?.entity || !/^[a-z_]+\.[a-z0-9_]+$/.test(d.entity)) throw new Error(`devices: entry ${i + 1} needs an entity`);
    if (d.icon && !ICONS[d.icon]) throw new Error(`devices: ${d.entity}: there is no symbol ${d.icon}`);
    if (d.tap && !["toggle", "ask", "menu"].includes(d.tap)) throw new Error(`devices: ${d.entity}: tap must be toggle, ask or menu`);
    if (seen.has(d.entity)) throw new Error(`devices: ${d.entity} is listed twice`);
    seen.add(d.entity);
    if (d.kind && !KIND_LAYER[d.kind]) throw new Error(`devices: ${d.entity}: kind must be one of ${KINDS.join(", ")}`);
    if (d.opening && !findOpening(plan, d.opening)) throw new Error(`devices: ${d.entity}: the plan has no opening ${d.opening}`);
    for (const k of PARTS) if (d[k] !== undefined && !/^[a-z_]+\.[a-z0-9_]+$/.test(d[k])) throw new Error(`devices: ${d.entity}: ${k} must be an entity`);
    if (d.level && !plan.levels.some((l) => l.id === d.level)) throw new Error(`devices: ${d.entity}: the plan has no level ${d.level}`);
    if (d.at && (!Array.isArray(d.at) || d.at.length < 2 || !d.at.every(Number.isFinite)))
      throw new Error(`devices: ${d.entity}: at must be [x, y] or [x, y, height] in feet`);
    if (d.room && !plan.levels.some((l) => l.rooms.some((r) => r.id === d.room))) throw new Error(`devices: ${d.entity}: the plan has no room ${d.room}`);
    return { ...d };
  });
}

const HEIGHT = { machine: 3, power: 3, light: 7.5, motion: 7, camera: 8, smoke: 8, leak: 0.3, climate: 5, temperature: 5, lock: 3.5 };
const plain = (text) => String(text ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "");

/**
 * Every device with its place: the listed ones where the list says, and with `auto` the rest of Home Assistant's,
 * by their area. Returns {placed, unplaced}.
 */
export function placeDevices(plan, listed, hass, { auto = true, hide = [] } = {}) {
  const rooms = plan.levels.flatMap((l) => l.rooms.map((r) => ({ level: l, room: r })));
  const states = hass?.states ?? {};
  const byRoom = new Map(); // room id -> devices waiting for a spot
  const placed = [];
  const unplaced = [];
  const wait = (hit, device) => byRoom.set(hit.room.id, [...(byRoom.get(hit.room.id) ?? []), { hit, device }]);

  const areaOf = (id) => {
    const entry = hass?.entities?.[id];
    return entry?.area_id ?? hass?.devices?.[entry?.device_id]?.area_id ?? null;
  };
  const roomForArea = (area) => {
    if (!area) return null;
    const name = hass?.areas?.[area]?.name;
    return (
      rooms.find((x) => x.room.area === area) ??
      rooms.find((x) => !x.room.area && [plain(x.room.id), plain(x.room.name)].some((k) => k === plain(area) || k === plain(name))) ??
      null
    );
  };

  const joined = new Set(listed.map((d) => d.fan).filter(Boolean)); // fans that share a fixture with a light
  for (const d of listed) {
    if (joined.has(d.entity)) continue;
    const device = { ...d, kind: d.kind ?? kindOf(d.entity, states[d.entity]?.attributes) ?? "sensor" };
    const opening = d.opening ? findOpening(plan, d.opening) : null;
    if (opening && !d.at) {
      const { level, at, d: dir } = opening;
      // The indoor room beside the opening; a door between two rooms goes to the first of them.
      const beside = [1, -1].map((s) => roomAt(level, [at[0] - dir[1] * s, at[1] + dir[0] * s])).filter(Boolean);
      const room = beside.find((r) => !r.outdoor) ?? beside[0] ?? null;
      placed.push({ ...device, level: level.id, room: d.room ?? room?.id ?? null, at: [at[0], at[1], device.kind === "lock" ? 3.5 : 4] });
      continue;
    }
    const hit = d.room ? rooms.find((x) => x.room.id === d.room) : null;
    if (d.at) {
      const level = plan.levels.find((l) => l.id === d.level) ?? hit?.level ?? plan.levels.find((l) => roomAt(l, d.at)) ?? plan.levels[0];
      const room = hit?.room ?? roomAt(level, d.at);
      placed.push({ ...device, level: level.id, room: room?.id ?? null, at: [d.at[0], d.at[1], d.at[2] ?? HEIGHT[device.kind] ?? 3], ...(d.also && { also: d.also.map((p) => [p[0], p[1], p[2] ?? d.at[2] ?? HEIGHT[device.kind] ?? 3]) }) });
      continue;
    }
    const target = hit ?? roomForArea(areaOf(d.entity));
    if (target) wait(target, device);
    else unplaced.push(device);
  }

  if (auto) {
    // A freezer's own thermometer says nothing about the room it stands in.
    const known = new Set([...listed.flatMap(entitiesOf), ...hide]);
    for (const id of Object.keys(states).sort()) {
      if (known.has(id)) continue;
      const entry = hass.entities?.[id];
      if (entry?.hidden || entry?.entity_category) continue;
      const attributes = states[id].attributes ?? {};
      if (Array.isArray(attributes.entity_id)) continue; // a group: its members are here already
      const kind = kindOf(id, attributes);
      if (!kind) continue;
      const target = roomForArea(areaOf(id));
      if (target) wait(target, { entity: id, kind, auto: true });
      else unplaced.push({ entity: id, kind, auto: true });
    }
  }

  for (const list of byRoom.values()) {
    const { level, room } = list[0].hit;
    const taken = placed.filter((p) => p.room === room.id).length;
    const spots = taken + list.length === 1 ? [middle(room)] : spread(room, list.length);
    list.forEach(({ device }, i) => placed.push({ ...device, level: level.id, room: room.id, at: [...spots[i], HEIGHT[device.kind] ?? 3] }));
  }
  // The fan of a fixture with a light is a device like any other, but for its symbol: that is the light's (`joined`).
  for (const d of [...placed]) if (d.fan) placed.push({ entity: d.fan, kind: "fan", joined: d.entity, level: d.level, room: d.room, at: [d.at[0], d.at[1], d.at[2]] });
  const rank = (d) => KINDS.indexOf(d.kind);
  placed.sort((a, b) => rank(a) - rank(b));
  unplaced.sort((a, b) => rank(a) - rank(b));
  return { placed, unplaced };
}

const OPEN_WORDS = { on: "Open", off: "Closed" };
const KIND_ICON = { machine: "machine", sensor: "sensor", power: "power", switch: "switch", camera: "camera", media: "media", fan: "fan", cover: "cover", climate: "climate", temperature: "temperature", motion: "motion", smoke: "smoke" };

const STUCK_HOURS = 12;
const OFFLINE = new Set(["unavailable", "unknown", ""]);

/** A power reading in watts, or null. */
export function wattsOf(state) {
  if (!state || OFFLINE.has(state.state)) return null;
  const n = Number(state.state);
  if (!Number.isFinite(n)) return null;
  return n * ({ kW: 1000, MW: 1e6, mW: 0.001 }[state.attributes?.unit_of_measurement] ?? 1);
}
export const wattText = (w) => (w >= 10000 ? `${(w / 1000).toFixed(1)} kW` : w >= 1000 ? `${(w / 1000).toFixed(2)} kW` : `${Math.round(w)} W`);

const RESTING = new Set(["off", "idle", "standby", "ready", "none", "closed", "stopped", "readytorun"]);

/** Whether a machine runs: a power reading above `runs_above`, one of its `running` words, or simply "on". */
function machineRuns(device, state) {
  const s = state.state;
  if (Array.isArray(device.running)) return device.running.map((w) => String(w).toLowerCase()).includes(s.toLowerCase());
  if (s.trim() !== "" && Number.isFinite(Number(s))) return Number(s) > (Number(device.runs_above) || 5);
  return !RESTING.has(s.toLowerCase());
}

// What kind of lamp it is, as far as its name tells. First match wins.
const LAMPS = [
  [/chandelier/, "chandelier"], [/\btree\b/, "tree"], [/christmas|string|fairy|twinkle/, "string"], [/\bfan\b/, "fanLight"], [/vanity|mirror/, "vanity"],
  [/book ?(shelf|case)|shelf|cabinet|strip|\bled\b|cove|\btoe/, "strip"], [/flood|spotlights?|\byard\b|security light/, "flood"], [/pendant|island/, "pendant"], [/recess|\bcans?\b|down ?light|\bsink\b/, "recessed"],
  [/track/, "track"], [/sconce/, "sconce"], [/post light|lamp ?post|path/, "postLamp"], [/porch|deck|patio|driveway|outdoor|outside|coach|front door/, "outdoor"],
  [/floor lamp/, "floorLamp"], [/desk|reading/, "deskLamp"], [/tube|fluorescent|shop light/, "tube"], [/basement|attic|coop|shed|crawl|bulb/, "light"], [/\blamps?\b/, "lamp"],
  [/ceiling|main|overhead|closet|landing|hall|foyer|entry|bath|laundry|garage|kitchen|dining/, "ceilingLight"],
];
/** The symbol for a light: its fixture's, or a plain bulb when nothing tells. */
export function lightSymbol(device, name = "") {
  if (device.fan) return "fanLight";
  const words = `${name} ${name ? "" : device.entity.split(".")[1]}`.toLowerCase().replace(/[_-]+/g, " ");
  return LAMPS.find(([re]) => re.test(words))?.[1] ?? "light";
}

/** A device's state in plain terms: {on, level, text, icon, missing, name, ...}. level is normal/advisory/warning/alarm. */
export function readState(device, hass, now = Date.now()) {
  const out = readKind(device, hass, now);
  if (device.kind === "light") {
    const sign = lightSymbol(device, out.name);
    if (sign !== "light") out.icon = sign; // a plain bulb is drawn filled or hollow
    if (device.fan) {
      const fan = readKind({ entity: device.fan, kind: "fan" }, hass, now);
      out.fan = { on: fan.on, text: fan.text, missing: fan.missing };
      out.text += `, fan ${fan.text === "Off" || fan.text === "On" ? fan.text.toLowerCase() : fan.text}`;
    }
  }
  if (device.icon) out.icon = device.icon; // a symbol of the person's own choice
  return out;
}

function readKind(device, hass, now) {
  const state = hass?.states?.[device.entity];
  const a = state?.attributes ?? {};
  const s = state?.state;
  const name = device.name ?? a.friendly_name ?? device.entity;
  const out = { name, state: s, on: false, level: "normal", text: s ?? "", icon: KIND_ICON[device.kind] ?? "sensor", missing: false };
  if (!state || s === "unavailable" || s === "unknown") {
    out.missing = true;
    out.text = !state ? "Not found" : s === "unavailable" ? "Unavailable" : "Unknown";
    if (device.kind === "light") out.icon = "lightOff";
    else if (device.kind === "lock") out.icon = "lock";
    else if (["door", "window", "garage"].includes(device.kind)) out.icon = device.kind;
    else if (device.kind === "leak") out.icon = "leakOk";
    return out;
  }
  const watts = device.kind === "power" ? state : device.watts ? hass.states[device.watts] : null;
  if (watts) out.watts = wattsOf(watts);
  const unit = a.unit_of_measurement ? ` ${a.unit_of_measurement}` : "";
  switch (device.kind) {
    case "light": {
      out.on = s === "on";
      out.icon = out.on ? "light" : "lightOff";
      out.dimmable = device.entity.startsWith("light.") && (a.supported_color_modes ?? []).some((m) => m !== "onoff");
      out.brightness = out.on ? (a.brightness ?? 255) / 255 : 0;
      out.color = lightColor(a);
      out.text = !out.on ? "Off" : out.dimmable ? `${Math.max(1, Math.round(out.brightness * 100))}%` : "On";
      break;
    }
    case "lock":
      out.on = s !== "locked";
      out.icon = out.on ? "unlock" : "lock";
      out.level = s === "jammed" ? "alarm" : out.on ? "advisory" : "normal";
      out.text = { locked: "Locked", unlocked: "Unlocked", locking: "Locking", unlocking: "Unlocking", jammed: "Jammed", open: "Open", opening: "Opening" }[s] ?? s;
      break;
    case "door":
    case "window":
    case "garage": {
      const cover = device.entity.startsWith("cover.");
      out.on = cover ? s !== "closed" : s === "on";
      out.icon = out.on ? `${device.kind}Open` : device.kind;
      out.level = out.on ? "advisory" : "normal";
      out.text = cover ? s[0].toUpperCase() + s.slice(1) : (OPEN_WORDS[s] ?? s);
      out.position = cover ? (a.current_position ?? (s === "closed" ? 0 : 100)) / 100 : out.on ? 1 : 0;
      out.movable = cover;
      break;
    }
    case "climate":
      out.on = s !== "off";
      out.value = a.current_temperature;
      out.target = a.temperature;
      out.unit = hass?.config?.unit_system?.temperature ?? "°F";
      out.text = [out.value !== undefined && out.value !== null ? `${Math.round(out.value)}°` : null, a.hvac_action && a.hvac_action !== "off" ? a.hvac_action : s]
        .filter(Boolean)
        .join(", ");
      break;
    case "temperature":
      out.value = Number(s);
      out.unit = a.unit_of_measurement ?? "°F";
      out.text = `${Math.round(out.value * 10) / 10}°`;
      break;
    case "motion":
      out.on = s === "on";
      out.text = out.on ? "Motion" : "Clear";
      // A sensor that has seen motion for half a day sees nothing any more.
      if (out.on && now - Date.parse(state.last_changed) > STUCK_HOURS * 3600000) {
        out.on = false;
        out.stuck = true;
        out.text = `Motion for ${longFor(now - Date.parse(state.last_changed))}, may be stuck`;
      }
      break;
    case "machine": {
      out.on = machineRuns(device, state);
      out.running = out.on;
      out.text = out.on ? "Running" : "Not running";
      const temp = device.temperature && hass.states[device.temperature];
      const degrees = temp && !OFFLINE.has(temp.state) ? Number(temp.state) : NaN;
      if (Number.isFinite(degrees)) {
        out.degrees = degrees;
        out.text += `, ${Math.round(degrees * 10) / 10}°`;
        if (degrees >= (device.high_alarm ?? Infinity)) out.level = "alarm";
        else if (degrees >= (device.high_warning ?? Infinity)) out.level = "warning";
      }
      const plug = device.plug && hass.states[device.plug];
      if (plug?.state === "off") {
        out.level = out.level === "alarm" ? "alarm" : "warning";
        out.text = `Its plug is off, ${out.text.toLowerCase()}`;
      }
      if (device.alarm && hass.states[device.alarm]?.state === "on") {
        out.level = "alarm";
        out.text = `Its alarm is on, ${out.text.toLowerCase()}`;
      }
      if (Number.isFinite(out.watts) && out.on) out.text += `, ${wattText(out.watts)}`;
      break;
    }
    case "power":
      out.on = (out.watts ?? 0) >= 1;
      out.text = out.watts === null ? "No reading" : wattText(out.watts);
      break;
    case "fan":
      out.on = s === "on";
      out.speed = out.on ? (Number.isFinite(a.percentage) ? a.percentage / 100 : 0.6) : 0;
      out.speeds = Number.isFinite(a.percentage);
      out.backwards = a.direction === "reverse";
      out.text = !out.on ? "Off" : out.speeds ? `${Math.round(a.percentage)}%` : "On";
      break;
    case "leak":
      out.on = s === "on";
      out.icon = out.on ? "leak" : "leakOk";
      out.level = out.on ? "alarm" : "normal";
      out.text = out.on ? "Wet" : "Dry";
      break;
    case "smoke":
      out.on = s === "on";
      out.level = out.on ? "alarm" : "normal";
      out.text = out.on ? "Alarm" : "Clear";
      break;
    case "media":
      out.on = ["playing", "buffering"].includes(s);
      out.text = out.on ? (a.media_title ?? "Playing") : s[0].toUpperCase() + s.slice(1);
      if (typeof a.volume_level === "number") out.volume = a.volume_level;
      break;
    default:
      if (["scene", "script", "button", "input_button"].includes(device.entity.split(".")[0])) {
        out.text = s === "on" ? "Running" : { scene: "Scene", script: "Script" }[device.entity.split(".")[0]] ?? "Button";
        out.on = s === "on";
        break;
      }
      out.on = s === "on" || (device.kind === "cover" && s !== "closed");
      out.text = unit ? `${s}${unit}` : s[0].toUpperCase() + s.slice(1).replace(/_/g, " ");
  }
  return out;
}

const longFor = (ms) => (ms < 48 * 3600000 ? `${Math.round(ms / 3600000)} hours` : `${Math.round(ms / 86400000)} days`);

/** What these use together: their power readings, less what another one of them already counts (`part_of`), as long as that one reports. */
export function roomWatts(devices, readings) {
  let sum = null;
  const by = new Map(devices.map((d) => [d.entity, d]));
  const counted = (d) => {
    const seen = new Set([d.entity]);
    for (let up = by.get(d.part_of); up && !seen.has(up.entity); up = by.get(up.part_of)) {
      if (Number.isFinite(readings.get(up.entity)?.watts)) return true;
      seen.add(up.entity);
    }
    return false;
  };
  for (const d of devices) {
    if (!(d.kind === "power" || d.watts) || counted(d)) continue;
    const w = readings.get(d.entity)?.watts;
    if (Number.isFinite(w)) sum = (sum ?? 0) + w;
  }
  return sum;
}

/** The one reading that stands for a room's temperature, wherever it is shown: the plan's own choice, else its thermostat, else its first thermometer. */
export function roomClimate(room, devices, readings) {
  const here = devices.filter((d) => d.room === room.id && layerOf(d.kind) === "climate" && Number.isFinite(readings.get(d.entity)?.value));
  const best = here.find((d) => d.entity === room.temperature) ?? here.find((d) => d.kind === "climate") ?? here[0];
  return best ? readings.get(best.entity) : null;
}

/** What may be switched together with others. A switch that only sounds like a light by its name, and that nobody listed, may feed anything. */
export const together = (devices) => devices.filter((d) => d.bulk !== false && !(d.auto && d.entity.startsWith("switch.")));

/** A light's colour as [r, g, b] from 0 to 1: its own when it has one, else from its colour temperature, else warm white. */
export function lightColor(a) {
  if (["hs", "rgb", "rgbw", "rgbww", "xy"].includes(a.color_mode) && Array.isArray(a.rgb_color)) return a.rgb_color.map((v) => v / 255);
  const t = Math.max(2000, Math.min(6500, a.color_temp_kelvin ?? 2900));
  const k = (t - 2000) / 4500;
  return [1, 0.66 + 0.3 * Math.sqrt(k), 0.42 + 0.56 * k];
}

/** How far a temperature is outside a comfortable 66 to 76 °F: negative is cold, positive is warm, from -1 to 1. */
export function comfort(value, unit = "°F") {
  if (!Number.isFinite(value)) return 0;
  const f = unit.includes("C") ? (value * 9) / 5 + 32 : value;
  return f < 66 ? Math.max(-1, (f - 66) / 12) : f > 76 ? Math.min(1, (f - 76) / 10) : 0;
}

/** How light it is outside, 0 to 1, from Home Assistant's sun. */
export function daylight(hass) {
  const e = hass?.states?.["sun.sun"]?.attributes?.elevation;
  if (typeof e !== "number") return 0.5;
  const t = Math.max(0, Math.min(1, (e + 6) / 18));
  return t * t * (3 - 2 * t);
}

const WET = { rainy: 0.6, pouring: 1, "lightning-rainy": 0.9, "snowy-rainy": 0.45, hail: 0.7 };
const CLOUD = { clear: 0, sunny: 0, "clear-night": 0, partlycloudy: 0.35, cloudy: 0.8, fog: 0.7, windy: 0.1, "windy-variant": 0.5, exceptional: 0.3 };
const SKY = {
  sunny: "Sunny", "clear-night": "Clear", partlycloudy: "Partly cloudy", cloudy: "Cloudy", fog: "Fog", windy: "Windy", "windy-variant": "Windy, cloudy", rainy: "Rain",
  pouring: "Heavy rain", lightning: "Thunderstorm", "lightning-rainy": "Thunderstorm", snowy: "Snow", "snowy-rainy": "Sleet", hail: "Hail", exceptional: "Unusual weather",
};

/** The weather outside as the picture shows it: {rain, snow, fog, cloud (0 to 1), storm, wind: [x, y] in feet a second, text}. */
export function readWeather(state, north = 0) {
  if (!state || OFFLINE.has(state.state)) return null;
  const s = state.state;
  const a = state.attributes ?? {};
  const wet = WET[s] ?? 0;
  const mph = (Number(a.wind_speed) || 0) * ({ "km/h": 0.621, "m/s": 2.237, kn: 1.151, "ft/s": 0.682 }[a.wind_speed_unit] ?? 1);
  const wind = Math.min(40, mph) * 1.467;
  const from = (((Number(a.wind_bearing) || 0) - north) * Math.PI) / 180;
  return {
    rain: wet,
    snow: s === "snowy" ? 0.8 : s === "snowy-rainy" ? 0.4 : 0,
    fog: s === "fog" ? 1 : 0,
    cloud: Number.isFinite(a.cloud_coverage) ? a.cloud_coverage / 100 : (CLOUD[s] ?? (wet || s.startsWith("snow") || s === "lightning" ? 1 : 0)),
    storm: s.startsWith("lightning"),
    wind: [-Math.sin(from) * wind, Math.cos(from) * wind], // on the plan, whose top points to `north`
    text: SKY[s] ?? s,
    temperature: Number.isFinite(a.temperature) ? Math.round(a.temperature) : null,
  };
}
