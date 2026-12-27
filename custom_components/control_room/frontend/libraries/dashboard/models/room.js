// What belongs in a room, found from Home Assistant's own areas, so a device added to the room is on its card at once.

import { areaOf, domainOf, isAway, items, ruleFits } from "../kit/entities.js";
import { isOn } from "../kit/on.js";

const ORDER = ["light", "fan", "switch", "cover", "lock", "climate", "humidifier", "media_player", "vacuum", "siren", "valve"];
const SENSES = ["temperature", "humidity", "carbon_dioxide"];
const WATCHES = new Set(["door", "window", "opening", "garage_door", "motion", "occupancy", "presence"]);

/**
 * {controls: [{entity, ...}], senses: {temperature, humidity, carbon_dioxide}, watches: [entity]}
 * `entities` in the config come first and keep their settings; `hide` leaves some out. TVs and speakers only join by
 * themselves while they play (a room can have six of them, most of them the same one twice).
 */
export function room(hass, config) {
  const own = items(config.entities);
  const hidden = items(config.hide);
  const listed = new Set(own.map((item) => item.entity));
  const mine = Object.keys(hass.states ?? {}).filter((id) => {
    const entry = hass.entities?.[id];
    if (!entry || entry.hidden || entry.entity_category || listed.has(id)) return false;
    const area = areaOf(hass, id);
    if (!area || (area.area_id !== config.area && area.name !== config.area)) return false;
    return !hidden.some((rule) => ruleFits(hass, id, rule));
  });
  const controls = mine
    .filter((id) => ORDER.includes(domainOf(id)))
    .filter((id) => domainOf(id) !== "media_player" || isOn(hass.states[id]))
    .sort((a, b) => ORDER.indexOf(domainOf(a)) - ORDER.indexOf(domainOf(b)) || a.localeCompare(b))
    .map((entity) => ({ entity, found: true }));
  const kind = (id) => hass.states[id]?.attributes?.device_class;
  const senses = {};
  for (const sense of SENSES) {
    const chosen = config[sense];
    senses[sense] = chosen || mine.find((id) => domainOf(id) === "sensor" && kind(id) === sense) || null;
  }
  return {
    controls: [...own, ...controls].filter((item) => !isAway(hass, item.entity)),
    senses,
    watches: mine.filter((id) => domainOf(id) === "binary_sensor" && WATCHES.has(kind(id))),
  };
}
