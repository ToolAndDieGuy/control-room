// What the cards work out, each on its own: no page, no Home Assistant.
import assert from "node:assert/strict";
import { test } from "node:test";

const M = "../../../custom_components/control_room/frontend/libraries/dashboard/models/";
const { fakeHass } = await import("./fake-home.mjs");
const { chain } = await import(`${M}chain.js`);
const { facts } = await import(`${M}facts.js`);
const { line, outlook, sinceReset } = await import(`${M}outlook.js`);
const { againstUsual, runs, stretches } = await import(`${M}runs.js`);
const { drain, leftText } = await import(`${M}batteries.js`);
const { job, urgency } = await import(`${M}upkeep.js`);
const { nextOf, upcoming } = await import(`${M}next.js`);
const { cameBack, lastHeard, pulse, survey } = await import(`${M}health.js`);
const { byDay, entries, realChanges } = await import(`${M}log.js`);
const { month } = await import(`${M}month.js`);
const { cellEntity, cellNumber, columnSums, sortRows } = await import(`${M}table.js`);
const { step, updateOf } = await import(`${M}updates.js`);
const { cameOn, visit } = await import(`${M}visit.js`);
const { daylight, headsUp, usualRules, weekRange } = await import(`${M}weather.js`);
const { functionsOf, standing } = await import(`${M}functions.js`);
const { room } = await import(`${M}room.js`);

const MIN = 60000;
const H = 60 * MIN;
const D = 24 * H;
const NOON = new Date(2026, 11, 26, 12, 0).getTime();
const alarm = (system, level, view = null) => ({ system, level, view, p: { alarm: 1, warning: 2, advisory: 3 }[level] });

test("a chain says where to start, and what only suffers from it", () => {
  const layers = ["Power", "Router", "Internet", "Zigbee"].map((name) => ({ name, alarms: [name] }));
  const roles = (items) => chain(layers, items).layers.map((l) => l.role);
  assert.deepEqual(roles([alarm("Router", "alarm"), alarm("Internet", "alarm")]), ["ok", "start", "because", "ok"]);
  assert.deepEqual(roles([alarm("Router", "warning"), alarm("Zigbee", "alarm")]), ["ok", "start", "ok", "own"], "a mere warning brings nothing down");
  assert.deepEqual(roles([alarm("Internet", "advisory")]), ["ok", "ok", "advisory", "ok"]);
  assert.equal(chain(layers, []).start, null);
});

test("facts: a state, or how many fit", () => {
  const hass = fakeHass({ "light.a": {}, "light.b": {}, "light.c": { state: "off" }, "counter.x": { state: "0", labels: ["reminders"] }, "sensor.v": { state: "248", attrs: { unit_of_measurement: "V" } } });
  const say = (list) => facts(hass, list).map((f) => f.text);
  assert.deepEqual(say(["sensor.v", { domain: "light", state: "on", name: "lights on" }]), ["248 V", "2 lights on"]);
  assert.deepEqual(say([{ label: "reminders", state: "0", name: "due", zero: "nothing due" }]), ["1 due"]);
  assert.deepEqual(say([{ domain: "light", state: "off", name: "lights off" }]), ["1 light off"]);
  assert.deepEqual(say([{ label: "reminders", state: "5", name: "due", zero: "nothing due" }, { domain: "lock", state: "unlocked", name: "unlocked" }, "sensor.nope"]), ["nothing due"]);
});

test("where a number is heading, only when it really is", () => {
  const rise = Array.from({ length: 25 }, (_, i) => [NOON - (24 - i) * 5 * MIN, 900 + i * 4]);
  const up = outlook(rise, 996, { high: 1000, high_warning: 1200 }, { now: NOON });
  assert.equal(up.direction, "rising");
  assert.equal(up.reaches.at, 1000);
  assert.ok(Math.abs(up.reaches.inMs - 5 * MIN) < MIN);
  assert.equal(outlook(rise.map(([t, v]) => [t, 2000 - v]), 1004, { high: 1100 }, { now: NOON }).reaches, null, "falling: no upper limit ahead");
  const noise = rise.map(([t], i) => [t, 900 + (i % 2) * 60]);
  assert.equal(outlook(noise, 930, { high: 1000 }, { now: NOON }).reaches, null);
  assert.equal(outlook([], 5, {}, { now: NOON }).direction, "steady");
  assert.equal(outlook(rise.map(([t]) => [t, 0]), 0, { high: 5 }, { now: NOON }).direction, "steady", "nothing stays nothing");
  assert.ok(line([[0, 1], [H, 2]]) === null, "two points say nothing");
});

test("a level counts from when it was last emptied", () => {
  const saw = [...Array.from({ length: 20 }, (_, i) => [i * H, i * 5]), ...Array.from({ length: 8 }, (_, i) => [(20 + i) * H, i * 5])];
  assert.equal(sinceReset(saw).length, 8);
  assert.equal(sinceReset(saw.slice(0, 20)).length, 20);
});

test("runs: how often, how long, and a gap in the reports isn't an end", () => {
  const states = [{ t: 0, s: "off" }, { t: 10, s: "on" }, { t: 20, s: "unavailable" }, { t: 25, s: "on" }, { t: 40, s: "off" }, { t: 80, s: "on" }];
  const r = runs(states, { start: 0, end: 100 });
  assert.equal(r.runs, 2);
  assert.equal(r.on, 45);
  assert.equal(r.last.going, true);
  assert.equal(r.known, 95);
  assert.equal(stretches([{ t: 0, s: "a" }, { t: 5, s: "a" }, { t: 9, s: "b" }], 0, 20).length, 2);
});

test("unusual is measured against the days before", () => {
  const states = [];
  for (let d = 8; d >= 1; d -= 1) for (let h = 0; h < 24; h += 2) states.push({ t: NOON - d * D + h * H, s: "on" }, { t: NOON - d * D + h * H + (d === 1 ? 110 : 40) * MIN, s: "off" });
  const seen = againstUsual(states, { now: NOON });
  assert.equal(seen.odd, "more");
  assert.ok(Math.abs(seen.usual.share - 1 / 3) < 0.02);
  assert.equal(againstUsual(states.slice(-20), { now: NOON }).usual, null, "too few days to say");
});

test("a battery's own pace says how long it has; a new one starts over", () => {
  const days = Array.from({ length: 40 }, (_, i) => ({ t: NOON - (40 - i) * D, mean: 80 - i }));
  assert.equal(Math.round(drain(days, 40, 10).daysLeft), 30);
  const swapped = [...days, ...Array.from({ length: 10 }, (_, i) => ({ t: NOON + i * D, mean: 100 - i * 0.05 }))];
  assert.equal(drain(swapped, 99.5, 10).daysLeft, null, "barely moving: no date");
  assert.equal(drain(days.slice(0, 5), 76, 10), null, "too short to say");
  assert.deepEqual([null, 1, 9, 21, 100, 900].map(leftText), ["", "about a day left", "about 9 days left", "about 3 weeks left", "about 3 months left", "years left"]);
});

test("upkeep: counters, dates and levels all say when", () => {
  const counter = { state: "9", attributes: { initial: 180 } };
  const left = job({ entity: "counter.filter" }, counter, { now: NOON });
  assert.deepEqual([left.days, left.every, Math.round(left.share * 100)], [9, 180, 95]);
  assert.equal(urgency(left), "soon");
  assert.equal(urgency(job({ entity: "counter.filter" }, { state: "0", attributes: { initial: 180 } })), "due");
  assert.equal(urgency(job({ entity: "counter.filter" }, { state: "100", attributes: { initial: 180 } })), "fine");
  const paid = job({ entity: "input_datetime.vpn" }, { state: "2027-01-10", attributes: { has_date: true } }, { now: NOON });
  assert.equal(Math.floor(paid.days), 14);
  assert.equal(urgency(paid, { soonDays: 30 }), "soon");
  const drawer = Array.from({ length: 49 }, (_, i) => [NOON - (48 - i) * H, 30 + i]);
  const full = job({ entity: "sensor.drawer", full: 100 }, { state: "78", attributes: {} }, { series: drawer, now: NOON });
  assert.ok(Math.abs(full.days - 22 / 24) < 0.05);
  assert.equal(urgency(full), "soon");
  const low = job({ entity: "sensor.litter", empty: 30 }, { state: "28", attributes: {} });
  assert.equal(urgency(low), "due");
  assert.equal(urgency(job({ entity: "sensor.gone" }, null)), "unknown");
});

test("what's next, whatever knows about it", () => {
  const at = (h) => new Date(NOON + h * H).toISOString();
  const s = (entity_id, state, attributes = {}) => ({ entity_id, state, attributes });
  assert.equal(nextOf(s("timer.a", "active", { finishes_at: at(1) }), NOON).what, "ends");
  assert.equal(nextOf(s("timer.a", "idle", {}), NOON), null);
  assert.equal(nextOf(s("schedule.a", "off", { next_event: at(2) }), NOON).what, "starts");
  assert.equal(nextOf(s("sun.sun", "above_horizon", { next_rising: at(20), next_setting: at(5) }), NOON).message, "Sunset");
  assert.equal(new Date(nextOf(s("input_datetime.a", "09:30:00", { has_time: true, has_date: false }), NOON).at).getDate(), 27, "that time is past today: tomorrow");
  assert.equal(nextOf(s("sensor.a", "21.5"), NOON), null, "a number isn't a time");
  const list = upcoming([{ state: s("sensor.a", at(30)) }, { state: s("schedule.a", "on", { next_event: at(2) }) }, { state: s("sensor.b", at(24 * 90)) }, { state: undefined }], { now: NOON });
  assert.deepEqual(list.map((e) => e.state.entity_id), ["schedule.a", "sensor.a"]);
});

test("health: a device is one line, a whole integration one too", () => {
  const gone = { state: "unavailable", changed: "2026-12-20T00:00:00Z" };
  const hass = fakeHass({
    "sensor.remote_a": { ...gone, device: "Remote" },
    "sensor.remote_b": { ...gone, device: "Remote" },
    "sensor.plug_power": { ...gone, device: "Plug", labels: ["watched"] },
    "switch.plug": { ...gone, device: "Plug" },
    "sensor.tv_app": { ...gone, device: "TV" },
    "media_player.tv": { state: "off", device: "TV" },
    "light.x1": { ...gone, device: "X1", platform: "sonoff" },
    "light.x2": { ...gone, device: "X2", platform: "sonoff" },
    "sensor.lone": { ...gone },
    "switch.tree": { ...gone, labels: ["parked"], device: "Tree" },
    "switch.candles": { state: "off", labels: ["parked"], device: "Candles" },
    "sensor.phone": { ...gone, device: "Phone", platform: "mobile_app" },
  });
  const seen = survey(hass, { watched: "watched", leaveOut: (id) => id === "sensor.phone" });
  assert.equal(seen.silent[0].name, "Plug", "what's watched first");
  assert.deepEqual(seen.silent.map((g) => g.name).sort(), ["Plug", "Remote", "sensor.lone", "sonoff"]);
  assert.equal(seen.silent.find((g) => g.kind === "integration").inside.length, 2);
  assert.deepEqual(seen.partly.map((g) => [g.name, g.ids.length, g.total]), [["TV", 1, 2]]);
  assert.deepEqual(seen.back.map((g) => g.name), ["Candles"], "put away, and here again");
  assert.notEqual(pulse(hass.states), pulse({ ...hass.states, "sensor.lone": { state: "5" } }));
  assert.equal(lastHeard([{ t: 1, s: "5" }, { t: 9, s: "unavailable" }, { t: 12, s: "unknown" }]), 9);
  assert.equal(lastHeard([{ t: 1, s: "unavailable" }]), null);
});

test("what was put away is news for two days when it's back, not all season", () => {
  const back = (hours) => cameBack([{ t: NOON - 9 * D, s: "unavailable" }, { t: NOON - hours * H, s: "off" }, { t: NOON - H / 2, s: "on" }], NOON);
  assert.equal(back(5), NOON - 5 * H);
  assert.equal(back(60), null, "that's three days old");
  assert.equal(cameBack([{ t: NOON - 9 * D, s: "on" }, { t: NOON - H, s: "off" }], NOON), null, "never gone");
  assert.equal(cameBack([{ t: NOON - 5 * H, s: "off" }, { t: NOON - 3 * H, s: "unavailable" }, { t: NOON - 2.9 * H, s: "off" }], NOON), null, "a hiccup isn't being away");
});

test("log: a flickering sensor is one line, a door's visits stay apart", () => {
  const e = (minutes, entity, state) => ({ t: NOON - minutes * MIN, entity, state, name: entity });
  const eye = Array.from({ length: 20 }, (_, i) => e(10 + i, "eye", i % 2 ? "on" : "off"));
  const door = [e(12, "door", "off"), e(20, "door", "on"), e(200, "door", "off"), e(204, "door", "on")];
  const all = entries([...eye, ...door].sort((a, b) => b.t - a.t), [{ id: "1", at: new Date(NOON - 15 * MIN).toISOString(), text: "Salted the steps", kind: "note" }, { id: "2", at: new Date(NOON - 9 * D).toISOString(), text: "Old", kind: "note" }], { since: NOON - D });
  assert.deepEqual(all.map((x) => [x.entity ?? x.text, x.n]), [["eye", 20], ["door", 1], ["Salted the steps", 1], ["door", 1], ["door", 1], ["door", 1]]);
  assert.equal(all[0].t - all[0].first, 19 * MIN);
  assert.equal(byDay(all, () => 0).length, 1);
});

test("log: a restart isn't news, a long silence is", () => {
  const e = (minutes, state) => ({ t: NOON - minutes * MIN, entity: "door", state, name: "Door" });
  const was = (minutes, s) => ({ t: NOON - minutes * MIN, s });
  const past = { door: [was(1440, "off"), was(300, "unavailable"), was(299, "off"), was(200, "on"), was(190, "off"), was(100, "unavailable"), was(60, "off")] };
  const events = [e(60, "off"), e(100, "unavailable"), e(190, "off"), e(200, "on"), e(299, "off"), e(300, "unavailable")];
  assert.deepEqual(realChanges(events, past).map((x) => [Math.round((NOON - x.t) / MIN), x.state, x.back ?? false]), [[60, "off", true], [100, "unavailable", false], [190, "off", false], [200, "on", false]]);
  assert.equal(realChanges(events, {}).length, 6, "without its history, everything is told");
  assert.equal(realChanges([{ t: NOON, entity: "automation.a", state: null }], { "automation.a": past.door }).length, 1);
  // its backups say "blocked" while Home Assistant starts, which the logbook leaves out, and "idle" again after that
  const restart = { door: [was(1440, "idle"), was(61, "blocked"), was(60, "idle")] };
  assert.equal(realChanges([e(60, "idle")], restart).length, 1);
  assert.equal(realChanges([e(60, "idle")], restart, [NOON - 60.5 * MIN]).length, 0, "back as it was before the start");
  assert.equal(realChanges([e(60, "failed")], restart, [NOON - 60.5 * MIN]).length, 1, "something else is news");
  assert.deepEqual(realChanges([e(1, "opening"), e(20, "closed"), e(21, "closing")]).map((x) => x.state), ["opening", "closed"], "on its way is only news while it is");
  assert.equal(realChanges([e(5, "unavailable")], { door: [was(1440, "off"), was(5, "unavailable")] }).length, 1, "it's gone right now");
});

test("a month: so far, its pace, and the one before", () => {
  const day = (m, d, v) => ({ t: new Date(2026, m, d).getTime(), v });
  const november = Array.from({ length: 30 }, (_, i) => day(10, i + 1, 10));
  const december = Array.from({ length: 26 }, (_, i) => day(11, i + 1, i === 25 ? 4 : 20));
  const m = month([...november, ...december], NOON);
  assert.deepEqual([m.soFar, m.pace, m.last], [504, 620, 300]);
  assert.equal(month(december.slice(0, 2).map((r) => ({ ...r, t: r.t })), new Date(2026, 11, 2, 12).getTime()).pace, null, "two days say nothing about a month");
  assert.equal(month(november.slice(10), NOON).last, null, "half a month isn't one");
});

test("table: a cell can be the row's sister, times a price, and sorts by what it is", () => {
  const states = { "sensor.a_status": { state: "up" }, "sensor.a_cpu": { state: "12.5" }, "sensor.b_cpu": { state: "unavailable" }, "sensor.price": { state: "0.2" }, "sensor.c": { state: "7", attributes: { visits: "3" } } };
  const swap = { find: "_status", replace: "_cpu" };
  assert.equal(cellEntity({ entity: "sensor.a_status" }, swap), "sensor.a_cpu");
  assert.equal(cellNumber(states, { entity: "sensor.a_status" }, { ...swap, times: "sensor.price" }), 2.5);
  assert.equal(cellNumber(states, { entity: "sensor.c" }, { attribute: "visits" }), 3);
  assert.ok(Number.isNaN(cellNumber(states, { entity: "sensor.b_status" }, swap)));
  assert.deepEqual(columnSums(states, [{ entity: "sensor.a_status" }, { entity: "sensor.b_status" }], swap), { sum: 12.5, most: 12.5, count: 1 });
  assert.deepEqual(sortRows([3, null, 10, 2], (v) => v, true), [10, 3, 2, null]);
  assert.deepEqual(sortRows(["b10", "b9", "a"], (v) => v, false), ["a", "b9", "b10"], "numbers in names count as numbers");
});

test("updates in plain terms", () => {
  const s = { entity_id: "update.router_firmware", state: "on", attributes: { friendly_name: "Router firmware", installed_version: "1.0", latest_version: "1.1", supported_features: 9, in_progress: false } };
  const u = updateOf(s);
  assert.deepEqual([u.name, u.install, u.backup, u.busy, u.skipped], ["Router", true, true, false, false]);
  assert.equal(updateOf({ ...s, state: "off", attributes: { ...s.attributes, skipped_version: "1.1" } }).skipped, true);
  assert.equal(updateOf({ ...s, attributes: { ...s.attributes, in_progress: true, update_percentage: 40 } }).percent, 40);
  assert.deepEqual([step("2026.12.2", "2026.12.3"), step("1.2.0", "1.3.0"), step("v1", "2"), step("1.0.0", "2.0.0")], ["patch", "minor", null, "major"]);
});

test("a visit goes on while you keep coming back", () => {
  assert.equal(visit(null, NOON).from, null);
  const first = visit({ last: NOON - 5 * H, from: NOON - 9 * H }, NOON);
  assert.deepEqual(first, { from: NOON - 5 * H, store: { last: NOON, from: NOON - 5 * H } });
  assert.equal(visit({ last: NOON - 5 * MIN, from: NOON - 5 * H }, NOON).from, NOON - 5 * H, "back within minutes: still the same visit");
  const states = [{ t: 0, s: "off" }, { t: 5, s: "on" }, { t: 6, s: "off" }, { t: 20, s: "on" }];
  assert.deepEqual(cameOn(states, (s) => s === "on", 10), { times: 1, last: 20, now: true });
  assert.equal(cameOn([{ t: 0, s: "on" }], (s) => s === "on", 0).times, 0, "on all along isn't coming on");
});

test("weather: what's worth knowing in time, once, with how long it lasts", () => {
  const day = (n, templow, temperature, extra = {}) => ({ datetime: new Date(NOON + n * D).toISOString(), condition: "cloudy", templow, temperature, precipitation: 0, wind_speed: 5, ...extra });
  const days = [day(0, 31, 38), day(1, 9, 20, { condition: "snowy", precipitation: 0.3 }), day(2, 4, 18), day(3, 25, 40, { wind_gust_speed: 41 })];
  const heads = headsUp(days, usualRules());
  assert.deepEqual(heads.map((h) => [h.when, h.value, h.days]), [["low", 4, 2], ["snow", 0.3, 1], ["wind", 41, 1]]);
  assert.equal(headsUp(days, [{ when: "low", below: 10, text: "Check the coop", level: "warning" }])[0].text, "Check the coop");
  assert.deepEqual(headsUp([day(0, null, 50)], usualRules()), [], "no low in the forecast is no frost");
  assert.deepEqual(weekRange(days), [4, 40]);
  assert.equal(usualRules({ temperature: "°C" })[0].below, -12);
});

test("weather: today's daylight, whether the sun is up or not", () => {
  const sun = (next_rising, next_setting) => ({ attributes: { next_rising, next_setting } });
  assert.deepEqual(daylight(sun("2026-12-26T13:10:00Z", "2026-12-26T22:15:00Z")).lasts, 9 * H + 5 * MIN, "before sunrise");
  const up = daylight(sun("2026-12-27T13:10:30Z", "2026-12-26T22:15:00Z"));
  assert.deepEqual([new Date(up.rise).toISOString(), up.lasts], ["2026-12-26T13:10:30.000Z", 9 * H + 4.5 * MIN], "by day, its rise was this morning");
  assert.equal(daylight(sun("2027-02-01T10:00:00Z", "2026-12-26T22:15:00Z")), null, "weeks of night");
  assert.equal(daylight(undefined), null);
});

test("functions are found by their devices and say how they stand", () => {
  const device = { d1: { name: "Hot water (Node-RED hybrid)", identifiers: [["functions_board", "fn_hot_water"]] }, d2: { name: "Hub", identifiers: [["functions_board", "hub"]] } };
  const hass = fakeHass(
    {
      "sensor.hw_status": { state: "partly_on", attrs: { automations: 4, on: 3 }, device: "d1" },
      "sensor.hw_failed_today": { state: "2", device: "d1" },
      "sensor.hw_runs_today": { state: "7", device: "d1" },
      "binary_sensor.hw_unusual": { state: "on", attrs: { automations: [{ entity_id: "automation.a", what: "quiet" }] }, device: "d1" },
      "switch.hw_pause": { state: "off", device: "d1" },
      "select.hw_version": { state: "unknown", attrs: { options: ["Holidays"] }, device: "d1" },
      "sensor.other": { state: "1", device: "d2" },
    },
    { devices: device },
  );
  const [fn, ...rest] = functionsOf(hass);
  assert.equal(rest.length, 0);
  assert.deepEqual([fn.id, fn.name, fn.hybrid, fn.path], ["hot_water", "Hot water", true, "/functions/hot_water"]);
  const now = standing(fn, (id) => hass.states[id]);
  assert.deepEqual([now.level, now.words, now.runs, now.version], ["warning", "3 of 4 on", 7, null]);
  assert.equal(now.troubles.length, 2);
  hass.states["switch.hw_pause"].state = "on";
  hass.states["sensor.hw_failed_today"].state = "0";
  assert.deepEqual([standing(fn, (id) => hass.states[id]).level, standing(fn, (id) => hass.states[id]).words], ["advisory", "Paused"]);
});

test("a room is made of what's in it", () => {
  const hass = fakeHass({
    "light.a": { area: "den" },
    "light.ring": { area: "den", category: "config" },
    "media_player.tv": { area: "den", state: "playing" },
    "media_player.tv2": { area: "den", state: "idle" },
    "sensor.t": { area: "den", state: "66", attrs: { device_class: "temperature" } },
    "binary_sensor.door": { area: "den", attrs: { device_class: "door" } },
    "switch.tree": { area: "den", state: "unavailable", labels: ["parked"] },
    "light.b": { area: "attic" },
  });
  const den = room(hass, { area: "den", entities: [{ entity: "light.b", name: "Attic too" }] });
  assert.deepEqual(den.controls.map((c) => c.entity), ["light.b", "light.a", "media_player.tv"]);
  assert.equal(den.senses.temperature, "sensor.t");
  assert.deepEqual(den.watches, ["binary_sensor.door"]);
  assert.deepEqual(room(hass, { area: "Den", hide: [{ domain: "media_player" }] }).controls.map((c) => c.entity), ["light.a"]);
});
