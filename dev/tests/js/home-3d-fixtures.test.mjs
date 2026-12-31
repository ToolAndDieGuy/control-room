// Light fixtures on the 3D card: symbols by type, a fan with a light in one, and the parts of a house added with them.
import assert from "node:assert/strict";
import { test } from "node:test";
import { applyRenames } from "../../../custom_components/control_room/frontend/core/transforms.js";
import { lightSymbol, placeDevices, readState } from "../../../custom_components/control_room/frontend/libraries/home-3d/view/devices.js";
import { Draft } from "../../../custom_components/control_room/frontend/libraries/home-3d/view/draft.js";
import { ICONS } from "../../../custom_components/control_room/frontend/libraries/home-3d/view/icons.js";
import { makeLeaf, makeModel, modelOf, poseLeaf } from "../../../custom_components/control_room/frontend/libraries/home-3d/view/models.js";
import { levelBounds, levelQuads, readPlan, wallNear } from "../../../custom_components/control_room/frontend/libraries/home-3d/view/plan.js";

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

test("every symbol for a light has a model, and other kinds have one of their own", () => {
  for (const icon of ["light", "ceilingLight", "fanLight", "pendant", "chandelier", "recessed", "track", "tube", "sconce", "vanity", "lamp", "floorLamp", "deskLamp", "strip", "string", "tree", "outdoor", "postLamp", "flood"]) {
    assert.equal(modelOf({ kind: "light" }, icon), icon);
    const { solid, mid } = makeModel(icon, true);
    assert.ok([...solid.geometry.attributes.position.array].every(Number.isFinite) && Number.isFinite(mid), icon);
    assert.ok([...solid.geometry.attributes.lit.array].some((v) => v === 1), `${icon} has something that shines`);
  }
  assert.equal(modelOf({ kind: "light" }, "lightOff"), "light");
  assert.equal(modelOf({ kind: "lock", opening: "front" }, "unlock"), "lock");
  assert.equal(modelOf({ kind: "door", opening: "front" }, "door"), null, "the door is in the picture already");
  assert.equal(modelOf({ kind: "machine" }, "machine"), "meter");
});

test("a lamp on a wall finds the nearest one, and its side", () => {
  const near = wallNear(plan().levels[0], [4, 1]);
  assert.deepEqual(near.n.map((v) => Math.round(v) + 0), [0, 1]);
  assert.ok(near.at[1] > 0 && near.at[1] < 0.3 && near.far === 1 && !near.gap);
});

test("more lamps on one switch keep their height when it isn't given", () => {
  const { placed } = placeDevices(plan(), [{ entity: "light.a", room: "r", at: [2, 2, 6], also: [[8, 2]] }], hass, { auto: false });
  assert.deepEqual(placed[0].also, [[8, 2, 6]]);
});

test("a garage door rolls up under the ceiling, a slider opens half its width", () => {
  const garage = makeLeaf("garage", 16, 3.9, true);
  poseLeaf(garage, "garage", 1, 1);
  for (const part of garage.parts) assert.ok(part.position.y > 3.7, "all of it is up");
  poseLeaf(garage, "garage", 0, 1);
  assert.ok(garage.parts[0].position.y < 1 && garage.parts.every((p) => p.position.z === 0));
  const slider = makeLeaf("slider", 6, 3.9, true);
  poseLeaf(slider, "slider", 1, 1);
  assert.ok(slider.parts[0].position.x > 2.5 && slider.parts[1].position.x === 3);
});

test("an upper floor among roofs: they count for its size, and gables have a look of their own", () => {
  const roof = { at: [10, -1], size: [8, 12], h: 4, z: -1, color: "#554433", surface: "shingles", shape: "roof", ends: { color: "#aa8855", surface: "siding" } };
  const p = plan({ ground: false, furniture: [roof] });
  assert.deepEqual(levelBounds(p.levels[0]), { x0: 0, y0: -1, x1: 18, y1: 11 });
  const ends = [...levelQuads(p.levels[0], 4).values()].flat().filter((q) => q.color === "#aa8855");
  assert.equal(ends.length, 2);
  assert.equal(levelBounds(plan({ furniture: [roof] }).levels[0]).x1, 10, "on ground of its own only the rooms count");
});

test("a room's own walls, one wall's own inside, the trim, gaps and padded furniture", () => {
  const level = {
    id: "a", rooms: [{ id: "den", at: [[0, 0], [10, 0], [10, 10], [0, 10]], walls: { color: "#112233" } }],
    walls: [{ from: [0, 0], to: [10, 0], openings: [{ at: 1, w: 3, type: "gap" }] }, { from: [0, 10], to: [10, 10], inside: { color: "#445566", surface: "studs" }, openings: [{ at: 1, w: 3 }] }],
    furniture: [{ at: [4, 4], size: [2, 2], h: 1, color: "#778899", shape: "soft", surface: "rug" }],
  };
  const p = readPlan({ trim: "#aa5500", levels: [level] });
  const quads = levelQuads(p.levels[0], 4, undefined, p.trim).get("den");
  const of = (color) => quads.filter((q) => q.color === color);
  assert.ok(of("#112233").length && of("#112233").every((q) => q.p[0][1] < 5));
  assert.ok(of("#445566").length && of("#445566").every((q) => q.p[0][1] > 5));
  assert.ok(of("#aa5500").length && of("#aa5500").every((q) => q.p[0][1] > 5), "a gap has no casing");
  const pad = of("#778899");
  assert.ok(pad.every((q) => q.p.every(([x, y, z]) => x >= 4 && x <= 6 && y >= 4 && y <= 6 && z >= 0 && z <= 1.0001 && [x, y, z].every(Number.isFinite))));
  assert.throws(() => readPlan({ levels: [{ ...level, rooms: [{ ...level.rooms[0], walls: { surface: "velvet" } }] }] }), /den, walls: surface/);
});
