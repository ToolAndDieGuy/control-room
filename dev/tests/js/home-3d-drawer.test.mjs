// The 3D home's dots, drawer, music and speaking live: what shows, and what is refused.
import assert from "node:assert/strict";
import { test } from "node:test";

const LIB = "../../../custom_components/control_room/frontend/libraries/home-3d/view/";
const { worked } = await import(`${LIB}devices.js`);
const { USUAL, drawnAs, readDrawer, sparkline } = await import(`${LIB}drawer.js`);
const { foundMusic, playing, reached, readMusic, readPlayers } = await import(`${LIB}music.js`);
const { interrupted, places, reach, readTalk } = await import(`${LIB}talk.js`);
const { Draft } = await import(`${LIB}draft.js`);

test("only what can be worked has a dot, unless its entry says otherwise", () => {
  const dot = (entity, more) => worked({ entity, ...more });
  for (const id of ["light.a", "lock.a", "climate.a", "cover.a", "media_player.a", "input_boolean.a"]) assert.ok(dot(id), id);
  for (const id of ["sensor.a", "binary_sensor.a", "camera.a", "weather.a"]) assert.ok(!dot(id), id);
  assert.equal(dot("light.a", { dot: false }), false);
  assert.equal(dot("sensor.a", { dot: true }), true);
});

test("the drawer: the usual parts, a person's own list, and what it can't be", () => {
  assert.deepEqual(readDrawer().map((x) => x.part), USUAL);
  assert.deepEqual(readDrawer(["rooms", { entity: "sensor.a", graph: true }, { card: { type: "tile" } }]), [{ part: "rooms" }, { entity: "sensor.a", graph: true }, { card: { type: "tile" } }]);
  for (const bad of ["rooms", ["nonsense"], [{ entity: "no" }], [{ card: {} }]]) assert.throws(() => readDrawer(bad), /drawer/);
  assert.deepEqual(["scene.a", "switch.a", "sensor.a"].map(drawnAs), ["button", "switch", "reading"]);
  assert.match(sparkline([[0, 1], [1, 2], [2, 1]], 10, 10), /^M0\.0,8\.0L5\.0,2\.0L10\.0,8\.0$/);
  assert.equal(sparkline([[0, 1]]), "");
  const draft = new Draft({ type: "x" });
  draft.drawer(["rooms"], USUAL);
  assert.deepEqual(draft.config.drawer, ["rooms"]);
  draft.drawer([...USUAL], USUAL);
  assert.equal("drawer" in draft.config, false, "the usual needs no list");
});

const FULL = 8320575; // what a speaker of Music Assistant's can do, groups included
const CAST = 7796671; // the same without groups
const player = (state, name, more = {}) => ({ state, last_changed: "2027-01-01T10:00:00Z", attributes: { friendly_name: name, supported_features: FULL, ...more } });
const home = (states, more = {}) => ({ states, entities: Object.fromEntries(Object.keys(states).map((id) => [id, { platform: "music_assistant", ...more[id] }])), devices: {}, areas: { k: { name: "Kitchen" } } });

test("a speaker that is there twice shows once, as the one that can do most", () => {
  const hass = home({
    "media_player.a": player("off", "Kitchen speaker (MA)", { supported_features: CAST }),
    "media_player.a_2": player("idle", "Kitchen speaker (MA 2)", { volume_level: 0.4 }),
    "media_player.gone": player("unavailable", "Old one (MA)"),
    "media_player.screen": player("idle", "Display", { supported_features: 131840 }),
    "media_player.other": player("playing", "Not from there"),
  }, { "media_player.other": { platform: "cast" } });
  const list = readPlayers(hass, readMusic());
  assert.deepEqual(list.map((p) => [p.entity, p.name, p.volume]), [["media_player.a_2", "Kitchen speaker", 40]]);
  assert.deepEqual(readPlayers(hass, readMusic({ players: ["media_player.a"] })).map((p) => p.entity), ["media_player.a"], "a list of one's own is taken as it is");
  assert.deepEqual(readPlayers(hass, readMusic(false)), []);
  assert.throws(() => readMusic({ players: ["light.a"] }), /music/);
});

test("the bar shows what plays, a pause for a while, and then nothing", () => {
  const at = Date.parse("2027-01-01T10:01:00Z");
  const two = readPlayers(home({ "media_player.a": player("playing", "A", { media_duration: 200, media_position: 10, media_position_updated_at: "2027-01-01T10:00:30Z" }), "media_player.b": player("paused", "B") }), readMusic());
  assert.equal(playing(two, null, at).entity, "media_player.a");
  assert.equal(playing(two, "media_player.b", at).entity, "media_player.b", "the one picked by hand");
  assert.equal(playing([two[1]], null, at + 3600000), null);
  assert.equal(reached(two[0], at), 40);
  assert.deepEqual(foundMusic({ artists: [{ uri: "u1", name: "X", media_type: "artist" }], tracks: [{ uri: "u2", name: "Y", media_type: "track", artists: [{ name: "X" }] }] }).map((x) => x.by), ["Artist", "Song, X"]);
});

test("speaking live: rooms, everywhere as a group, and what goes on afterwards", () => {
  const cast = (state, name) => ({ state, attributes: { friendly_name: name, supported_features: 152461 } });
  const hass = {
    states: { "media_player.k": cast("off", "Kitchen speaker"), "media_player.b": cast("off", "Bedroom speaker"), "media_player.all": cast("off", "All of them"), "media_player.x": cast("unavailable", "Gone"), "media_player.ma": player("playing", "Kitchen speaker (MA)") },
    entities: { "media_player.k": { platform: "cast", area_id: "k" }, "media_player.b": { platform: "cast" }, "media_player.all": { platform: "cast", device_id: "g" }, "media_player.x": { platform: "cast" }, "media_player.ma": { platform: "music_assistant" } },
    devices: { g: { model: "Google Cast Group" } },
    areas: { k: { name: "Kitchen" } },
  };
  const talk = readTalk();
  const all = places(hass, talk);
  assert.deepEqual(all.map((p) => [p.name, p.speakers]), [["Bedroom speaker", ["media_player.b"]], ["Kitchen", ["media_player.k"]]]);
  assert.deepEqual(reach(all, [], talk, hass), ["media_player.b", "media_player.k"]);
  assert.deepEqual(reach(all, ["Kitchen"], talk, hass), ["media_player.k"]);
  const grouped = readTalk({ everywhere: "media_player.all", covers: ["media_player.k"] });
  assert.deepEqual(reach(all, [], grouped, hass), ["media_player.all", "media_player.b"]);
  const players = readPlayers(hass, readMusic());
  assert.deepEqual(interrupted(players, ["media_player.k"], talk, hass), ["media_player.ma"], "the same speaker by its other name");
  assert.deepEqual(interrupted(players, ["media_player.b"], talk, hass), []);
  assert.deepEqual(places(hass, readTalk(false)), []);
  assert.throws(() => readTalk({ volume: 300 }), /volume/);
});
