// The services the cards use: history gathered into few questions, timed actions, functions, updates, putting away.
import assert from "node:assert/strict";
import { test } from "node:test";

const F = "../../../custom_components/control_room/frontend/services/";
const { withServices } = await import("./fake-home.mjs");
const { default: history, held, thin } = await import(`${F}history.js`);
const { default: later } = await import(`${F}later.js`);
const { default: functions } = await import(`${F}functions.js`);
const { default: updates } = await import(`${F}updates.js`);
const { default: control } = await import(`${F}control.js`);
const { default: mine } = await import(`${F}mine.js`);
const { default: maintenance } = await import(`${F}maintenance.js`);

test("thinning keeps the peaks its averages hide", () => {
  const series = Array.from({ length: 100 }, (_, i) => [i * 1000, i === 57 ? 90 : 10]);
  const few = thin(series, 10);
  assert.equal(few.length, 10);
  assert.equal(Math.max(...few.map(([, , , high]) => high)), 90);
  assert.equal(thin(series, 200), series, "short series stay as they are");
});

test("a steady value isn't a gap, silence is", () => {
  const h = 3600;
  const rows = [{ s: "20", lu: 0 }, { s: "unavailable", lu: 2 * h }, { s: "21", lu: 4 * h }];
  const out = held(rows, 0, 5 * h * 1000);
  const between = (from, to) => out.filter(([t]) => t >= from * h * 1000 && t < to * h * 1000).length;
  assert.equal(between(0, 2), 12);
  assert.equal(between(2, 4), 0);
  assert.equal(between(4, 5), 6);
});

test("thirty little graphs are one question, and the answer is kept", async () => {
  const now = Date.now();
  const { ask, calls } = withServices([history], {
    "ha.callWS": ({ statistic_ids: ids }) => Object.fromEntries((ids ?? []).map((id) => [id, [0, 1, 2].map((i) => ({ start: now - (3 - i) * 300000, end: now - (2 - i) * 300000, mean: i, min: i - 1, max: i + 1 }))])),
  });
  const asked = await Promise.all(Array.from({ length: 30 }, (_, i) => ask("history.trend", { entities: [`sensor.s${i}`], hours: 24 })));
  assert.equal(calls.length, 1);
  assert.equal(calls[0][1].statistic_ids.length, 30);
  assert.deepEqual(asked[4]["sensor.s4"].map(([, v, lo, hi]) => [v, lo, hi]), [[0, -1, 1], [1, 0, 2], [2, 1, 3]]);
  await ask("history.trend", { entities: ["sensor.s4", "sensor.s5"], hours: 24 });
  assert.equal(calls.length, 1, "asked again within minutes: nothing goes out");
});

test("what has no statistics comes from the full history", async () => {
  const { ask, calls } = withServices([history], {
    "ha.callWS": ({ type }) => (type.startsWith("recorder/") ? {} : { "sensor.x": [{ s: "5", lu: Date.now() / 1000 - 1800 }] }),
  });
  const got = await ask("history.trend", { entities: ["sensor.x"], hours: 6 });
  assert.deepEqual(calls.map(([, m]) => m.type), ["recorder/statistics_during_period", "history/history_during_period"]);
  assert.equal(got["sensor.x"][0][1], 5);
});

test("a failed question isn't kept", async () => {
  let fail = true;
  const { ask } = withServices([history], {
    "ha.callWS": () => {
      if (fail) throw new Error("busy");
      return { "binary_sensor.a": [{ s: "on", lu: 1 }] };
    },
  });
  await assert.rejects(ask("history.states", { entities: ["binary_sensor.a"], hours: 1 }), /busy/);
  fail = false;
  assert.equal((await ask("history.states", { entities: ["binary_sensor.a"], hours: 1 }))["binary_sensor.a"].length, 1);
});

test("“off in 30 minutes” becomes a timed action that's dropped when it's off already", async () => {
  const { ask, calls } = withServices([later], {
    "ha.callWS": (m) => m,
    "ha.getStates": () => ({ "light.a": { entity_id: "light.a", state: "on", attributes: {} } }),
  });
  await ask("later.add", { entity: "light.a", to: "off", at: Date.now() + 1800000, name: "Turn off the lamp" });
  const sent = calls.at(-1)[1];
  assert.equal(sent.action, "light.turn_off");
  assert.deepEqual(sent.target, { entity_id: ["light.a"] });
  assert.deepEqual(sent.drop_when, { entity_id: "light.a", state: "off" });
  assert.equal(sent.catch_up, true, "ending something is still right after a restart");
  await ask("later.add", { entity: "light.a", to: "on", at: Date.now() + 1800000 });
  assert.equal(calls.at(-1)[1].catch_up, false, "starting something hours late isn't");
  await assert.rejects(ask("later.add", { entity: "light.a", at: "soon" }), /needs a time/);
});

test("pausing a function for a while replaces the resume that was waiting", async () => {
  const waiting = [{ id: "old", action: "functions_board.resume", target: { entity_id: ["switch.f_pause"] } }];
  const { ask, calls } = withServices([functions], {
    "control.run": () => ({ result: "done" }),
    "control.call": () => ({ result: "done" }),
    "later.add": (p) => p,
    "later.cancel": () => ({}),
    "home.state": () => ({ later: waiting }),
  });
  await ask("functions.pause", { pause: "switch.f_pause", name: "Hot water", until: 5 });
  assert.deepEqual(calls.map(([name]) => name), ["control.call", "home.state", "later.cancel", "later.add"]);
  assert.deepEqual([calls[0][1].action, calls[0][1].data], ["functions_board.pause", { hold: "control_room" }]);
  const add = calls.at(-1)[1];
  assert.deepEqual(add.data, { hold: "control_room" }, "it lets go of its own hold, not of anyone else's");
  assert.deepEqual([add.action, add.name, add.catchUp, add.dropWhen.state], ["functions_board.resume", "Resume Hot water", true, "off"]);
  await assert.rejects(ask("functions.pause", { pause: null }), /no Pause switch/);
});

test("a refused pause sets no timer", async () => {
  const { ask, calls } = withServices([functions], {
    "control.run": () => ({}),
    "control.call": () => ({ result: "failed", text: "no" }),
    "later.add": () => ({}),
    "later.cancel": () => ({}),
    "home.state": () => ({ later: [] }),
  });
  assert.equal((await ask("functions.pause", { pause: "switch.f", until: 5 })).result, "failed");
  assert.deepEqual(calls.map(([name]) => name), ["control.call"]);
});

test("an update is backed up first only when it can be, and a restart that cuts the line is a restart", async () => {
  const make = (features, restart = () => {}) => {
    const states = { "update.a": { entity_id: "update.a", state: "on", attributes: { supported_features: features } } };
    return withServices([control, updates], {
      "ha.getStates": () => states,
      "ha.callService": (p) => (p.service === "restart" ? restart() : (states["update.a"] = { ...states["update.a"], state: "off" })),
      "ha.waitFor": ({ test: ok }) => (ok(states["update.a"]) ? states["update.a"] : null),
      "ha.callWS": () => ({ issues: [{ issue_id: "restart_required_1", domain: "hacs", translation_placeholders: { name: "Mushroom" } }, { issue_id: "other", domain: "x" }, { issue_id: "restart_required_2", ignored: true }] }),
    });
  };
  const install = async (features) => {
    const { ask, calls } = make(features);
    await ask("updates.install", { entity: "update.a" });
    return calls.find(([name]) => name === "ha.callService")[1].data;
  };
  assert.deepEqual(await install(1 | 8), { backup: true });
  assert.deepEqual(await install(1), {});
  await assert.rejects(make(0).ask("updates.install", { entity: "update.a" }), /can't be installed/);
  assert.deepEqual(await make(1).ask("updates.waiting"), [{ name: "Mushroom" }]);
  const cut = () => {
    throw new Error("Connection lost");
  };
  const bad = () => {
    throw new Error("The configuration is not valid");
  };
  assert.equal((await make(1, cut).ask("updates.restart")).result, "sent");
  assert.deepEqual((await make(1, bad).ask("updates.restart")).result, "failed");
});

test("what one person's dashboard remembers is written once, not on every change", async () => {
  const { ask, calls } = withServices([mine], { "ha.callWS": ({ type }) => (type.endsWith("get_user_data") ? { value: { a: 1 } } : null) });
  assert.equal(await ask("mine.get", { key: "a" }), 1);
  await ask("mine.set", { key: "b", value: 2 });
  await ask("mine.set", { key: "a", value: null });
  await ask("mine.set", { key: "b", value: 3 });
  await new Promise((r) => setTimeout(r, 500));
  const written = calls.filter(([, m]) => m.type.endsWith("set_user_data"));
  assert.equal(written.length, 1);
  assert.deepEqual(written[0][1].value, { b: 3 });
});

test("a whole device is put away in one go: the label on each, its tiles in one save", async () => {
  const labels = { "sensor.a": [], "sensor.b": ["other"] };
  const config = { views: [{ sections: [{ cards: [{ type: "tile", entity: "sensor.a" }, { type: "tile", entity: "sensor.b" }, { type: "tile", entity: "sensor.c" }] }] }] };
  const saves = [];
  const { ask } = withServices([maintenance], {
    "ha.callWS": (m) => {
      if (m.type === "config/label_registry/list") return [{ label_id: "parked" }];
      if (m.type === "config/entity_registry/get") {
        if (!labels[m.entity_id]) throw new Error("not found");
        return { labels: labels[m.entity_id] };
      }
      if (m.type === "config/entity_registry/update") return void (labels[m.entity_id] = m.labels);
      return { counts: {}, parked: { members: Object.entries(labels).filter(([, l]) => l.includes("parked")).map(([entity_id]) => ({ entity_id })) } };
    },
    "ha.subscribe": () => ({ unsubscribe() {} }),
    "dashboard.load": () => ({ config, hash: "h", urlPath: "x" }),
    "dashboard.save": (p) => (saves.push(p), { hash: "i", backup: { id: "b" } }),
    "settings.get": () => ({ parked_label: "parked", exclude_paths: [] }),
    "settings.update": () => ({}),
  });
  const done = await ask("maintenance.park", { entityIds: ["sensor.a", "sensor.b", "sensor.gone"], name: "Old remote" });
  assert.deepEqual(labels, { "sensor.a": ["parked"], "sensor.b": ["other", "parked"] });
  assert.equal(done.hidden, 2);
  assert.equal(saves.length, 1);
  assert.equal(saves[0].reason, "Put Old remote away");
  const cards = saves[0].config.views[0].sections[0].cards;
  assert.deepEqual(cards.map((c) => Boolean(c.visibility)), [true, true, false]);
  await assert.rejects(ask("maintenance.park", { entityIds: ["sensor.gone"], name: "Gone" }), /can't carry a label/);
});
