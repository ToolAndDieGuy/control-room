// What the cards share: limits, words for times and numbers, finding entities, axis ticks, the little note format.
import assert from "node:assert/strict";
import { test } from "node:test";

const K = "../../../custom_components/control_room/frontend/libraries/dashboard/kit/";
const { fakeHass } = await import("./fake-home.mjs");
const levels = await import(`${K}levels.js`);
const format = await import(`${K}format.js`);
const { find, heldSince, isAway, listed, personOf, ruleFits, shortName, whoChanged } = await import(`${K}entities.js`);
const { nearest, niceRange, niceTicks, pieces, tickDecimals, timeTicks } = await import(`${K}chart.js`);
const { blocks, inline, mentioned } = await import(`${K}words.js`);
const { backAndForth, happened } = await import(`${K}happened.js`);
const { entity, form, fromForm, list, one, text, toForm, typed, yes } = await import(`${K}form.js`);

const MIN = 60000;
const H = 60 * MIN;
const D = 24 * H;
const us = fakeHass({});

test("limits: the worst one passed counts, on either side", () => {
  const air = { low_warning: 300, high: 1000, high_warning: 1500, high_alarm: 2500 };
  const level = (v) => levels.judge(v, air).level;
  assert.deepEqual([350, 999, 1000, 1500, 2600, 300, NaN].map(level), ["normal", "normal", "advisory", "warning", "alarm", "warning", "normal"]);
  assert.deepEqual(levels.judge(1200, air), { level: "advisory", side: "high", limit: 1000 });
  assert.equal(levels.judge(5, { high: "" }).level, "normal", "an empty field is no limit");
  assert.deepEqual(levels.normalRange(air), [300, 1000]);
  assert.deepEqual(levels.nextLimit(1200, air, true), { at: 1500, level: "warning" });
  assert.equal(levels.nextLimit(1200, {}, true), null);
  assert.equal(levels.worst(["normal", "warning", "advisory"]), "warning");
  assert.equal(levels.worst([]), "normal");
});

test("words mean something only where a person said so, or the sensor reports trouble", () => {
  const s = (entity_id, state, device_class) => ({ entity_id, state, attributes: { device_class } });
  assert.equal(levels.stateLevel(s("binary_sensor.leak", "on", "moisture")).level, "alarm");
  assert.equal(levels.stateLevel(s("binary_sensor.net", "off", "connectivity")).level, "warning");
  assert.equal(levels.stateLevel(s("binary_sensor.door", "on", "door")).level, "normal");
  assert.equal(levels.stateLevel(s("lock.a", "jammed")).level, "alarm");
  assert.deepEqual(levels.stateLevel(s("sensor.a", "timeout"), [{ state: "timeout", level: "alarm", text: "Timed out" }]), { level: "alarm", text: "Timed out" });
});

test("times read the way a person says them", () => {
  assert.deepEqual([0, 12 * MIN, 60 * MIN, 23.9 * H, D, 12 * D, 90 * D].map(format.span), ["now", "12 min", "1 h", "23 h", "1 day", "12 days", "3 months"]);
  assert.deepEqual([5 * MIN, 65 * MIN, 2 * H, 26 * H, 9 * D].map(format.long), ["5 min", "1 h 5 min", "2 h", "1 day 2 h", "9 days"]);
  const noon = new Date(2026, 11, 26, 12, 0).getTime();
  assert.equal(format.when(noon + H, us, noon).replace(/\s/g, " "), "1:00 PM");
  assert.equal(format.when(noon + 20 * H, us, noon).replace(/\s/g, " "), "tomorrow 8:00 AM");
  assert.equal(format.when(noon - D, us, noon).replace(/\s/g, " "), "yesterday 12:00 PM");
  assert.equal(format.when(noon + 40 * D, us, noon), "Feb 4");
  assert.equal(format.day(noon + 3 * D, us, noon), "Tue");
  assert.equal(format.ahead(noon + 30 * MIN, noon), "in 30 min");
  assert.equal(format.ago(noon, noon + 10), "just now");
});

test("numbers are as short as they can be said", () => {
  assert.deepEqual([1120, 66.25, 3.24, 0.213, 0, NaN].map((v) => format.number(v, us)), ["1,120", "66.3", "3.2", "0.21", "0", "—"]);
  const hass = { ...us, formatEntityState: (s) => `${Number(s.state).toFixed(1)} µg/m³` };
  assert.equal(format.valueText(hass, { state: "3.2" }, 12), "12 µg/m³", "no needless decimal");
  assert.equal(format.valueText(hass, { state: "3.2" }, -4.25), "-4.3 µg/m³");
  assert.equal(format.number(-0.0003, us, 1), "0", "never -0");
  assert.equal(format.money(4.785, us), "$4.79");
  assert.equal(format.money(170.52, us), "$171");
  assert.equal(format.plural(1, "run"), "1 run");
  assert.equal(format.listed(["a", "b", "c"]), "a, b and c");
});

const house = fakeHass({
  "light.island": { area: "kitchen", attrs: { friendly_name: "Kitchen Island" } },
  "light.led_ring": { area: "kitchen", category: "config" },
  "light.lamp": { area: "bedroom", labels: ["reading"] },
  "light.dead": { area: "kitchen", hidden: true },
  "sensor.node_1_node_status": { state: "alive", platform: "zwave_js" },
  "sensor.node_2_node_status": { state: "dead", platform: "zwave_js" },
  "sensor.battery": { state: "50", attrs: { device_class: "battery" }, category: "diagnostic", device: "remote" },
  "switch.tree": { state: "unavailable", labels: ["parked"] },
  "switch.candles": { state: "off", labels: ["parked"] },
  "person.sam": { state: "home", attrs: { friendly_name: "Sam Example", user_id: "m" } },
});

test("rules find entities, and new ones by themselves", () => {
  assert.deepEqual(find(house, [{ domain: "light", area: "kitchen" }]), ["light.island"], "not what's hidden or a setting");
  assert.deepEqual(find(house, [{ domain: "light", area: "Kitchen" }]), ["light.island"], "a room by name too");
  assert.deepEqual(find(house, [{ match: "sensor.*_node_status" }]), ["sensor.node_1_node_status", "sensor.node_2_node_status"]);
  assert.deepEqual(find(house, [{ device_class: "battery" }]), ["sensor.battery"], "a precise rule finds diagnostics");
  assert.deepEqual(find(house, [{ domain: ["light", "switch"] }], [{ label: "parked" }, { area: "kitchen" }]), ["light.lamp"]);
  assert.deepEqual(find(house, []), []);
  assert.ok(!ruleFits(house, "light.island", {}), "an empty rule finds nothing, not everything");
  assert.deepEqual(listed(house, { entities: ["light.lamp"], include: [{ domain: "light" }] }).map((i) => i.entity), ["light.lamp", "light.island"]);
});

test("put away means labelled and silent; back again, it shows", () => {
  assert.ok(isAway(house, "switch.tree"));
  assert.ok(!isAway(house, "switch.candles"));
  assert.ok(!isAway(house, "light.lamp"));
});

test("names lose the room they stand in, not themselves", () => {
  assert.equal(shortName("Kitchen Island light", "Kitchen"), "Island light");
  assert.equal(shortName("Kitchen", "Kitchen"), "Kitchen");
  assert.equal(shortName("Kitchenette lamp", "Kitchen"), "Kitchenette lamp");
});

test("who did it", () => {
  assert.equal(personOf(house, "me"), "you");
  assert.equal(personOf(house, "m"), "Sam");
  assert.equal(whoChanged(house, { context: { user_id: null, parent_id: "x" } }), "an automation");
  assert.equal(whoChanged(house, { context: { user_id: null, parent_id: null } }), "");
  assert.equal(whoChanged(house, { context: "short" }), "");
});

test("since when: a restart doesn't start the count again", () => {
  const past = [{ t: 1, s: "off" }, { t: 100, s: "on" }, { t: 200, s: "unavailable" }, { t: 210, s: "on" }];
  assert.equal(heldSince(past, "on", 210), 100);
  assert.equal(heldSince(past, "off", 500), 500, "it only just changed: its history is behind");
  assert.equal(heldSince(undefined, "on", 7), 7);
  assert.equal(heldSince([{ t: 1, s: "on" }, { t: 50, s: "unavailable" }, { t: 60, s: "unknown" }, { t: 70, s: "unavailable" }], "unavailable", 70), 50, "silent since it was last heard");
  assert.equal(format.silentFor(0, 30000), "Not reporting");
  assert.equal(format.silentFor(0, 3 * H), "Not reporting for 3 h");
});

test("a state without words of its own is written like a word", () => {
  const say = (state, extra) => format.stateText({ ...us, formatEntityState: (s) => s.state, ...extra }, { state, attributes: {} });
  assert.deepEqual(["auto", "not_ready", "eth0", "OK", "Utility"].map((s) => say(s)), ["Auto", "Not ready", "eth0", "OK", "Utility"]);
});

test("a time is said as Home Assistant says it, and so are both ends of a range", () => {
  const hass = { ...us, formatEntityState: (s, value = s.state) => (s.attributes.device_class === "duration" ? `${Math.floor(value)}m ${Math.round((value % 1) * 60)}s` : `${value} °F`) };
  const run = { state: "34.56", attributes: { device_class: "duration", unit_of_measurement: "min" } };
  assert.equal(format.valueText(hass, run, 37.5), "37m 30s");
  assert.equal(format.rangeText(hass, run, 25.4, 37.5), "25m 24s to 37m 30s");
  assert.equal(format.rangeText(hass, { state: "66", attributes: {} }, 64.2, 69), "64.2 to 69 °F");
});

test("a value has the decimals of the range beside it", () => {
  const rounded = (state, unit) => [{ ...us, formatEntityState: () => `${Math.round(state)} ${unit}`, formatEntityStateToParts: () => [{ type: "value", value: String(Math.round(state)) }, { type: "literal", value: " " }, { type: "unit", value: unit }] }, { state: String(state), attributes: {} }];
  const beside = ([hass, state], low, high) => Object.values(format.partsBeside(hass, state, low, high)).join(" ");
  assert.equal(beside(rounded(13.33, "V"), 13.3, 13.4), "13.3 V", "Home Assistant writes volts without decimals");
  assert.equal(beside(rounded(248.3, "V"), 244.2, 254.1), "248 V", "from a hundred on nobody needs them");
  assert.equal(beside(rounded(13.33, "V"), 12, 14), "13 V", "and a range in whole numbers doesn't either");
});

test("a card's form shows it as it works, and saves only what someone changed", () => {
  const schema = form([
    text("title", "Title"),
    yes("folded", "Folded"),
    list("entities", "Controls", [entity("entity", "Entity"), text("name", "Name"), one("on_when", "On when", [text("state", "State")])]),
    entity("people", "People", { multiple: true }),
    typed("match", "Pattern", [], { multiple: true }),
  ]).schema;
  const how = { schema, defaults: { folded: true, title: "Quick actions" } };
  const config = { type: "custom:x", entities: ["light.a", { entity: "light.b", name: "B", watts: "sensor.b" }], people: "person.a", match: "a.*" };
  const shown = toForm(config, how);
  assert.deepEqual(shown.entities, [{ entity: "light.a" }, { entity: "light.b", name: "B", watts: "sensor.b" }], "a short entry is a row like any other, and nothing gets lost");
  assert.deepEqual([shown.folded, shown.title, shown.people, shown.match], [true, "Quick actions", ["person.a"], ["a.*"]]);
  assert.deepEqual(fromForm(shown, config, how), config, "looking changes nothing");
  assert.deepEqual(fromForm({ ...shown, folded: false }, config, how), { ...config, folded: false });
  assert.deepEqual(fromForm({ ...shown, title: "" }, config, how), { ...config, title: "" }, "no title on purpose");
  const renamed = fromForm({ ...shown, entities: [{ entity: "light.a", name: "A", icon: "" }, shown.entities[1]] }, config, how);
  assert.deepEqual(renamed.entities, [{ entity: "light.a", name: "A" }, config.entities[1]]);
  assert.ok(!("people" in fromForm({ ...shown, people: [] }, config, how)), "an emptied field is gone");
});

test("axes have round numbers and clock times", () => {
  assert.deepEqual(niceTicks(0, 100), [0, 25, 50, 75, 100]);
  assert.deepEqual(niceTicks(62, 71), [62, 64, 66, 68, 70]);
  assert.deepEqual(niceRange([10, 100]), [0, 106], "nearly from zero: from zero");
  assert.deepEqual(niceRange([0, 0, 0], { zero: true }), [0, 1.2], "nothing but zeros still has an axis");
  assert.deepEqual([[0, 50, 100], [0, 0.5, 1], [0, 0.005, 0.01], [62.5, 65]].map(tickDecimals), [0, 1, 3, 1], "small numbers aren't all rounded to 0.01");
  const [lo, hi] = niceRange([68, 68, 68]);
  assert.ok(lo < 68 && hi > 68 && hi - lo > 1, "a flat line isn't blown up");
  const noon = new Date(2026, 11, 26, 12, 0).getTime();
  const day = timeTicks(noon - D, noon, 600, us);
  assert.ok(day.length >= 5 && day.length <= 9 && day.some((tick) => tick.strong), "midnight stands out");
  assert.equal(timeTicks(noon - 7 * D, noon, 600, us).length, 7);
});

test("a gap in the reports breaks the line", () => {
  const five = 5 * MIN;
  const series = [...Array.from({ length: 10 }, (_, i) => [i * five, 1]), ...Array.from({ length: 5 }, (_, i) => [5 * H + i * five, 2])];
  assert.deepEqual(pieces(series).map((p) => p.length), [10, 5]);
  assert.deepEqual(nearest(series, 5 * H - MIN), [5 * H, 2]);
  assert.equal(nearest([], 5), null);
});

test("notes: a little formatting, live values, and never any HTML", () => {
  assert.deepEqual(inline("Loop at [[sensor.loop]], **hot** `x` [go](/a)"), ["Loop at ", { entity: "sensor.loop", attribute: null }, ", ", { bold: ["hot"] }, " ", { code: "x" }, " ", { link: "/a", text: "go" }]);
  assert.deepEqual(inline("[bad](javascript:alert(1))")[0], "[bad](javascript:alert(1)");
  assert.deepEqual(inline("[[climate.house|temperature]]"), [{ entity: "climate.house", attribute: "temperature" }]);
  assert.deepEqual(blocks("One\ntwo\n\n- a\n- b\n\nThree").map((b) => (b.list ? b.list.length : "p")), ["p", 2, "p"]);
  assert.deepEqual(mentioned("[[a.b]] and [[c.d|e]]"), ["a.b", "c.d"]);
});

test("changes are told as things that happened", () => {
  const s = (entity_id, device_class) => ({ entity_id, state: "x", attributes: { device_class } });
  const said = [
    [s("cover.garage", "garage"), "open", "opened"],
    [s("binary_sensor.slider", "door"), "off", "closed"],
    [s("lock.front"), "jammed", "jammed"],
    [s("light.a"), "on", "turned on"],
    [s("person.a"), "not_home", "left"],
    [s("person.a"), "Work", "arrived at Work"],
    [s("binary_sensor.hall", "motion"), "on", "saw motion"],
    [s("light.a"), "unavailable", "stopped reporting"],
    [s("media_player.a"), "playing", "started playing"],
    [s("climate.a"), "heat", "set to heat"],
    [{ ...s("event.bell", "doorbell"), attributes: { device_class: "doorbell", event_type: "single_press" } }, "x", "single press"],
    [s("event.bell", "doorbell"), "2026-12-26T10:00:00Z", "rang"],
  ];
  for (const [state, value, words] of said) assert.equal(happened(us, state, value), words);
  assert.equal(happened(us, s("automation.a"), null, "triggered by time"), "ran");
  assert.equal(backAndForth(us, s("cover.a")), "opened and closed");
});
