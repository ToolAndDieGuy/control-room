// Light fixtures on the 3D card: symbols by type, a fan with a light in one, and the parts of a house added with them.
import assert from "node:assert/strict";
import { test } from "node:test";
import { applyRenames } from "../../../custom_components/control_room/frontend/core/transforms.js";
import { lightSymbol, placeDevices, readState } from "../../../custom_components/control_room/frontend/libraries/home-3d/view/devices.js";
import { Draft } from "../../../custom_components/control_room/frontend/libraries/home-3d/view/draft.js";
import { ICONS } from "../../../custom_components/control_room/frontend/libraries/home-3d/view/icons.js";
import { levelQuads, readPlan } from "../../../custom_components/control_room/frontend/libraries/home-3d/view/plan.js";

const square = [[0, 0], [10, 0], [10, 10], [0, 10]];
const plan = (more = {}) => readPlan({ units: "ft", levels: [{ id: "l", rooms: [{ id: "r", name: "Room", at: square }], walls: [{ from: [0, 0], to: [10, 0] }], ...more }] });
const state = (id, s, a = {}) => [id, { entity_id: id, state: s, attributes: a }];
const hass = { states: Object.fromEntries([state("light.a", "off", { friendly_name: "Room fan light" }), state("fan.a", "on", { percentage: 50, percentage_step: 25 })]), entities: {}, devices: {}, areas: {} };
const joined = { entity: "light.a", fan: "fan.a", room: "r", at: [5, 5] };

test("a light's symbol follows its name", () => {
  const cases = { "Hall chandelier": "chandelier", "Porch light": "outdoor", "Porch string lights": "string", "Bedside lamp": "lamp", "Bath vanity": "vanity", "Bookshelf light": "strip", "Yard spotlights": "flood", "Island light": "pendant", "Fan light": "fanLight", "Attic light": "light", "Closet light": "ceilingLight", Something: "light" };
  for (const [name, symbol] of Object.entries(cases)) {
    assert.equal(lightSymbol({ entity: "light.x" }, name), symbol, name);
    assert.ok(ICONS[symbol], symbol);
  }
});

test("a fan with a light is one entry with one symbol, and both can still be read", () => {
  const { placed } = placeDevices(plan(), [joined, { entity: "fan.a", room: "r" }], hass);
  assert.deepEqual(placed.map((d) => [d.entity, d.joined]).sort(), [["fan.a", "light.a"], ["light.a", undefined]]);
  const read = readState(placed.find((d) => d.fan), hass);
  assert.equal(read.icon, "fanLight");
  assert.equal(read.on, false, "the light is off while the fan turns");
  assert.equal(read.fan.on, true);
  assert.match(read.text, /^Off, fan /);
});

test("joining and parting a fan and a light, and undo", () => {
  const draft = new Draft({ devices: [{ entity: "light.a", room: "r", at: [5, 5] }, { entity: "fan.a", room: "r", at: [5, 5] }], hide: ["fan.a", "light.z"] });
  draft.join("light.a", "fan.a", { room: "r", at: [5, 5] });
  assert.deepEqual(draft.config, { devices: [joined], hide: ["light.z"] });
  draft.part("light.a", { room: "r", at: [5, 5, 7] });
  assert.deepEqual(draft.config.devices, [{ entity: "light.a", room: "r", at: [5, 5] }, { entity: "fan.a", room: "r", at: [6.2, 5, 7] }]);
  draft.back();
  assert.deepEqual(draft.config.devices, [joined]);
});

test("renaming a fan reaches the light it shares a fixture with", () => {
  const card = { type: "custom:home-3d-card", devices: [joined] };
  assert.equal(applyRenames({ views: [{ cards: [card] }] }, [{ from: "fan.a", to: "fan.b" }]).config.views[0].cards[0].devices[0].fan, "fan.b");
});

test("a slanted roof rises to its open side, and walls have a look inside too", () => {
  const p = plan({ inside: { color: "#a0a0a0", surface: "poured" }, furniture: [{ at: [0, 10], size: [10, 4], h: 3, color: "#554433", shape: "slope", up: "north" }] });
  const quads = [...levelQuads(p.levels[0], 4).values()].flat();
  const slant = quads.filter((q) => q.p && Math.abs(q.n[2]) > 0.1 && Math.abs(q.n[1]) > 0.1);
  assert.equal(slant.length, 1);
  for (const [, y, z] of slant[0].p) assert.ok(Math.abs(z - (y > 11 ? 0 : 3)) < 0.01, `${y}: ${z}`);
  assert.ok(slant[0].n[1] > 0, "it faces away from the house");
});
