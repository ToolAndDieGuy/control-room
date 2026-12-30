// From an alarm to the device in the 3D home, and back.
import assert from "node:assert/strict";
import { test } from "node:test";

const F = "../../../custom_components/control_room/frontend/";
const { withServices } = await import("./fake-home.mjs");
const { default: places, homeCards, placeIn } = await import(`${F}services/places.js`);
const { default: dashboard } = await import(`${F}services/dashboard.js`);

const plan = { levels: [{ id: "main", rooms: [{ id: "kitchen", name: "Kitchen" }, { id: "den", name: "Den", area: "study" }] }] };
const card = {
  type: "custom:home-3d-card",
  plan,
  devices: [{ entity: "lock.front", opening: "front" }, { entity: "switch.freezer", room: "kitchen", power: "sensor.freezer_power" }, { entity: "sensor.lost" }],
  alarm_rooms: { Mailbox: false, Freezers: "den" },
};
const hass = {
  panels: {
    lovelace: { component_name: "lovelace", url_path: "lovelace", title: null },
    house: { component_name: "lovelace", url_path: "house", title: "House" },
    empty: { component_name: "lovelace", url_path: "empty", title: "Empty" },
    config: { component_name: "config", url_path: "config" },
  },
  entities: { "sensor.lock_battery": { device_id: "d1" }, "lock.front": { device_id: "d1" }, "light.lamp": { area_id: "study" }, "light.shed": { area_id: "shed" } },
  devices: { d1: { area_id: null } },
  areas: { study: { name: "Study" }, shed: { name: "Shed" } },
};

test("a place is found the way the card finds it", () => {
  const at = (entities, system) => placeIn(card, { entities, system }, hass);
  assert.deepEqual(at(["lock.front"]), { entity: "lock.front", room: null }, "the card knows the room beside a door");
  assert.deepEqual(at(["sensor.freezer_power"]), { entity: "switch.freezer", room: "kitchen" }, "a part of a device");
  assert.deepEqual(at(["sensor.lock_battery"]), { entity: "lock.front", room: null }, "a battery is where its device is");
  assert.deepEqual(at(["light.lamp"]), { entity: "light.lamp", room: "den" }, "by its area");
  assert.deepEqual(at([], "Freezers"), { entity: null, room: "den" });
  assert.equal(at(["light.lamp"], "Mailbox"), null, "said to be nowhere");
  assert.equal(at(["light.shed"]), null);
  assert.equal(at(["sensor.lost"]), null, "listed, but without a place");
  assert.equal(at([], "Other"), null);
});

test("cards are found in views, stacks and sections; one without a plan is an invented house", () => {
  const config = { views: [{ cards: [{ type: "vertical-stack", cards: [card] }] }, { path: "home", title: "Home", sections: [{ cards: [card] }] }, { cards: [{ type: "custom:home-3d-card" }] }] };
  assert.deepEqual(homeCards(config).map(({ view, title }) => [view, title]), [[0, null], ["home", "Home"]]);
  assert.deepEqual(homeCards(undefined), []);
});

test("finding asks each dashboard once, and nothing it opens is in the address", async () => {
  const went = [];
  const { ask, calls } = withServices([places, dashboard], {
    "ha.getHass": () => hass,
    "ha.callWS": ({ url_path: url }) => {
      if (url === "empty") throw new Error("no config");
      return { views: url === "house" ? [{ title: "3D", path: "3d", cards: [card] }] : [{ cards: [] }] };
    },
    "settings.get": () => ({}),
    "backups.create": () => ({}),
    "nav.openHA": ({ path }) => went.push(path),
    "nav.back": () => went.push("back"),
  });
  const found = await ask("places.find", { entities: ["light.lamp"] });
  assert.deepEqual(found, [{ path: "/house/3d", title: "House", entity: "light.lamp", room: "den" }]);
  await ask("places.find", { system: "Freezers" });
  assert.equal(calls.filter(([name]) => name === "ha.callWS").length, 3);
  assert.deepEqual(await ask("places.show", { entities: ["light.lamp"] }), { path: "/house/3d" });
  assert.deepEqual(went, ["/house/3d"]);
  await assert.rejects(ask("places.show", { entities: ["light.shed"] }), /no place/);
  await assert.rejects(ask("places.find", {}), /needs/);
  assert.equal(await ask("places.back"), false, "not on that page: there is nothing to go back from");
});
