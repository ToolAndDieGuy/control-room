import assert from "node:assert/strict";
import { test } from "node:test";
import { applyQuiet, cameAndWent, foldAdvisories, itemsFor, pagePath, quietKey, readAlarms, tally } from "../../../custom_components/control_room/frontend/libraries/dashboard/models/alarms.js";

const sensor = (items, state = String(items.length)) => ({ state, attributes: { items } });
const item = (p, sys, extra = {}) => ({ p, sys, msg: `${sys} message`, entity: "sensor.x", view: "power", icon: "mdi:flash", ...extra });

test("worst first, and the sensor's own order within a level", () => {
  const { status, items } = readAlarms(sensor([item(3, "A"), item(1, "B"), item(3, "C"), item(2, "D")]));
  assert.equal(status, "active");
  assert.deepEqual(items.map((i) => i.system), ["B", "D", "A", "C"]);
  assert.deepEqual(tally(items).map((c) => c.text), ["1 alarm", "1 warning", "2 advisories"]);
});

test("a silent sensor is never shown as all clear", () => {
  assert.equal(readAlarms(undefined).status, "missing");
  assert.equal(readAlarms({ state: "unavailable", attributes: {} }).status, "offline");
  assert.equal(readAlarms({ state: "unknown", attributes: {} }).status, "offline");
  assert.equal(readAlarms({ state: "2", attributes: {} }).status, "offline");
  assert.equal(readAlarms({ state: "2", attributes: { items: "not a list" } }).status, "offline");
  assert.equal(readAlarms(sensor([])).status, "clear");
});

test("a list kept as JSON text reads the same", () => {
  assert.equal(readAlarms({ state: "1", attributes: { items: JSON.stringify([item(1, "A")]) } }).items[0].system, "A");
});

test("odd items still show", () => {
  const { items } = readAlarms(sensor([{ p: 9, sys: "Odd" }, null]));
  assert.equal(items.length, 1);
  assert.equal(items[0].level, "advisory");
  assert.equal(items[0].message, "");
});

test("only advisories fold, and never just one", () => {
  const { items } = readAlarms(sensor([item(1, "A"), item(2, "B"), ...[1, 2, 3, 4].map((n) => item(3, `N${n}`))]));
  const folded = foldAdvisories(items, 2, false);
  assert.deepEqual(folded.shown.map((i) => i.system), ["A", "B", "N1", "N2"]);
  assert.equal(folded.hidden, 2);
  assert.equal(foldAdvisories(items, 3, false).hidden, 0);
  assert.equal(foldAdvisories(items, 2, true).shown.length, 6);
  assert.equal(foldAdvisories(items, 0, false).hidden, 4);
});

test("quiet lasts until its time, or until the alarm clears and comes back", () => {
  const now = Date.parse("2026-12-26T12:00:00Z");
  const { items } = readAlarms(sensor([item(2, "Door", { k: "door", since: "2026-12-26T10:00:00Z" }), item(3, "Mail", { k: "mail", since: "2026-12-26T11:30:00Z" })]));
  const names = (quiet) => applyQuiet(items, quiet, now).active.map((i) => i.system);
  assert.deepEqual(names([]), ["Door", "Mail"]);
  assert.deepEqual(names([{ key: "door", at: "2026-12-26T11:00:00Z", until: null }]), ["Mail"]);
  assert.deepEqual(names([{ key: "mail", at: "2026-12-26T11:00:00Z", until: null }]), ["Door", "Mail"], "it came back after it was quieted");
  assert.deepEqual(names([{ key: "door", at: "2026-12-26T11:00:00Z", until: "2026-12-26T13:00:00Z" }]), ["Mail"]);
  assert.deepEqual(names([{ key: "door", at: "2026-12-26T08:00:00Z", until: "2026-12-26T11:00:00Z" }]), ["Door", "Mail"], "its time is over");
});

test("quieting one line never hides another, or something new", () => {
  const list = (...messages) => readAlarms(sensor(messages.map((msg) => item(2, "Climate", { k: "climate", msg, since: "2026-12-26T10:00:00Z" })))).items;
  const left = (items, quiet) => applyQuiet(items, quiet, Date.parse("2026-12-26T12:00:00Z")).active.map((i) => i.message);
  const [bedroom] = list("Bedroom 58°, set to 68°");
  const quiet = [{ key: quietKey(bedroom), name: "Climate: Bedroom 58°, set to 68°", at: "2026-12-26T11:00:00Z", until: null }];
  assert.deepEqual(left(list("Bedroom 57.5°, set to 68°", "Kitchen 50°, set to 68°"), quiet), ["Kitchen 50°, set to 68°"], "same check, other room");
  assert.ok(quietKey({ key: "k", words: "x".repeat(400) }).length <= 160, "Home Assistant takes no longer key");
  // kept by 0.3.0, under the check's name alone
  const before = [{ ...quiet[0], key: "climate" }];
  assert.deepEqual(left(list("Bedroom 57.5°, set to 68°", "Kitchen 50°, set to 68°"), before), ["Kitchen 50°, set to 68°"]);
  assert.equal(applyQuiet(list("Bedroom 57.5°, set to 68°"), before, Date.parse("2026-12-26T12:00:00Z")).quieted[0].quiet.key, "climate", "and it can be shown again");
});

test("the same alarm stays the same while its number changes", () => {
  const key = (msg) => readAlarms(sensor([item(1, "Garage", { msg })])).items[0].key;
  assert.equal(key("Door open 20 min"), key("Door open 21 min"));
  assert.notEqual(key("Door open 20 min"), key("Door jammed"));
});

test("what came and went, and what keeps coming back", () => {
  const at = (minute, ...items) => ({ t: minute * 60000, state: String(items.length), attributes: { items } });
  const mail = item(3, "Mail", { k: "mail" });
  const eye = item(2, "Eye", { k: "eye" });
  const rows = [at(0, mail)];
  for (let n = 1; n <= 6; n += 1) rows.push(at(n * 10, mail, eye), at(n * 10 + 1, mail));
  // a restart: the mail isn't known at first, and half the house is reported missing
  rows.push({ t: 65 * 60000, state: "unavailable", attributes: {} }, at(66), at(67, item(1, "Power", { k: "power" })), at(68, mail), at(90), at(100, item(1, "Door", { k: "door" })));
  const past = cameAndWent(rows, { now: 110 * 60000 });
  const get = (key) => past.find((record) => record.key === key);
  assert.deepEqual([get("eye").times, get("eye").stays, get("eye").still], [6, 60000, false]);
  assert.deepEqual([get("mail").times, get("mail").still], [1, false], "there from the start, and cleared once");
  assert.deepEqual([get("door").times, get("door").still, get("door").came], [1, true, 100 * 60000], "still there, since then");
  assert.equal(get("eye").came, null);
  assert.equal(get("power"), undefined, "what a restart makes up isn't news");
  // a list that keeps its last state over a restart: Control Room's own sensor tells when that was
  const kept = [at(0, mail), at(60, mail, item(2, "Freezer", { k: "freezer" })), at(61, mail), at(70, mail, eye), at(75, mail)];
  const keys = (starts) => cameAndWent(kept, { now: 90 * 60000, starts }).filter((r) => r.times).map((r) => r.key);
  assert.deepEqual(keys([]).sort(), ["eye", "freezer"]);
  assert.deepEqual(keys([59.5 * 60000]), ["eye"], "only what came after it had settled");
});

test("a part of the house finds its own alarms", () => {
  const { items } = readAlarms(sensor([item(1, "Power"), item(3, "UPS"), item(2, "Mail", { view: "perimeter" })]));
  assert.deepEqual(itemsFor(items, { page: "power" }).items.map((i) => i.system), ["Power", "UPS"]);
  assert.equal(itemsFor(items, { page: "power" }).level, "alarm");
  assert.deepEqual(itemsFor(items, { page: "power", systems: ["ups"] }).items.map((i) => i.system), ["UPS"], "named systems win over the page");
  assert.equal(itemsFor(items, {}).level, "normal");
});

test("an item opens its page on the dashboard the card is on", () => {
  assert.equal(pagePath("power", "/control-room/overview"), "/control-room/power");
  assert.equal(pagePath("/lovelace/0", "/control-room/overview"), "/lovelace/0");
  assert.equal(pagePath(null, "/control-room/overview"), null);
});
