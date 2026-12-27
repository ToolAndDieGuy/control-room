// The Board's logic: plain names and places, hidden cards, taking an entity off, moving, find and replace, the queue.
import { test } from "node:test";
import assert from "node:assert/strict";

const CORE = "../../../custom_components/control_room/frontend/core/";
const { cardName, conditionsMet, describePath, namer, plainText, topCardPath, typeName } = await import(`${CORE}describe.js`);
const { findText, insertCards, moveCard, planRemoval, replaceText, suggestSection } = await import(`${CORE}edits.js`);
const { buildQueue, placesText, problemsByCard, stillCards, suggestReplacements } = await import(`${CORE}queue.js`);
const { buildCards, defaultRecipe, deviceEntities } = await import(`${CORE}recipes.js`);
const { applyOps } = await import(`${CORE}transforms.js`);

const GONE = "sensor.brooder_air_temperature";
const config = {
  views: [
    {
      title: "Overview",
      path: "overview",
      badges: ["sensor.ups", { type: "entity", entity: GONE }],
      sections: [{ cards: [{ type: "heading", heading: "Alarms" }] }],
    },
    {
      title: "Homestead",
      path: "homestead",
      sections: [
        {
          cards: [
            { type: "heading", heading: "Brooder" },
            { type: "tile", entity: GONE },
            { type: "history-graph", title: "Air", entities: [{ entity: "sensor.coop" }, { entity: GONE }] },
            { type: "entities", entities: [GONE] },
            { type: "markdown", content: `{% set t = states('${GONE}') %}\n#### Brooder notes\n{{ t }}` },
            {
              type: "vertical-stack",
              cards: [
                { type: "tile", entity: GONE },
                { type: "tile", entity: "sensor.coop" },
              ],
            },
            { type: "custom:cr-level-frame", card: { type: "tile", entity: GONE } },
            { type: "tile", entity: "sensor.coop", visibility: [{ condition: "state", entity: GONE, state: "on" }] },
            { type: "custom:auto-entities", card: { type: "entities" }, filter: { exclude: [{ entity_id: GONE }, { domain: "x" }] } },
          ],
        },
        { cards: [] },
        {},
      ],
    },
  ],
};
const states = { "sensor.coop": { state: "61", attributes: { friendly_name: "Coop temperature" } } };
const nameOf = namer(states);

test("places are described in words, never as paths", () => {
  const at = describePath(config, "views.1.sections.0.cards.2.entities.1.entity", nameOf);
  assert.equal(at.text, "Homestead › Brooder › Air, row 2");
  assert.equal(at.cardPath, "views.1.sections.0.cards.2");
  assert.equal(describePath(config, "views.0.badges.1.entity", nameOf).text, "Overview › Brooder air temperature, badge");
  assert.equal(describePath(config, "views.1.sections.0.cards.7.visibility.0.entity", nameOf).detail, "its show and hide rule");
  assert.equal(topCardPath("views.1.sections.0.cards.5.cards.0.entity"), "views.1.sections.0.cards.5");
});

test("every card gets a readable name, with no template code in it", () => {
  const cards = config.views[1].sections[0].cards;
  assert.deepEqual(
    cards.map((c) => cardName(c, nameOf)),
    [
      "Brooder",
      "Brooder air temperature",
      "Air",
      "Brooder air temperature",
      "Brooder notes",
      "Column of cards (2)",
      "Brooder air temperature",
      "Coop temperature",
      "Automatic list (entities list)",
    ],
  );
  assert.equal(plainText("{%- set ns = namespace(a=[]) -%}\n{%- if x -%}{{ x }}{% endif %}"), "");
  assert.equal(cardName({ type: "markdown", content: "{% set a = 1 %}{{ a }}" }), "Text");
  assert.equal(cardName({ type: "custom:mushroom-template-card", primary: "{{ x }}", entity: "sensor.coop" }, nameOf), "Coop temperature");
  assert.equal(typeName("custom:mushroom-chips-card"), "Mushroom chips");
});

test("hidden cards are recognised the way Home Assistant hides them", () => {
  const s = { "switch.a": { state: "on" }, "sensor.n": { state: "12" }, "sensor.x": { state: "unavailable" } };
  const met = (conditions) => conditionsMet(conditions, { states: s, userId: "u1" });
  assert.equal(met([{ condition: "state", entity: "switch.a", state: "on" }]), true);
  assert.equal(met([{ entity: "switch.a", state_not: "on" }]), false);
  assert.equal(met([{ condition: "state", entity: "sensor.x", state_not: ["unavailable", "unknown"] }]), false);
  assert.equal(met([{ condition: "state", entity: "sensor.never", state_not: ["unavailable", "unknown"] }]), false);
  assert.equal(met([{ condition: "numeric_state", entity: "sensor.n", above: 10 }]), true);
  assert.equal(met([{ condition: "numeric_state", entity: "sensor.n", above: 10, below: 11 }]), false);
  assert.equal(
    met([
      {
        condition: "or",
        conditions: [
          { entity: "switch.a", state: "off" },
          { entity: "sensor.n", state: 12 },
        ],
      },
    ]),
    true,
  );
  assert.equal(met([{ condition: "not", conditions: [{ entity: "switch.a", state: "on" }] }]), false);
  assert.equal(met([{ condition: "user", users: ["u2"] }]), false);
  assert.equal(met([{ condition: "screen", media_query: "(min-width: 1px)" }]), null);
  assert.equal(met(undefined), true);
});

test("taking an entity off removes its rows, its own cards and emptied cards, and lists what's left to a person", () => {
  const before = JSON.stringify(config);
  const plan = planRemoval(config, GONE);
  assert.equal(JSON.stringify(config), before, "the input isn't changed");
  assert.deepEqual(plan.removed, [
    { path: "views.0.badges.1", kind: "card" },
    { path: "views.1.sections.0.cards.1", kind: "card" },
    { path: "views.1.sections.0.cards.2.entities.1", kind: "row" },
    { path: "views.1.sections.0.cards.3", kind: "card" },
    { path: "views.1.sections.0.cards.5.cards.0", kind: "card" },
    { path: "views.1.sections.0.cards.6", kind: "card" },
    { path: "views.1.sections.0.cards.8.filter.exclude.0", kind: "row" },
  ]);
  assert.deepEqual(plan.left, ["views.1.sections.0.cards.4.content", "views.1.sections.0.cards.7.visibility.0.entity"]);
  assert.equal(plan.config.views[1].sections[0].cards.length, 6);
  assert.equal(plan.config.views[1].sections[0].cards[1].entities.length, 1);
  assert.equal(planRemoval(config, "sensor.brooder_air").removed.length, 0, "a shorter id isn't the same entity");
});

test("moving a card lands exactly where it was dropped", () => {
  const list = "views.1.sections.0.cards";
  const names = (c) => c.views[1].sections[0].cards.map((x) => cardName(x, nameOf));
  const down = moveCard(config, `${list}.1`, { list, index: 3 }); // before the card now at 3
  assert.equal(down.path, `${list}.2`);
  assert.equal(names(applyOps(config, down.ops))[2], "Brooder air temperature");
  const up = moveCard(config, `${list}.4`, { list, index: 1 });
  assert.equal(names(applyOps(config, up.ops))[1], "Brooder notes");
  assert.deepEqual(moveCard(config, `${list}.1`, { list, index: 2 }).ops, [], "dropping a card where it is changes nothing");
  const last = moveCard(config, `${list}.1`, { list });
  assert.equal(last.path, `${list}.8`);
  const other = applyOps(config, moveCard(config, `${list}.1`, { list: "views.1.sections.2.cards" }).ops);
  assert.equal(other.views[1].sections[2].cards[0].entity, GONE, "a section without a card list gets one");
});

test("adding cards keeps their order", () => {
  const { ops, path } = insertCards(config, { list: "views.1.sections.0.cards", index: 1 }, [{ type: "a" }, { type: "b" }]);
  const next = applyOps(config, ops);
  assert.equal(path, "views.1.sections.0.cards.1");
  assert.deepEqual(
    next.views[1].sections[0].cards.slice(1, 3).map((c) => c.type),
    ["a", "b"],
  );
});

test("find and replace changes only the ticked places", () => {
  const hits = findText(config, "sensor.coop");
  assert.equal(hits.length, 3);
  const { config: next, changed } = replaceText(config, "sensor.coop", "sensor.barn", [hits[0].path]);
  assert.equal(changed, 1);
  assert.equal(findText(next, "sensor.coop").length, 2);
  assert.equal(findText(config, "Sensor.Coop").length, 0, "exactly as typed");
});

test("the queue says what happened, where, and puts it on the cards", () => {
  const report = {
    counts: {},
    missing: [{ entity_id: GONE, uses: 2, paths: ["views.1.sections.0.cards.1.entity", "views.1.sections.0.cards.2.entities.1.entity"] }],
    renamed: [{ from: "sensor.old", to: "sensor.coop", uses: 1, paths: ["views.1.sections.0.cards.7.entity"] }],
    new_devices: [
      {
        id: "d1",
        name: "Christmas Tree",
        manufacturer: "Third Reality",
        model: "Plug",
        area: null,
        integrations: ["mqtt"],
        service: false,
      },
      ...["a", "b", "c"].map((id) => ({ id, name: id, integrations: [id === "c" ? "unifi" : "functions_board"], service: true })),
    ],
    parked: { to_hide: [{ path: "views.1.sections.0.cards.1", entity: GONE }], to_show: [] },
    templates: {
      errors: [{ path: "views.1.sections.0.cards.4.content", error: "boom" }],
      slow: [{ path: "views.1.sections.0.cards.4.content", ms: 527.4 }],
    },
    unavailable: [{ entity_id: "sensor.coop", state: "unknown", uses: 1, paths: [] }],
  };
  const { items, notes } = buildQueue(report, config, nameOf);
  assert.deepEqual(
    items.map((i) => i.kind),
    ["gone", "renamed", "error", "parked", "device", "background"],
  );
  assert.equal(items[0].title, "Brooder air temperature no longer exists.");
  assert.equal(placesText(items[0].places), "Homestead › Brooder");
  assert.equal(items[1].title, "Old was renamed to Coop temperature.");
  assert.equal(items[4].about, "Third Reality Plug, no area yet");
  assert.deepEqual(
    items[5].groups.map((g) => [g.integration, g.ids.length]),
    [
      ["functions_board", 2],
      ["unifi", 1],
    ],
  );
  assert.deepEqual(
    notes.map((n) => n.kind),
    ["silent", "slow"],
  );
  const text = JSON.stringify([...items, ...notes].map((i) => [i.title, i.about, i.places.map((p) => p.text)]));
  assert.doesNotMatch(text, /views\.\d/);
  const onCards = problemsByCard(items);
  assert.equal(onCards.get("views.1.sections.0.cards.1").items[0].kind, "gone");
  assert.equal(onCards.size, 4);
  assert.deepEqual(buildQueue({ counts: null }, config), { items: [], notes: [] });
});

test("likely replacements come first", () => {
  const s = Object.fromEntries(
    ["sensor.brooder_climate_air_temperature", "sensor.coop_air_temperature", "sensor.power", "switch.brooder_air_temperature"].map(
      (id) => [id, { attributes: {} }],
    ),
  );
  assert.deepEqual(suggestReplacements(GONE, s), ["sensor.brooder_climate_air_temperature", "sensor.coop_air_temperature"]);
});

test("a new device lands in house style, near its area", () => {
  const entities = {
    a: { entity_id: "sensor.tree_power", device_id: "d1" },
    b: { entity_id: "switch.tree", device_id: "d1" },
    c: { entity_id: "sensor.tree_signal", device_id: "d1", entity_category: "diagnostic" },
    d: { entity_id: "switch.other", device_id: "d2" },
  };
  assert.deepEqual(
    deviceEntities("d1", entities).map((e) => [e.id, e.main]),
    [
      ["switch.tree", true],
      ["sensor.tree_power", true],
      ["sensor.tree_signal", false],
    ],
  );
  assert.deepEqual(buildCards("tile", ["switch.tree"], { nameOf }), [
    { type: "tile", entity: "switch.tree", grid_options: { columns: 6 } },
  ]);
  assert.equal(buildCards("graph", ["sensor.a", "sensor.b"], { nameOf })[0].entities.length, 2);
  assert.equal(defaultRecipe(["switch.tree"], {}), "tile");
  assert.deepEqual(
    suggestSection(config, (id) => id === "sensor.coop"),
    { view: 1, section: 0, score: 3 },
  );
});

test("a card that could freeze Home Assistant is a problem, and is never drawn live", () => {
  const card = "views.1.sections.0.cards.4";
  const report = {
    counts: {},
    disabled: [{ entity_id: "sensor.coop", uses: 1, paths: ["views.1.sections.0.cards.0.entity"] }],
    templates: { heavy: [{ path: `${card}.content`, card, ms: 153.2, per_second: 24.04, load: 3.68 }] },
  };
  const { items, notes } = buildQueue(report, config, nameOf);
  assert.equal(items[0].kind, "heavy");
  assert.match(items[0].title, /can freeze Home Assistant\.$/);
  assert.match(items[0].about, /24 times a second.*153 ms/);
  assert.equal(problemsByCard(items).get(card).level, "warning");
  assert.match(stillCards(items, notes, config).get(card), /^Not drawn/);
});

test("in Control Room's own cards an entity takes along its own piece and nothing else", () => {
  const view = (...cards) => ({ views: [{ title: "Power", sections: [{ cards }] }] });
  const after = (card, id) => {
    const plan = planRemoval(view(card), id);
    return { card: plan.config.views[0].sections[0].cards[0], removed: plan.removed, left: plan.left, plan };
  };
  const systems = { type: "custom:cr-systems", systems: [{ name: "Power", facts: ["sensor.volts", { entity: "sensor.gone", name: "x" }], running: ["sensor.gone"] }, { name: "Water" }] };
  let got = after(systems, "sensor.gone");
  assert.deepEqual(got.card.systems, [{ name: "Power", facts: ["sensor.volts"] }, { name: "Water" }]);
  assert.deepEqual(got.removed.map((r) => describePath(view(systems), r.path).detail), ["part 1", "part 1"]);

  got = after({ type: "custom:cr-climate", entities: [{ entity: "climate.a", temperature: "sensor.gone" }] }, "sensor.gone");
  assert.deepEqual(got.card.entities, [{ entity: "climate.a" }], "the thermostat stays, without that sensor");
  got = after({ type: "custom:cr-climate", entities: [{ entity: "climate.a" }] }, "climate.a");
  assert.equal(got.card, undefined, "nothing left to show");
  got = after({ type: "custom:cr-on-now", entities: ["switch.gone"] }, "switch.gone");
  assert.deepEqual(got.card, { type: "custom:cr-on-now" }, "it finds the rest by itself");
  got = after({ type: "custom:cr-readings", entities: ["sensor.gone"], include: [{ area: "den" }] }, "sensor.gone");
  assert.deepEqual(got.card, { type: "custom:cr-readings", include: [{ area: "den" }] });
  got = after({ type: "custom:cr-trend", entities: ["sensor.a"], shade: { entity: "sensor.gone" }, price: "sensor.gone" }, "sensor.gone");
  assert.deepEqual(got.card, { type: "custom:cr-trend", entities: ["sensor.a"] });
  got = after({ type: "custom:cr-note", text: "Now [[sensor.gone]]" }, "sensor.gone");
  assert.equal(got.left.length, 1, "a text is a person's to change");
  got = after({ type: "custom:cr-readings", entities: ["sensor.a"], visibility: [{ condition: "state", entity: "sensor.gone", state: "on" }] }, "sensor.gone");
  assert.equal(got.card.visibility.length, 1, "when it shows is a person's to decide");
  assert.equal(after({ type: "custom:cr-weather", entity: "weather.gone" }, "weather.gone").card, undefined);
  const weather = view({ type: "custom:cr-weather", title: "Weather", entity: "weather.home", temperature: "sensor.gone" });
  assert.equal(describePath(weather, "views.0.sections.0.cards.0.temperature").text, "Power › Weather, its temperature", "a section goes by its first card's title");
});
