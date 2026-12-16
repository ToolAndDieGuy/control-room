// Dashboard transforms: parked tiles (same rule and fixture as the backend), renames, edit operations, summaries.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  applyOps,
  applyParkedSync,
  applyRenames,
  cardPathOf,
  findInConfig,
  isParkedCondition,
  planParkedSync,
  summarize,
} from "../../../custom_components/control_room/frontend/core/transforms.js";
import { compareVersions, configHash, getAt, locate, parsePath } from "../../../custom_components/control_room/frontend/core/util.js";

const fixture = (name) => JSON.parse(readFileSync(new URL(`../fixtures/${name}`, import.meta.url), "utf8"));

test("parked plan matches the backend's expectation on the shared fixture", () => {
  const config = fixture("dashboard.json");
  const expected = fixture("expected.json");
  const plan = planParkedSync(config, new Set(expected.parked));
  assert.deepEqual(plan.toHide.map((t) => t.path).sort(), [...expected.to_hide].sort());
  assert.deepEqual(plan.toShow.map((t) => t.path).sort(), [...expected.to_show].sort());
});

test("applying the parked plan adds/removes exactly the condition, and is then a no-op", () => {
  const config = fixture("dashboard.json");
  const before = JSON.stringify(config);
  const parked = new Set(fixture("expected.json").parked);
  const { config: next, changed } = applyParkedSync(config, planParkedSync(config, parked));
  assert.equal(JSON.stringify(config), before, "the input is never changed");
  assert.equal(changed, 4);
  const kitchen = getAt(next, "views.0.sections.0.cards.3");
  assert.ok(kitchen.visibility.some((c) => isParkedCondition(c, "switch.kitchen_christmas_lights_switch")));
  assert.equal(getAt(next, "views.0.sections.0.cards.2").visibility, undefined, "the winix tile shows again, its empty visibility removed");
  const again = planParkedSync(next, parked);
  assert.deepEqual([again.toHide.length, again.toShow.length], [0, 0]);
});

test("other visibility conditions are kept when a tile is parked or unparked", () => {
  const other = { condition: "screen", media_query: "(min-width: 600px)" };
  const config = {
    views: [
      {
        cards: [
          {
            type: "tile",
            entity: "switch.a",
            visibility: [other, { condition: "state", entity: "switch.a", state_not: ["unknown", "unavailable"] }],
          },
        ],
      },
    ],
  };
  const { config: shown } = applyParkedSync(config, planParkedSync(config, new Set()));
  assert.deepEqual(shown.views[0].cards[0].visibility, [other]);
  const { config: hidden } = applyParkedSync(shown, planParkedSync(shown, new Set(["switch.a"])));
  assert.equal(hidden.views[0].cards[0].visibility.length, 2);
  assert.ok(!isParkedCondition({ condition: "state", entity: "switch.a", state_not: ["unavailable"] }, "switch.a"));
  assert.ok(!isParkedCondition({ condition: "state", entity: "switch.a", state_not: ["unavailable", "unknown"], extra: 1 }, "switch.a"));
});

test("renames replace whole entity ids only, in keys' values and inside templates", () => {
  const config = {
    views: [
      {
        cards: [
          { type: "tile", entity: "sensor.old" },
          { type: "tile", entity: "sensor.old_2" },
          {
            type: "markdown",
            content: "{{ states('sensor.old') }} {{ states.sensor.old.state }} {{ states('sensor.older') }} xsensor.old",
          },
        ],
      },
    ],
  };
  const { config: next, replaced } = applyRenames(config, [{ from: "sensor.old", to: "sensor.new" }]);
  assert.equal(next.views[0].cards[0].entity, "sensor.new");
  assert.equal(next.views[0].cards[1].entity, "sensor.old_2");
  assert.equal(
    next.views[0].cards[2].content,
    "{{ states('sensor.new') }} {{ states.sensor.new.state }} {{ states('sensor.older') }} xsensor.old",
  );
  assert.equal(replaced["sensor.old"], 3);
  assert.equal(config.views[0].cards[0].entity, "sensor.old", "the input is never changed");
});

test("edit operations: set, remove, insert, move", () => {
  const config = { views: [{ title: "A", cards: [{ type: "a" }, { type: "b" }, { type: "c" }] }, { title: "B" }] };
  let next = applyOps(config, [{ op: "set", path: "views.1.title", value: "Bee" }]);
  assert.equal(next.views[1].title, "Bee");
  next = applyOps(next, [{ op: "move", from: "views.0.cards.2", to: "views.0.cards.0" }]);
  assert.deepEqual(
    next.views[0].cards.map((c) => c.type),
    ["c", "a", "b"],
  );
  next = applyOps(next, [
    { op: "remove", path: "views.0.cards.1" },
    { op: "insert", path: "views.0.cards.2", value: { type: "z" } },
  ]);
  assert.deepEqual(
    next.views[0].cards.map((c) => c.type),
    ["c", "b", "z"],
  );
  next = applyOps(next, [{ op: "move", from: "views.1", to: "views.0" }]);
  assert.equal(next.views[0].title, "Bee");
  assert.throws(() => applyOps(config, [{ op: "remove", path: "views.0.cards.9" }]), /no item/);
  assert.throws(() => applyOps(config, [{ op: "insert", path: "views.0.title", value: 1 }]), /not a place in a list/);
  assert.equal(config.views[0].cards.length, 3, "the input is never changed");
});

test("summary counts views, sections, cards, badges and marks parked tiles", () => {
  const tree = summarize(fixture("dashboard.json"));
  assert.deepEqual(tree.counts, { views: 3, subviews: 1, sections: 3, cards: 12, badges: 1 });
  const overview = tree.views[0];
  assert.equal(overview.sections[0].title, "Status");
  assert.equal(overview.sections[0].cards[2].parked, true);
  assert.equal(tree.views[2].subview, true);
});

test("find, paths and helpers", () => {
  const hits = findInConfig(fixture("dashboard.json"), "removed_thing");
  assert.deepEqual(hits.map((h) => h.path).sort(), ["views.0.sections.0.cards.6.primary", "views.0.sections.1.cards.1.entities.1.entity"]);
  assert.equal(cardPathOf("views.0.sections.1.cards.0.cards.0.entity"), "views.0.sections.1.cards.0.cards.0");
  assert.equal(cardPathOf("views.0.sections.1.cards.0.cards.0.entity", { outer: true }), "views.0.sections.1.cards.0");
  assert.deepEqual(parsePath("views.2.cards.0"), ["views", 2, "cards", 0]);
  assert.deepEqual(locate("views.2.sections.1.cards.4.visibility.0"), { view: 2, section: 1, card: 4 });
  assert.equal(configHash({ a: 1 }), configHash({ a: 1 }));
  assert.notEqual(configHash({ a: 1 }), configHash({ a: 2 }));
  assert.equal(compareVersions("4.10.0", "4.9.2"), 1);
  assert.equal(compareVersions("v1.0", "1.0.0"), 0);
});
