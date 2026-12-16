// The coordinator: routing, contracts, events, lifecycle, limits and diagnostics.
import { test } from "node:test";
import assert from "node:assert/strict";

import { Coordinator } from "../../../custom_components/control_room/frontend/core/coordinator.js";
import { CRError, ERR, covers, defineModule, matches } from "../../../custom_components/control_room/frontend/core/contracts.js";

const quiet = { error() {}, warn() {}, info() {}, debug() {} };
const make = (opts = {}) => new Coordinator({ logger: quiet, ...opts });
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

const echo = defineModule({
  id: "echo",
  provides: ["echo.say", "echo.fail", "echo.slow", "echo.reject"],
  emits: ["echo.said"],
  create: (ctx) => ({
    actions: {
      "echo.say": (payload, call) => {
        ctx.emit("echo.said", payload);
        return { said: payload?.text, from: call.from };
      },
      "echo.fail": () => {
        throw new Error("nope");
      },
      "echo.slow": () => new Promise((resolve) => setTimeout(resolve, 200)),
      "echo.reject": () => Promise.reject({ code: "unauthorized", message: "Unauthorized" }),
    },
  }),
});

test("patterns match names and cover narrower patterns", () => {
  assert.ok(matches("ha.*", "ha.callWS"));
  assert.ok(matches("*", "anything.at.all"));
  assert.ok(!matches("ha.*", "hax.callWS"));
  assert.ok(matches("ha.callWS", "ha.callWS"));
  assert.ok(covers("maintenance.*", "maintenance.report"));
  assert.ok(covers("maintenance.*", "maintenance.*"));
  assert.ok(!covers("maintenance.report", "maintenance.*"));
});

test("a request is routed to its provider and its result returned", async () => {
  const c = make();
  c.register(echo);
  const caller = c.register({ id: "caller", requires: ["echo.say"] });
  const result = await caller.request("echo.say", { text: "hi" });
  assert.deepEqual(result, { said: "hi", from: "caller" });
  const trace = c.trace();
  assert.ok(trace.some((row) => row.kind === "request" && row.name === "echo.say" && row.ok && row.from === "caller" && row.to === "echo"));
});

test("a request outside the caller's contract is refused", async () => {
  const c = make();
  c.register(echo);
  const caller = c.register({ id: "caller", requires: ["echo.say"] });
  await assert.rejects(caller.request("echo.fail"), (err) => err instanceof CRError && err.code === ERR.FORBIDDEN);
});

test("nothing providing an action is its own error", async () => {
  const c = make();
  const caller = c.register({ id: "caller", requires: ["ghost.*"] });
  await assert.rejects(caller.request("ghost.walk"), (err) => err.code === ERR.NO_PROVIDER);
  assert.ok(c.health().problems.some((p) => p.what === "unprovided" && p.module === "caller"));
});

test("an implementation must match its declared contract exactly", () => {
  const c = make();
  assert.throws(
    () => c.register({ id: "liar", provides: ["liar.a", "liar.b"], create: () => ({ actions: { "liar.a": () => 1, "liar.c": () => 3 } }) }),
    (err) => err.code === ERR.CONTRACT && /liar\.b/.test(err.message) && /liar\.c/.test(err.message),
  );
  assert.ok(!c.has("liar"), "a module that fails its contract isn't kept");
});

test("two modules can't provide the same action or share an id", () => {
  const c = make();
  c.register(echo);
  assert.throws(
    () => c.register({ id: "echo2", provides: ["echo.say"], create: () => ({ actions: { "echo.say": () => 0 } }) }),
    (err) => err.code === ERR.DUPLICATE,
  );
  assert.throws(
    () => c.register(echo),
    (err) => err.code === ERR.DUPLICATE,
  );
});

test("handler errors and Home Assistant's plain-object rejections come back as CRError", async () => {
  const c = make();
  c.register(echo);
  const caller = c.register({ id: "caller", requires: ["echo.*"] });
  await assert.rejects(caller.request("echo.fail"), (err) => err instanceof CRError && err.message === "nope");
  await assert.rejects(
    caller.request("echo.reject"),
    (err) => err instanceof CRError && err.code === "unauthorized" && err.message === "Unauthorized",
  );
});

test("requests time out", async () => {
  const c = make();
  c.register(echo);
  const caller = c.register({ id: "caller", requires: ["echo.slow"] });
  await assert.rejects(caller.request("echo.slow", null, { timeout: 20 }), (err) => err.code === ERR.TIMEOUT);
});

test("events reach declared listeners only; emitting outside the contract throws", async () => {
  const c = make();
  c.register(echo);
  const heard = [];
  const listener = c.register({ id: "listener", requires: ["echo.say"], listens: ["echo.*"] });
  listener.on("echo.said", (payload, meta) => heard.push([payload.text, meta.from]));
  await listener.request("echo.say", { text: "one" });
  await tick();
  assert.deepEqual(heard, [["one", "echo"]]);
  assert.throws(
    () => listener.on("other.thing", () => {}),
    (err) => err.code === ERR.FORBIDDEN,
  );
  assert.throws(
    () => listener.emit("echo.said", {}),
    (err) => err.code === ERR.FORBIDDEN,
  );
});

test("sticky events are replayed to late listeners", async () => {
  const c = make();
  const source = c.register({ id: "source", emits: ["state.now"] });
  source.emit("state.now", { v: 1 }, { sticky: true });
  source.emit("state.now", { v: 2 }, { sticky: true });
  const late = c.register({ id: "late", listens: ["state.*"] });
  const got = [];
  late.on("state.now", (p) => got.push(p.v));
  await tick();
  assert.deepEqual(got, [2]);
});

test("a provider starts before its first request; one that fails to start makes its actions unavailable", async () => {
  const c = make();
  const order = [];
  c.register({
    id: "lazy",
    provides: ["lazy.get"],
    create: () => ({ actions: { "lazy.get": () => order.push("handled") }, start: () => order.push("started") }),
  });
  c.register({
    id: "broken",
    provides: ["broken.get"],
    create: () => ({ actions: { "broken.get": () => 1 }, start: () => Promise.reject(new Error("no disk")) }),
  });
  const caller = c.register({ id: "caller", requires: ["lazy.get", "broken.get"] });
  await caller.request("lazy.get");
  assert.deepEqual(order, ["started", "handled"]);
  await assert.rejects(caller.request("broken.get"), (err) => err.code === ERR.UNAVAILABLE && /no disk/.test(err.message));
  assert.ok(c.health().problems.some((p) => p.module === "broken" && p.what === "failed"));
});

test("nested requests carry depth; a loop stops at the limit", async () => {
  const c = make({ maxDepth: 5 });
  c.register({
    id: "ping",
    provides: ["ping.go"],
    requires: ["pong.go"],
    create: () => ({ actions: { "ping.go": (_, call) => call.request("pong.go") } }),
  });
  c.register({
    id: "pong",
    provides: ["pong.go"],
    requires: ["ping.go"],
    create: () => ({ actions: { "pong.go": (_, call) => call.request("ping.go") } }),
  });
  const caller = c.register({ id: "caller", requires: ["ping.go"] });
  await assert.rejects(caller.request("ping.go"), (err) => err.code === ERR.DEPTH);
});

test("unregistering removes the actions and listeners and aborts the module's signal", async () => {
  const c = make();
  const ctx = c.register(echo);
  const caller = c.register({ id: "caller", requires: ["echo.say"], listens: ["echo.said"] });
  let heard = 0;
  caller.on("echo.said", () => (heard += 1));
  await c.unregister("echo");
  assert.ok(ctx.signal.aborted);
  await assert.rejects(caller.request("echo.say"), (err) => err.code === ERR.NO_PROVIDER);
  await c.unregister("caller");
  await assert.rejects(caller.request("echo.say"), (err) => err.code === ERR.CANCELLED);
  assert.equal(heard, 0);
});

test("the host capability goes only to a module that asks for it and is granted it", () => {
  const host = { getHass: () => null, onHass: () => () => {} };
  const c = make({ host });
  const asked = c.register({ id: "asks", capabilities: ["host"] });
  const granted = c.register({ id: "granted", capabilities: ["host"] }, { grants: ["host"] });
  const sneaky = c.register({ id: "sneaky" }, { grants: ["host"] });
  assert.equal(asked.host, undefined);
  assert.equal(granted.host, host);
  assert.equal(sneaky.host, undefined);
  assert.ok(Object.isFrozen(granted));
});

test("the coordinator's own system actions describe it", async () => {
  const c = make();
  c.register(echo);
  const diag = c.register({ id: "diag", requires: ["system.*"] });
  const inspect = await diag.request("system.inspect");
  assert.ok(inspect.modules.some((m) => m.id === "echo" && m.provides.includes("echo.say")));
  assert.equal(inspect.providers["echo.say"], "echo");
  const health = await diag.request("system.health");
  assert.equal(health.failed, 0);
  assert.ok(Array.isArray(await diag.request("system.trace", { limit: 5 })));
});

test("definitions are validated", () => {
  assert.throws(
    () => defineModule({ id: "Bad Id" }),
    (err) => err.code === ERR.CONTRACT,
  );
  assert.throws(
    () => defineModule({ id: "x", provides: ["noDot"] }),
    (err) => err.code === ERR.CONTRACT,
  );
  assert.throws(
    () => defineModule({ id: "x", kind: "plugin" }),
    (err) => err.code === ERR.CONTRACT,
  );
  assert.throws(
    () => defineModule({ id: "x", capabilities: ["root"] }),
    (err) => err.code === ERR.CONTRACT,
  );
  assert.doesNotThrow(() => defineModule({ id: "library:my-cards", kind: "library", requires: ["ha.*"] }));
});
