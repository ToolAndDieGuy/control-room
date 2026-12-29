import test from "node:test"; import assert from "node:assert/strict";
import { levelBounds, readPlan, toFeet, levelQuads, roomAt, spread, inside, findOpening, middle } from "../../../custom_components/control_room/frontend/libraries/home-3d/view/plan.js";
import { kindOf, placeDevices, readDevices, readState, comfort } from "../../../custom_components/control_room/frontend/libraries/home-3d/view/devices.js";
import { SAMPLE_PLAN } from "../../../custom_components/control_room/frontend/libraries/home-3d/sample/plan.js";
const plan = readPlan(SAMPLE_PLAN);
test("lengths as drawings write them", () => {
  for (const [a, b] of [["12'6\"", 12.5], ["12' 6 1/2\"", 12 + 6.5 / 12], ["9\"", 0.75], ["12'-3\"", 12.25], ["10'", 10], [7, 7], ["7.5", 7.5], ["1/2\"", 0.5 / 12], ["-3'6\"", -3.5], ["5’ 6”", 5.5]]) assert.ok(Math.abs(toFeet(a) - b) < 1e-9, `${a} -> ${toFeet(a)}`);
  assert.ok(Math.abs(toFeet(1, "m") - 3.28084) < 1e-4);
  for (const bad of ["", "abc", null, undefined, NaN]) assert.throws(() => toFeet(bad));
});
test("bad plans say where", () => {
  const p = (f) => { const c = structuredClone(SAMPLE_PLAN); f(c); return () => readPlan(c); };
  assert.throws(p((c) => (c.levels[0].walls[0].openings[0].at = 38)), /Upstairs, wall 1.*past the end/);
  assert.throws(p((c) => (c.levels[1].rooms[0].id = "study")), /two rooms/);
  assert.throws(p((c) => c.levels[1].walls[0].openings.push({ at: 4, w: 3, type: "door" })), /overlap/);
  assert.throws(() => readPlan({}), /levels/);
});
test("rooms don't overlap and every quad is finite; walls face the room beside them", () => {
  for (const l of plan.levels) {
    for (let x = -12.3; x < 65; x += 0.7) for (let y = -12.3; y < 42; y += 0.7) assert.ok(l.rooms.filter((r) => inside([x, y], r.at)).length <= 1, `${l.id} ${x},${y}`);
    const q = levelQuads(l, 4);
    for (const r of l.rooms.filter((r) => !r.outdoor)) assert.ok(q.has(r.id), r.id);
    for (const list of q.values()) for (const s of list) assert.ok(s.p.flat().every(Number.isFinite));
    for (const r of l.rooms.filter((r) => !r.outdoor)) for (const s of q.get(r.id).filter((s) => !s.n[2] && s.p[2][2] > 3.9)) {
      const c = [0, 1].map((i) => s.p.reduce((t, p) => t + p[i], 0) / 4 + s.n[i] * 0.4);
      if (Math.hypot(s.p[1][0] - s.p[0][0], s.p[1][1] - s.p[0][1]) > 1) assert.equal(roomAt(l, c)?.id, r.id);
    }
  }
});
test("spread and middle stay in L-shaped rooms", () => {
  const L = { at: [[0, 0], [20, 0], [20, 5], [5, 5], [5, 20], [0, 20]] };
  for (let n = 1; n < 14; n++) { const s = spread(L, n); assert.equal(s.length, n); assert.equal(new Set(s.map(String)).size, n); s.forEach((p) => assert.ok(inside(p, L.at))); }
  assert.ok(inside(middle(L), L.at));
});
const st = (state, attributes = {}) => ({ state, attributes });
test("placing by area, groups, hidden and unplaced", () => {
  const hass = { states: { "light.a": st("on"), "light.b": st("off"), "light.grp": st("on", { entity_id: ["light.a"] }), "light.hid": st("on"), "light.lost": st("on"), "switch.christmas_1": st("on"), "switch.highlight_x": st("on"), "sensor.x": st("1") },
    entities: { "light.a": { area_id: "k9" }, "light.b": { device_id: "d" }, "light.hid": { hidden: true, area_id: "k9" }, "switch.christmas_1": { area_id: "study" } }, devices: { d: { area_id: "k9" } }, areas: { k9: { name: "Kitchen" } } };
  const r = placeDevices(plan, readDevices([{ entity: "lock.f", opening: "front_door" }], plan), hass);
  assert.deepEqual(r.placed.filter((d) => d.room === "kitchen").map((d) => d.entity), ["light.a", "light.b"]);
  assert.equal(r.placed.find((d) => d.entity === "lock.f").room, "hall");
  assert.equal(r.placed.find((d) => d.entity === "switch.christmas_1").room, "study");
  assert.deepEqual(r.unplaced.map((d) => d.entity), ["light.lost"]);
  assert.equal(placeDevices(plan, [], hass, { auto: false }).placed.length, 0);
  assert.throws(() => readDevices([{ entity: "light.a", room: "nope" }], plan), /no room nope/);
});
test("readings", () => {
  const read = (entity, s) => { const d = { entity, kind: kindOf(entity, s.attributes) }; const r = readState(d, { states: { [entity]: s } }); return [r]; };
  let [r, a] = read("light.a", st("on", { brightness: 128, supported_color_modes: ["brightness"] })); assert.equal(r.text, "50%");
  [r, a] = read("lock.a", st("locked")); assert.equal(r.level, "normal");
  [r, a] = read("lock.a", st("jammed")); assert.equal(r.level, "alarm");
  [r, a] = read("lock.a", st("unlocked"));
  [r, a] = read("cover.g", st("open", { device_class: "garage", current_position: 40 })); assert.equal(r.position, 0.4);
  [r, a] = read("light.a", st("unavailable")); assert.ok(r.missing);
  [r, a] = read("binary_sensor.w", st("on", { device_class: "moisture" })); assert.equal(r.level, "alarm");
  assert.equal(comfort(70), 0); assert.ok(comfort(30, "°C") > 0); assert.ok(comfort(48) < 0);
  assert.ok(findOpening(plan, "garage_door"));
});
test("a room across the yard keeps its own ground, parts and place", () => {
  const raw = structuredClone(SAMPLE_PLAN); const l = raw.levels.at(-1); const before = levelBounds(readPlan(raw).levels.at(-1));
  l.rooms.push({ id: "shed", away: true, at: [[200, 0], [210, 0], [210, 6], [200, 6]] });
  l.furniture = [...(l.furniture ?? []), { at: [199.5, 6], size: [11, 0.2], h: 1, z: 5 }, { at: [199, -1], size: [12, 8], z: 6, h: 2, shape: "roof" }];
  const level = readPlan(raw).levels.at(-1); assert.deepEqual(levelBounds(level), before);
  const q = levelQuads(level, 4).get("shed"); assert.equal(q.length, 9); assert.ok(q.every((s) => s.p.flat().every(Number.isFinite) && Math.abs(Math.hypot(...s.n) - 1) < 1e-9));
});
