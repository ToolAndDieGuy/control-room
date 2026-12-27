// Plain words for what's on a dashboard: a name for every card, where a config path is ("Homestead › Brooder ›
// Air temperature, row 5"), and whether Home Assistant is hiding a card right now. Pure functions on plain data.

import { getAt, parsePath, pathString } from "./util.js";

const TYPE_NAMES = {
  "alarm-panel": "Alarm panel",
  area: "Area",
  button: "Button",
  calendar: "Calendar",
  clock: "Clock",
  conditional: "Conditional card",
  entities: "Entities list",
  entity: "Entity",
  "entity-filter": "Filtered list",
  gauge: "Gauge",
  glance: "Glance",
  grid: "Grid of cards",
  heading: "Heading",
  "history-graph": "History graph",
  "horizontal-stack": "Row of cards",
  humidifier: "Humidifier",
  iframe: "Web page",
  light: "Light",
  logbook: "Logbook",
  map: "Map",
  markdown: "Text",
  "media-control": "Media player",
  picture: "Picture",
  "picture-elements": "Picture with elements",
  "picture-entity": "Picture of an entity",
  "picture-glance": "Picture with controls",
  "plant-status": "Plant",
  sensor: "Sensor",
  "shopping-list": "Shopping list",
  statistic: "Statistic",
  "statistics-graph": "Statistics graph",
  thermostat: "Thermostat",
  tile: "Tile",
  "todo-list": "To-do list",
  "vertical-stack": "Column of cards",
  "weather-forecast": "Weather",
  "custom:auto-entities": "Automatic list",
  "custom:mushroom-template-card": "Mushroom tile",
  "custom:cr-maintenance-card": "Control Room to-do",
  "custom:cr-level-frame": "Level frame",
  "custom:cr-on-now": "On right now",
  "custom:cr-runtime": "When it ran",
  "custom:cr-next": "Coming up",
  "custom:cr-health": "Not reporting",
  "custom:cr-entry": "Doors and locks",
  "custom:cr-recap": "Since you last looked",
  "custom:cr-heading": "Section heading",
  "custom:cr-chain": "Dependency chain",
};

const sentence = (text) => (text ? text.charAt(0).toUpperCase() + text.slice(1) : "");
const clip = (text, n = 60) => {
  const one = String(text ?? "")
    .replace(/\s+/g, " ")
    .trim();
  return one.length > n ? `${one.slice(0, n - 1).trimEnd()}…` : one;
};
const templated = (text) => /\{\{|\{%|\{#/.test(text);

/** "sensor.brooder_air_temperature" -> "Brooder air temperature" (when Home Assistant has no name for it). */
export function humanizeId(entityId) {
  return sentence(
    String(entityId ?? "")
      .split(".")
      .pop()
      .replace(/_+/g, " ")
      .trim(),
  );
}

/** A name lookup over Home Assistant's states: the friendly name, or a readable form of the id. */
export const namer =
  (states = {}) =>
  (entityId) =>
    states?.[entityId]?.attributes?.friendly_name || humanizeId(entityId);

/** A card type in words: "history-graph" -> "History graph", "custom:mushroom-chips-card" -> "Mushroom chips", "custom:cr-alarms" -> "Alarms". */
export function typeName(type) {
  if (typeof type !== "string" || !type) return "Card";
  if (TYPE_NAMES[type]) return TYPE_NAMES[type];
  return (
    sentence(
      type
        .replace(/^custom:(cr-)?/, "")
        .replace(/-card$/, "")
        .replace(/[-_]+/g, " ")
        .trim(),
    ) || "Card"
  );
}

/** The words a person reads in a text with Jinja in it: a heading first, else the first plain words. */
export function plainText(content) {
  const text = String(content ?? "")
    .replace(/\{#[\s\S]*?#\}/g, " ")
    .replace(/\{%[\s\S]*?%\}/g, "\n")
    .replace(/\{\{[\s\S]*?\}\}/g, " … ")
    .replace(/<[^>]+>/g, " ");
  const lines = text
    .split("\n")
    .map((line) => ({
      heading: /^\s*#{1,6}\s/.test(line),
      words: line
        .replace(/[#*_>`|]/g, " ")
        .replace(/\s+/g, " ")
        .trim(),
    }))
    .filter((line) => /[a-z]{2}/i.test(line.words));
  return clip((lines.find((line) => line.heading) ?? lines[0])?.words ?? "");
}

const entityOf = (row) => (typeof row === "string" ? row : typeof row?.entity === "string" ? row.entity : null);

/** A name a person would use for a card. `nameOf` turns an entity id into its name. */
export function cardName(card, nameOf = humanizeId) {
  if (typeof card === "string") return nameOf(card);
  if (!card || typeof card !== "object") return "Card";
  const type = card.type;
  if (type === "heading") return clip(card.heading) || "Heading";
  for (const key of ["title", "name", "primary", "heading"]) {
    if (typeof card[key] === "string" && card[key].trim() && !templated(card[key])) return clip(card[key]);
  }
  if (type === "markdown") return plainText(card.content) || "Text";
  if (typeof card.entity === "string") return clip(nameOf(card.entity));
  if (type === "custom:auto-entities") return card.card ? `Automatic list (${typeName(card.card.type).toLowerCase()})` : "Automatic list";
  if (card.card && typeof card.card === "object") return cardName(card.card, nameOf);
  if (Array.isArray(card.entities) && card.entities.length) {
    const names = card.entities
      .map((row) => (typeof row?.name === "string" ? row.name : entityOf(row) ? nameOf(entityOf(row)) : null))
      .filter(Boolean);
    if (names.length) return clip(names.length > 1 ? `${names[0]} and ${names.length - 1} more` : names[0]);
  }
  if (Array.isArray(card.cards)) return `${typeName(type)} (${card.cards.length})`;
  if (typeof card.area === "string") return humanizeId(card.area);
  return typeName(type);
}

export const viewTitle = (view, index) => String(view?.title || view?.path || `View ${index + 1}`);

/** A section's name: its own title, its heading card's, or that of the first card in it that has one. */
export function sectionTitle(section, index) {
  if (typeof section?.title === "string" && section.title.trim()) return clip(section.title, 50);
  const cards = Array.isArray(section?.cards) ? section.cards : [];
  const said = (card) => (card?.type === "heading" ? card.heading : null);
  const own = (card) => (typeof card?.type === "string" && card.type.startsWith("custom:cr-") ? card.title : null);
  const name = [said(cards[0]), own(cards[0]), ...cards.map(said), ...cards.map(own)].find((text) => typeof text === "string" && text.trim());
  return name ? clip(name, 50) : `Section ${index + 1}`;
}

/** The card a path is in, counting from the top of its section (or the badge). */
export function topCardPath(path) {
  const parts = parsePath(path);
  for (let i = 1; i < parts.length; i += 1) {
    if ((parts[i - 1] === "cards" || parts[i - 1] === "badges") && typeof parts[i] === "number") return pathString(parts.slice(0, i + 1));
  }
  return null;
}

const PARTS = { systems: "part", layers: "layer", steps: "step", columns: "column", buttons: "button", running: "notice", facts: "fact", people: "person", heads_up: "heads-up" };

/** What a path points at inside one of Control Room's own cards: "layer 2", "its temperature". */
function ownDetail(card, rest) {
  if (typeof card?.type !== "string" || !card.type.startsWith("custom:cr-")) return "";
  const at = rest.findIndex((part, i) => PARTS[part] && typeof rest[i + 1] === "number");
  if (at >= 0) return `${PARTS[rest[at]]} ${rest[at + 1] + 1}`;
  return rest.length === 1 && typeof rest[0] === "string" && rest[0] !== "entity" ? `its ${rest[0].replace(/_/g, " ")}` : "";
}

/** Where a config path is, in words. */
export function describePath(config, path, nameOf = humanizeId) {
  const parts = parsePath(path);
  const viewIndex = parts[0] === "views" && typeof parts[1] === "number" ? parts[1] : null;
  const view = viewIndex === null ? null : config?.views?.[viewIndex];
  if (!view)
    return { path: pathString(parts), viewIndex, view: "", section: "", card: "", detail: "", cardPath: null, text: "The dashboard" };
  const sectionIndex = parts[2] === "sections" && typeof parts[3] === "number" ? parts[3] : null;
  const cardPath = topCardPath(parts);
  const value = cardPath ? getAt(config, cardPath) : null;
  const rest = cardPath ? parts.slice(parsePath(cardPath).length) : [];
  let detail = "";
  const row = rest.indexOf("entities");
  if (cardPath && parsePath(cardPath)[2] === "badges") detail = "badge";
  else if (row >= 0 && typeof rest[row + 1] === "number") detail = `row ${rest[row + 1] + 1}`;
  else if (rest.includes("visibility")) detail = "its show and hide rule";
  else if (rest.includes("filter")) detail = "its filter";
  else detail = ownDetail(value, rest);
  const out = {
    path: pathString(parts),
    viewIndex,
    sectionIndex,
    view: viewTitle(view, viewIndex),
    section: sectionIndex === null ? "" : sectionTitle(view.sections?.[sectionIndex], sectionIndex),
    card: value === null || value === undefined ? "" : cardName(value, nameOf),
    detail,
    cardPath,
  };
  const names = [out.view, out.section, out.card].filter((name, i, all) => name && name !== all[i - 1]);
  out.text = `${names.join(" › ")}${detail ? `, ${detail}` : ""}`;
  out.place = [out.view, out.section].filter(Boolean).join(" › ");
  return out;
}

const asList = (value) => (Array.isArray(value) ? value : [value]);

/** Would Home Assistant show something with these visibility conditions? true, false, or null when it can't be told here. */
export function conditionsMet(conditions, { states = {}, userId = null } = {}) {
  if (!Array.isArray(conditions) || !conditions.length) return true;
  const stateOf = (id) => states[id]?.state ?? "unavailable";
  const resolve = (value) => (typeof value === "string" && states[value] ? states[value].state : String(value));
  const one = (c) => {
    if (!c || typeof c !== "object") return null;
    switch (c.condition ?? (c.entity ? "state" : "")) {
      case "state": {
        if (!c.entity || c.attribute) return null;
        const now = stateOf(c.entity);
        if (c.state !== undefined && c.state !== null) return asList(c.state).some((v) => resolve(v) === now);
        if (c.state_not !== undefined && c.state_not !== null) return !asList(c.state_not).some((v) => resolve(v) === now);
        return null;
      }
      case "numeric_state": {
        const now = Number(stateOf(c.entity));
        if (stateOf(c.entity) === "" || !Number.isFinite(now)) return false;
        const limit = (v) => Number(resolve(v));
        return (c.above === undefined || now > limit(c.above)) && (c.below === undefined || now < limit(c.below));
      }
      case "user":
        return userId === null ? null : asList(c.users ?? []).includes(userId);
      case "and":
        return all(c.conditions);
      case "or": {
        const got = (c.conditions ?? []).map(one);
        return got.includes(true) ? true : got.includes(null) ? null : !got.length;
      }
      case "not": {
        const got = (c.conditions ?? []).map(one);
        return got.includes(true) ? false : got.includes(null) ? null : true;
      }
      default:
        return null;
    }
  };
  const all = (list) => {
    const got = (list ?? []).map(one);
    return got.includes(false) ? false : got.includes(null) ? null : true;
  };
  return all(conditions);
}

/** The width of a card on Home Assistant's 12-column section grid: a number of columns, or "full". */
export function cardColumns(card, defaults = {}) {
  const own = card?.grid_options?.columns ?? (card?.layout_options?.grid_columns ? card.layout_options.grid_columns * 3 : undefined);
  const value = own ?? defaults?.columns ?? (card?.type === "tile" ? 6 : 12);
  return value === "full" ? "full" : Math.max(1, Number(value) || 12);
}
