// The house style, written down once: the cards this dashboard is built from, so a new one matches the rest. Status
// tiles are 6 columns wide, graphs, lists and text take the full width, and colour only means something is happening.

const ON_OFF = new Set(["binary_sensor", "switch", "light", "fan", "input_boolean", "automation", "humidifier", "siren", "remote"]);
const ICONS = {
  binary_sensor: "mdi:radiobox-marked",
  climate: "mdi:thermostat",
  cover: "mdi:garage-variant",
  fan: "mdi:fan",
  light: "mdi:lightbulb",
  lock: "mdi:lock",
  media_player: "mdi:speaker",
  switch: "mdi:power-socket-us",
  vacuum: "mdi:robot-vacuum",
};
const domainOf = (id) => String(id).split(".")[0];
const isNumber = (state) => state !== undefined && state?.state !== "" && Number.isFinite(Number(state?.state));

export const RECIPES = Object.freeze([
  {
    id: "tile",
    name: "Status tile",
    icon: "mdi:card-outline",
    hint: "One small tile each. The usual choice.",
    build: (ids) => ids.map((entity) => ({ type: "tile", entity, grid_options: { columns: 6 } })),
  },
  {
    id: "mushroom",
    name: "Mushroom tile",
    icon: "mdi:mushroom-outline",
    hint: "Wider, grey until it's on.",
    needs: "mushroom-template-card",
    build: (ids, { nameOf }) =>
      ids.map((entity) => ({
        type: "custom:mushroom-template-card",
        entity,
        primary: nameOf(entity),
        secondary: `{{ states('${entity}', with_unit=True) }}`,
        icon: ICONS[domainOf(entity)] ?? "mdi:gauge",
        color: ON_OFF.has(domainOf(entity)) ? `{{ 'blue' if is_state('${entity}', 'on') else 'grey' }}` : "grey",
        tap_action: { action: "more-info" },
        grid_options: { columns: 12 },
      })),
  },
  {
    id: "graph",
    name: "History graph",
    icon: "mdi:chart-line",
    hint: "The last 24 hours, full width, together in one card.",
    build: (ids) => [
      { type: "history-graph", hours_to_show: 24, entities: ids.map((entity) => ({ entity })), grid_options: { columns: "full" } },
    ],
  },
  {
    id: "list",
    name: "List",
    icon: "mdi:format-list-bulleted",
    hint: "One row each in a single card, full width.",
    build: (ids) => [{ type: "entities", entities: ids.map((entity) => ({ entity })), grid_options: { columns: "full" } }],
  },
]);

export const TEXT_CARD = Object.freeze({ type: "markdown", content: "#### Title\n\nYour text", grid_options: { columns: "full" } });
export const HEADING_CARD = Object.freeze({ type: "heading", heading: "New heading", heading_style: "title" });

/** The recipe that usually fits these entities. */
export function defaultRecipe(ids, states = {}) {
  return ids.length > 1 && ids.every((id) => isNumber(states[id])) ? "graph" : "tile";
}

export function buildCards(recipeId, ids, options) {
  const recipe = RECIPES.find((r) => r.id === recipeId) ?? RECIPES[0];
  return ids.length ? recipe.build(ids, options) : [];
}

/** A device's entities worth showing, the ones a person cares about first: controls, then readings; not its settings. */
export function deviceEntities(deviceId, entities = {}) {
  const rank = [
    "light",
    "switch",
    "fan",
    "climate",
    "cover",
    "lock",
    "vacuum",
    "humidifier",
    "media_player",
    "valve",
    "binary_sensor",
    "sensor",
  ];
  return Object.values(entities)
    .filter((e) => e.device_id === deviceId && !e.hidden)
    .map((e) => ({
      id: e.entity_id,
      main: !e.entity_category,
      rank: rank.includes(domainOf(e.entity_id)) ? rank.indexOf(domainOf(e.entity_id)) : 50,
    }))
    .sort((a, b) => Number(b.main) - Number(a.main) || a.rank - b.rank || a.id.localeCompare(b.id));
}
