// The 3D home: one reading for a room, power counted once, what is switched together, and alarms quieted one by one.
import assert from "node:assert/strict";
import { test } from "node:test";

const LIB = "../../../custom_components/control_room/frontend/";
const { placeDevices, roomClimate, roomWatts, together } = await import(`${LIB}libraries/home-3d/view/devices.js`);
const home = await import(`${LIB}libraries/home-3d/view/alarms.js`);
const pack = await import(`${LIB}libraries/dashboard/models/alarms.js`);
const { applyRenames } = await import(`${LIB}core/transforms.js`);
const { planRemoval } = await import(`${LIB}core/edits.js`);

test("a room has one temperature: its own choice, its thermostat, its first thermometer", () => {
  const devices = [{ entity: "climate.k", kind: "climate", room: "k" }, { entity: "sensor.probe", kind: "temperature", room: "k" }];
  const r = new Map([["climate.k", { value: 78 }], ["sensor.probe", { value: 42 }]]);
  assert.equal(roomClimate({ id: "k" }, devices, r).value, 78);
  assert.equal(roomClimate({ id: "k", temperature: "sensor.probe" }, devices, r).value, 42);
  r.set("climate.k", { value: undefined });
  assert.equal(roomClimate({ id: "k" }, devices, r).value, 42);
  assert.equal(roomClimate({ id: "other" }, devices, r), null);
});

test("a machine's own thermometer isn't also the room's", () => {
  const plan = { levels: [{ id: "l", rooms: [{ id: "k", name: "K", area: "k", at: [[0, 0], [9, 0], [9, 9], [0, 9]] }], walls: [] }] };
  const t = (s) => ({ state: s, attributes: { device_class: "temperature" } });
  const hass = { states: { "sensor.freezer_t": t("-4"), "sensor.room_t": t("70") }, entities: { "sensor.freezer_t": { area_id: "k" }, "sensor.room_t": { area_id: "k" } }, devices: {}, areas: {} };
  const { placed } = placeDevices(plan, [{ entity: "switch.freezer", kind: "machine", room: "k", temperature: "sensor.freezer_t" }], hass);
  assert.deepEqual(placed.map((d) => d.entity).sort(), ["sensor.room_t", "switch.freezer"]);
});

test("power is counted once, and a silent parent doesn't hide what is under it", () => {
  const devices = [{ entity: "a", kind: "power" }, { entity: "b", kind: "power", part_of: "a" }, { entity: "c", kind: "machine", watts: "w", part_of: "b" }];
  const sum = (a, b, c, list = devices) => roomWatts(list, new Map([["a", { watts: a }], ["b", { watts: b }], ["c", { watts: c }]]));
  assert.equal(sum(500, 300, 150), 500);
  assert.equal(sum(null, 300, 150), 300);
  assert.equal(sum(500, null, 150), 500);
  assert.equal(sum(null, null, 150), 150);
  assert.equal(sum(500, 300, 150, [devices[2]]), 150, "its circuit is in another room");
  assert.equal(sum(null, null, null), null);
  const loop = [{ entity: "a", kind: "power", part_of: "b" }, { entity: "b", kind: "power", part_of: "a" }];
  assert.equal(sum(null, null, 1, loop), null, "a circle ends");
});

test("a switch that only sounds like a light isn't switched with the others", () => {
  const list = [{ entity: "light.a", auto: true }, { entity: "switch.christmas", auto: true }, { entity: "switch.lamp" }, { entity: "light.b", bulk: false }];
  assert.deepEqual(together(list).map((d) => d.entity), ["light.a", "switch.lamp"]);
});

for (const [name, { applyQuiet, quietKey, readAlarms }] of Object.entries({ home, pack }))
  test(`quieting one door never quiets the other (${name})`, () => {
    const now = Date.parse("2026-12-30T12:00:00Z");
    const list = (...items) => readAlarms({ state: String(items.length), attributes: { items } }).items;
    const door = (n, more = {}) => ({ p: 2, sys: "Garage", msg: `Door ${n} open`, ...more });
    const entry = (key, n) => [{ key, name: `Garage: Door ${n} open`, at: "2026-12-30T11:00:00Z", until: "2026-12-30T13:00:00Z" }];
    const left = (items, quiet) => applyQuiet(items, quiet, now).active.map((i) => i.message);
    const both = list(door(1, { entity: "cover.one" }), door(2, { entity: "cover.two" }));
    assert.deepEqual(left(both, entry(quietKey(both[0]), 1)), ["Door 2 open"]);
    assert.deepEqual(left([both[1]], entry(quietKey(both[0]), 1)), ["Door 2 open"], "also when it is there alone");
    const bare = list(door(1), door(2));
    assert.deepEqual(left(bare, entry(quietKey(bare[0]), 1)), ["Door 2 open"], "without entities the words decide");
    assert.deepEqual(left(both, entry("Garage: Door # open", 1)), ["Door 2 open"], "as it was saved before");
    const [before, after] = [20, 21].map((m) => list({ p: 2, sys: "Garage", msg: `Open for ${m} min`, entity: "cover.one" })[0]);
    assert.equal(quietKey(before), quietKey(after), "how long it lasts is no news");
  });

const card = () => ({
  type: "custom:home-3d-card",
  plan: { levels: [{ id: "l", fixtures_entity: "light.old", fixtures: [{ name: "Bulb", at: [1, 2], entity: "light.old" }] }] },
  devices: [{ entity: "switch.freezer", at: [1, 1], temperature: "sensor.old" }, { entity: "light.old", at: [3, 3] }, { entity: "light.new", at: [4, 4] }],
  alarm_rooms: { "sensor.old": "k", Freezers: "k" },
  hide: ["sensor.old"],
});

test("renaming reaches every place on the 3D card, and never lists an entity twice", () => {
  const done = (from, to) => applyRenames({ views: [{ cards: [card()] }] }, [{ from, to }]).config.views[0].cards[0];
  const a = done("sensor.old", "sensor.newer");
  assert.equal(a.devices[0].temperature, "sensor.newer");
  assert.deepEqual(a.alarm_rooms, { "sensor.newer": "k", Freezers: "k" });
  assert.deepEqual(done("light.old", "light.new").devices.map((d) => [d.entity, d.at[0]]), [["switch.freezer", 1], ["light.new", 4]]);
});

test("taking an entity out keeps the house, the lamp and what else the device does", () => {
  const out = (id) => planRemoval({ views: [{ cards: [card()] }] }, id);
  const a = out("sensor.old").config.views[0].cards[0];
  assert.deepEqual(a.devices[0], { entity: "switch.freezer", at: [1, 1] });
  assert.deepEqual(a.alarm_rooms, { Freezers: "k" });
  const b = out("light.old");
  const [level] = b.config.views[0].cards[0].plan.levels;
  assert.deepEqual(level, { id: "l", fixtures: [{ name: "Bulb", at: [1, 2] }] });
  assert.deepEqual(b.config.views[0].cards[0].devices.map((d) => d.entity), ["switch.freezer", "light.new"]);
  assert.deepEqual(b.left, []);
});
