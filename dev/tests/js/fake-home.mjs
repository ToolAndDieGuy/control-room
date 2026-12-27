// A little Home Assistant for the unit tests: states and registries from a short list, and services on a coordinator.
import { Coordinator } from "../../../custom_components/control_room/frontend/core/coordinator.js";

const quiet = { error() {}, warn() {}, info() {}, debug() {} };

/** things: { "light.kitchen": { state, attrs, area, device, labels, platform, hidden, category, changed } } */
export function fakeHass(things, { devices = {}, user = { id: "me" } } = {}) {
  const hass = { states: {}, entities: {}, devices: {}, areas: {}, user, locale: { language: "en-US", time_format: "12" }, config: { currency: "USD" } };
  for (const [id, thing] of Object.entries(things)) {
    const { state = "on", attrs = {}, area = null, device = null, labels = [], platform = "test", hidden = false, category = null, changed = "2026-12-26T12:00:00Z", context } = thing;
    hass.states[id] = { entity_id: id, state: String(state), attributes: { friendly_name: attrs.friendly_name, ...attrs }, last_changed: changed, last_updated: changed, context };
    if (platform) hass.entities[id] = { entity_id: id, area_id: area, device_id: device, labels, platform, hidden, entity_category: category };
    if (area) hass.areas[area] = { area_id: area, name: area.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()) };
    if (device && !hass.devices[device]) hass.devices[device] = { id: device, name: device, labels: [], identifiers: [], ...(devices[device] ?? {}) };
  }
  return hass;
}

/**
 * A coordinator with these modules, on a Home Assistant made of functions: { "ha.callWS": (payload) => answer, ... }.
 * Returns { ask, calls }: ask(action, payload) as a caller, and what reached Home Assistant.
 */
export function withServices(modules, ha) {
  const calls = [];
  const c = new Coordinator({ logger: quiet, host: { getHass: () => null, onHass: () => () => {} } });
  const byModule = new Map();
  for (const [name, answer] of Object.entries(ha)) {
    const id = name.split(".")[0];
    if (!byModule.has(id)) byModule.set(id, {});
    byModule.get(id)[name] = async (payload) => {
      calls.push([name, payload]);
      return answer(payload);
    };
  }
  for (const [id, actions] of byModule) c.register({ id, provides: Object.keys(actions), create: () => ({ actions }) });
  for (const module of modules) c.register(module);
  const caller = c.register({ id: "caller", requires: ["*"] });
  return { ask: (action, payload, options) => caller.request(action, payload, options), calls, on: (event, fn) => c.on?.(event, fn) };
}
