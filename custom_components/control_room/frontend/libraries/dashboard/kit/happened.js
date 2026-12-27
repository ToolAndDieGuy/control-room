// What a change of state is called: "opened", "unlocked", "turned on", "came home", "ran". Pure.

import { domainOf } from "./entities.js";
import { stateText } from "./format.js";

const DOORS = new Set(["door", "garage_door", "window", "opening", "garage", "gate", "blind", "shade", "curtain", "shutter"]);
const ON_OFF = new Set(["light", "switch", "fan", "input_boolean", "automation", "siren", "humidifier", "remote", "group"]);
const SEEN = { motion: ["saw motion", "went quiet"], occupancy: ["noticed someone", "went quiet"], presence: ["noticed someone", "went quiet"], running: ["started", "stopped"], problem: ["reported a problem", "is fine again"], connectivity: ["connected", "lost its connection"], moisture: ["got wet", "is dry again"], smoke: ["smells smoke", "is clear again"] };

/** state: the entity as it is now (for its kind and unit); value: what it changed to; said: Home Assistant's own words for it. */
export function happened(hass, state, value, said = "") {
  const id = state?.entity_id ?? "";
  const domain = domainOf(id);
  const kind = state?.attributes?.device_class;
  if (value === "unavailable") return "stopped reporting";
  if (value === "unknown") return "says nothing";
  if (domain === "automation" && (said || value === null)) return "ran";
  if (domain === "script") return value === "off" ? "finished" : "ran";
  if (domain === "scene") return "was set";
  if (domain === "button" || domain === "input_button") return "was pressed";
  if (domain === "event") {
    // its state is only the time; what it was is known for the last one
    const type = value === state?.state ? state.attributes?.event_type : null;
    const words = type ? (hass?.formatEntityAttributeValue?.(state, "event_type") ?? String(type).replace(/_/g, " ")) : "";
    return words.toLowerCase() || ({ doorbell: "rang", button: "was pressed", motion: "saw motion" }[kind] ?? "happened");
  }
  if (domain === "person" || domain === "device_tracker") return value === "home" ? "came home" : value === "not_home" ? "left" : `arrived at ${value}`;
  if (domain === "cover" || domain === "valve" || DOORS.has(kind)) {
    const word = { open: "opened", on: "opened", closed: "closed", off: "closed", opening: "is opening", closing: "is closing" }[value];
    if (word) return word;
  }
  if (domain === "lock") return { locked: "locked", unlocked: "unlocked", jammed: "jammed", locking: "is locking", unlocking: "is unlocking" }[value] ?? value;
  if (domain === "binary_sensor" && SEEN[kind]) return SEEN[kind][value === "on" ? 0 : 1];
  if (domain === "media_player") return { playing: "started playing", paused: "was paused", idle: "stopped playing", standby: "went to standby", on: "turned on", off: "turned off" }[value] ?? value;
  if (domain === "climate" || domain === "water_heater") return value === "off" ? "turned off" : `set to ${(state ? stateText(hass, { ...state, state: value }) : String(value)).toLowerCase()}`;
  if (domain === "vacuum" || domain === "lawn_mower") {
    const word = { cleaning: "started cleaning", mowing: "started mowing", docked: "docked", returning: "is going back", paused: "was paused", idle: "stopped", error: "got stuck" }[value];
    if (word) return word;
  }
  if (ON_OFF.has(domain) && (value === "on" || value === "off")) return `turned ${value}`;
  if (value === null || value === undefined) return said || "changed";
  const text = state ? stateText(hass, { ...state, state: value }) : String(value);
  return /^[A-Z][a-z]/.test(text) ? text.charAt(0).toLowerCase() + text.slice(1) : text;
}

/** The two words for a thing that goes back and forth: "opened and closed", "came and went". */
export const backAndForth = (hass, state) => {
  const domain = domainOf(state?.entity_id);
  const kind = state?.attributes?.device_class;
  if (domain === "cover" || DOORS.has(kind)) return "opened and closed";
  if (domain === "lock") return "unlocked and locked";
  if (domain === "person" || domain === "device_tracker") return "came and went";
  return "went on and off";
};
