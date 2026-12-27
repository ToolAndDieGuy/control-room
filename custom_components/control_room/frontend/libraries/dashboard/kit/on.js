// Whether an entity counts as on, open, playing or running (as core/commands.js decides it for the services; a card
// library can't import from there, so the rule is written here once for the pack, and a test holds the two together).

const OFF_STATES = new Set(["off", "standby", "idle", "unavailable", "unknown", "closed", "locked", "docked", "paused", "none", "0", ""]);

export function isOn(state) {
  if (!state) return false;
  const domain = String(state.entity_id).split(".")[0];
  const now = state.state;
  if (now === "unavailable" || now === "unknown") return false;
  if (domain === "media_player") return ["on", "playing", "buffering"].includes(now);
  if (domain === "cover" || domain === "valve") return now !== "closed";
  if (domain === "lock") return now !== "locked";
  if (domain === "climate" || domain === "water_heater") return now !== "off";
  if (domain === "vacuum" || domain === "lawn_mower") return ["cleaning", "returning", "mowing", "on"].includes(now);
  if (domain === "timer") return now === "active";
  if (domain === "person" || domain === "device_tracker") return now === "home";
  // "Standby" is as off as "standby", and so is a reading of 0.0
  return !OFF_STATES.has(String(now).toLowerCase()) && !(String(now).trim() !== "" && Number(now) === 0);
}

const WORKING = new Set(["heating", "cooling", "drying", "fan", "preheating", "defrosting", "humidifying", "dehumidifying"]);
/** Is it doing something right now? A thermostat set to heat but satisfied isn't. */
export function isWorking(state) {
  const action = state?.attributes?.hvac_action ?? state?.attributes?.action;
  return action ? WORKING.has(action) : isOn(state);
}
