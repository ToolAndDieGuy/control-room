// What a wish becomes for each kind of entity, and how it's known that it happened.
import assert from "node:assert/strict";
import { test } from "node:test";

const F = "../../../custom_components/control_room/frontend/";
const { commandFor, isMet, isOn } = await import(`${F}core/commands.js`);
const pack = await import(`${F}libraries/dashboard/kit/on.js`);
const { usualTo } = await import(`${F}libraries/dashboard/kit/doing.js`);
const { default: control } = await import(`${F}services/control.js`);
const { withServices } = await import("./fake-home.mjs");

const at = (entity_id, state = "on", attributes = {}) => ({ entity_id, state, attributes, last_updated: "1" });

test("each kind of entity gets its own action", () => {
  const actions = [
    ["light.a", "off", "light.turn_off"],
    ["cover.a", "off", "cover.close_cover"],
    ["lock.a", "toggle", "lock.lock", "unlocked"],
    ["lock.a", "toggle", "lock.unlock", "locked"],
    ["script.a", "on", "script.turn_on"],
    ["scene.a", "run", "scene.turn_on"],
    ["automation.a", "run", "automation.trigger"],
    ["button.a", "toggle", "button.press"],
    ["vacuum.a", "off", "vacuum.return_to_base"],
    ["counter.a", "reset", "counter.reset"],
    ["update.a", "install", "update.install"],
    ["valve.a", "open", "valve.open_valve"],
    ["timer.a", "cancel", "timer.cancel"],
  ];
  for (const [id, to, action, state] of actions) assert.equal(commandFor(at(id, state), to)?.action, action, `${id} ${to}`);
  assert.equal(commandFor(at("sensor.a"), "off"), null, "a sensor can't be turned off");
  assert.equal(commandFor(at("light.a"), "lock"), null);
  assert.deepEqual(commandFor(at("climate.a", "heat"), "set", { mode: "cool" }).data, { hvac_mode: "cool" });
  assert.deepEqual(commandFor(at("input_datetime.a"), "set", { time: "13:00:00" }).data, { time: "13:00:00" });
  assert.deepEqual(commandFor(at("fan.a"), "set", 40).data, { percentage: 40 });
  assert.deepEqual(commandFor(at("script.a"), "run", { minutes: 5 }).data, { variables: { minutes: 5 } });
  assert.deepEqual(commandFor(at("script.a"), "run").data, {}, "nothing to give it");
});

test("it happened only when Home Assistant says so", () => {
  const off = commandFor(at("light.a"), "off").expect;
  assert.ok(isMet(off, at("light.a", "off")));
  assert.ok(!isMet(off, at("light.a", "unavailable")), "a light that vanished isn't off");
  const warmer = commandFor(at("climate.a", "heat"), "set", 68).expect;
  assert.ok(isMet(warmer, at("climate.a", "heat", { temperature: 68.2 })), "half degrees get rounded by some thermostats");
  assert.ok(!isMet(warmer, at("climate.a", "heat", { temperature: 66 })));
  const heat = commandFor(at("climate.a", "off"), "on").expect;
  assert.ok(isMet(heat, at("climate.a", "heat")) && !isMet(heat, at("climate.a", "off")) && !isMet(heat, at("climate.a", "unavailable")));
  const run = commandFor(at("script.a", "off"), "run").expect;
  const before = at("script.a", "off", { last_triggered: "a" });
  assert.ok(isMet(run, at("script.a", "off", { last_triggered: "b" }), before), "a script that ran in an instant");
  assert.ok(!isMet(run, before, before));
  const rain = { on: true, attribute: "media_content_id", contains: "Thunderstorm" };
  const player = (state, id) => at("media_player.a", state, { media_content_id: id });
  assert.ok(isMet(rain, player("playing", "rain/thunderstorm.mp3")));
  assert.ok(!isMet(rain, player("playing", "news.mp3")), "it plays, but something else");
  assert.ok(!isMet(rain, player("idle", "rain/thunderstorm.mp3")) && !isMet(rain, at("media_player.a", "unavailable")));
  assert.ok(isMet({ on: true }, at("media_player.a", "playing")), "and without a rule of its own, on is on");
});

test("the pack's own idea of “on” is the services' idea", () => {
  const states = ["on", "off", "open", "closed", "opening", "locked", "unlocked", "jammed", "playing", "paused", "idle", "standby", "cleaning", "docked", "heat", "cool", "home", "not_home", "active", "unavailable", "unknown", "0", "0.0", "-0.00", "0.4", "Standby", "Off", ""];
  for (const domain of ["light", "cover", "lock", "media_player", "climate", "vacuum", "timer", "person", "binary_sensor", "sensor", "input_select", "valve", "lawn_mower"]) {
    for (const state of states) assert.equal(pack.isOn(at(`${domain}.a`, state)), isOn(at(`${domain}.a`, state)), `${domain} ${state}`);
  }
  assert.deepEqual(["0.0", "Standby", "OFF", "0.4", "Level 1"].map((state) => isOn(at("sensor.a", state))), [false, false, false, true, true]);
  for (const id of ["button.a", "script.a", "lock.a", "cover.a", "counter.a", "light.a"]) assert.ok(commandFor(at(id), usualTo(id)), `the usual thing for ${id} exists`);
});

/** A house where one light answers and another doesn't. */
function house({ deaf = [], refuse = null, slowCover = false } = {}) {
  const states = { "light.a": at("light.a"), "light.b": at("light.b"), "cover.g": at("cover.g", "open") };
  return withServices([control], {
    "ha.getStates": ({ entityIds }) => Object.fromEntries(entityIds.map((id) => [id, states[id]])),
    "ha.callService": ({ service, target }) => {
      if (refuse) throw new Error(refuse);
      const id = target.entity_id;
      if (deaf.includes(id)) return;
      if (service === "close_cover") states[id] = at(id, slowCover ? "closing" : "closed");
      else states[id] = at(id, service.replace("turn_", ""));
    },
    "ha.waitFor": ({ entityId, test: ok, timeout }) =>
      new Promise((resolve) => {
        const end = Date.now() + Math.min(timeout, 60);
        const look = () => (ok(states[entityId]) ? resolve(states[entityId]) : Date.now() > end ? resolve(null) : setTimeout(look, 5));
        setTimeout(look, 5);
      }),
  });
}

test("a command says whether it really worked", async () => {
  assert.equal((await house().ask("control.run", { entity: "light.a", to: "off" })).result, "done");
  assert.equal((await house({ deaf: ["light.a"] }).ask("control.run", { entity: "light.a", to: "off" })).result, "no_response");
  const refused = await house({ refuse: "Not allowed" }).ask("control.run", { entity: "light.a", to: "off" });
  assert.deepEqual([refused.result, refused.text], ["failed", "Not allowed"]);
  assert.equal((await house({ slowCover: true }).ask("control.run", { entity: "cover.g", to: "close" })).result, "unfinished", "it began and never got there");
  await assert.rejects(house().ask("control.run", { entity: "light.nope" }), /doesn't exist/);
});

/** A speaker that a script gets playing: `wakes` ms after it was asked, or never. The script goes on while it plays. */
function speaker({ state = "idle", script = "off", wakes = 10 } = {}) {
  const calls = [];
  const states = { "media_player.a": at("media_player.a", state), "script.rain": at("script.rain", script) };
  const home = withServices([control], {
    "ha.getStates": ({ entityIds }) => Object.fromEntries(entityIds.map((id) => [id, states[id]])),
    "ha.callService": ({ domain, service, target, data }) => {
      calls.push([`${domain}.${service}`, target.entity_id, data]);
      if (service === "turn_off") states["script.rain"] = at("script.rain", "off");
      if (service !== "turn_on" || states["script.rain"].state === "on") return; // one at a time: Home Assistant ignores a second start
      states["script.rain"] = at("script.rain", "on");
      if (wakes !== null) setTimeout(() => (states["media_player.a"] = { ...at("media_player.a", "playing", { media_content_id: "Thunderstorm.mp3" }), last_updated: "2" }), wakes);
    },
    "ha.waitFor": ({ entityId, test: ok }) =>
      new Promise((resolve) => {
        const end = Date.now() + 80;
        const look = () => (ok(states[entityId]) ? resolve(states[entityId]) : Date.now() > end ? resolve(null) : setTimeout(look, 5));
        look();
      }),
  });
  const ask = (more = {}) => home.ask("control.start", { entity: "media_player.a", by: "script.rain", when: { attribute: "media_content_id", contains: "thunder" }, ...more });
  return { ask, calls, states };
}

test("a thing with a start of its own has started once it's really on, not when its script has", async () => {
  const quick = speaker();
  assert.equal((await quick.ask({ data: { volume: 3 } })).result, "done");
  assert.equal(quick.states["media_player.a"].state, "playing");
  assert.deepEqual(quick.calls, [["script.turn_on", "script.rain", { variables: { volume: 3 } }]]);
  assert.equal((await speaker({ wakes: null }).ask()).result, "no_response", "its script ran, and the speaker stayed quiet");
  assert.equal((await speaker({ state: "unavailable" }).ask()).result, "done", "one that isn't reporting may still wake up");
});

test("a start script that's still busy with last time is ended first", async () => {
  const lingering = speaker({ script: "on" });
  assert.equal((await lingering.ask()).result, "done");
  assert.deepEqual(lingering.calls.map(([action]) => action), ["script.turn_off", "script.turn_on"]);
  const again = speaker({ state: "playing", script: "on" });
  assert.equal((await again.ask({ again: true })).result, "done", "started afresh, though it said it was on");
  assert.deepEqual(again.calls.map(([action]) => action), ["script.turn_off", "script.turn_on"]);
  await assert.rejects(speaker().ask({ by: "script.gone" }), /script.gone doesn't exist/);
});

test("several at once, each with its own answer", async () => {
  const answers = await house({ deaf: ["light.b"] }).ask("control.many", { items: [{ entity: "light.a", to: "off" }, { entity: "light.b", to: "off" }, { entity: "light.zz", to: "off" }] });
  assert.deepEqual(answers.map((a) => [a.entity, a.result]), [["light.a", "done"], ["light.b", "no_response"], ["light.zz", "failed"]]);
});
