// A line of facts: "248 V · 2.4 kW · 3 lights on". Each fact is an entity, or a count of what fits a rule.
//
//   { entity: sensor.house_power }                    its state
//   { entity: sensor.loop, name: "loop" }             "loop 109 °F"
//   { domain: light, state: "on", name: "lights on" } how many there are: "8 lights on"
//   { label: reminders, state: "0", name: "due" }     "1 due"
// A count of nothing says nothing, unless `zero` gives words for it ("nothing due").

import { ago, isOffline, isTime, stateText } from "../kit/format.js";
import { find } from "../kit/entities.js";

const RULES = ["domain", "area", "floor", "label", "integration", "device_class", "match"];

/** {text, entity} of each fact worth saying. `read` is the card's own way to read an entity (so it follows it). */
export function facts(hass, list = [], read = (id) => hass.states[id]) {
  return (Array.isArray(list) ? list : [list])
    .map((raw) => (typeof raw === "string" ? { entity: raw } : raw))
    .map((fact) => {
      if (fact?.entity) {
        const state = read(fact.entity);
        if (!state) return null;
        const said = isOffline(state) ? "not reporting" : isTime(state) && Date.parse(state.state) < Date.now() ? ago(Date.parse(state.state)) : stateText(hass, state);
        return { entity: fact.entity, text: `${fact.name ? `${fact.name} ` : ""}${fact.name ? lower(said) : said}` };
      }
      if (!fact || !RULES.some((key) => fact[key])) return null;
      const rule = Object.fromEntries(RULES.filter((key) => fact[key]).map((key) => [key, fact[key]]));
      const wanted = fact.state === undefined ? null : [].concat(fact.state).map(String);
      const n = find(hass, [rule], fact.exclude).filter((id) => {
        const state = read(id);
        return wanted ? wanted.includes(state?.state) : !isOffline(state);
      }).length;
      if (!n) return fact.zero ? { entity: null, text: fact.zero } : null;
      return { entity: null, text: `${n} ${n === 1 ? single(fact.name ?? "on") : (fact.name ?? "on")}` };
    })
    .filter(Boolean);
}

/** "1 light on", though it's written for many ("lights on"). */
const single = (words) => words.replace(/^(light|lamp|door|window|lock|fan|plug|update|device|phone|sensor|alarm|function|room|job|chore|item|person|switch|battery)(s|es)\b/i, "$1").replace(/^batteries\b/, "battery").replace(/^people\b/, "person");

/** "Ready" after a name reads "ready"; "248 V" and "OK" stay as they are. */
const lower = (text) => (/^[A-Z][a-z]/.test(text) ? text.charAt(0).toLowerCase() + text.slice(1) : text);
