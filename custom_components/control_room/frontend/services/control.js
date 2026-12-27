// Control with feedback: sends a command and watches the entity until it has really happened. A tap that Home
// Assistant accepted but the device ignored comes back as "no_response", which no button of Home Assistant's own says.
//
//   control.run({ entity, to: "off" })              one entity (core/commands.js knows what each kind needs)
//   control.run({ entity, to: "set", value: 68 })
//   control.call({ action, target, data, entity, expect })   any action; watched if it names an entity and an expect
//   control.many([{ entity, to }, ...])             all at once, each with its own answer
//
// The answer: { result, text, tookMs }, result being
//   "done"          it happened                       "no_response"  accepted, but nothing changed in time
//   "sent"          nothing to watch                  "unfinished"   it began (opening ...) and never got there
//   "failed"        Home Assistant refused it (text says why)

import { commandFor, isMet } from "../core/commands.js";
import { CRError, ERR, defineModule, toCRError } from "../core/contracts.js";

export default defineModule({
  id: "control",
  kind: "service",
  description: "Commands with feedback: sends an action and watches the entity until it has really happened.",
  provides: ["control.run", "control.call", "control.many"],
  requires: ["ha.callService", "ha.getStates", "ha.waitFor"],
  emits: ["control.result"],
  create(ctx) {
    const stateOf = async (entity) => (await ctx.request("ha.getStates", { entityIds: [entity] }))[entity];

    const send = async ({ action, target, data, entity, expect, moving = [], timeoutMs = 8000, finishMs = 8000, before }) => {
      const [domain, service] = String(action).split(".");
      if (!domain || !service) throw new CRError(ERR.INVALID, `${action} is not an action`);
      const t0 = Date.now();
      const done = (result, text = "") => {
        const answer = { result, text, tookMs: Date.now() - t0 };
        if (entity) ctx.emit("control.result", { entity, action, ...answer });
        return answer;
      };
      // Home Assistant answers once the integration has sent it; a slow device doesn't hold up the watching
      let refused = null;
      const call = ctx.request("ha.callService", { domain, service, data, target }, { timeout: 60000 }).catch((err) => {
        refused = toCRError(err);
      });
      if (!entity || !expect) {
        await call;
        return refused ? done("failed", refused.message) : done("sent");
      }
      let began = false;
      const watch = (timeout) =>
        ctx.request(
          "ha.waitFor",
          {
            entityId: entity,
            timeout,
            test: (state) => isMet(expect, state, before) || (!began && moving.includes(state.state)),
          },
          { timeout: timeout + 5000 },
        );
      const failed = new Promise((resolve) => call.then(() => refused && resolve("refused")));
      let seen = await Promise.race([watch(timeoutMs), failed]);
      if (seen === "refused") return done("failed", refused.message);
      if (seen && !isMet(expect, seen, before)) {
        began = true;
        seen = await watch(finishMs);
        if (!seen) return done("unfinished");
      }
      return done(seen ? "done" : "no_response");
    };

    const run = async ({ entity, to = "toggle", value, data = {} } = {}) => {
      if (typeof entity !== "string") throw new CRError(ERR.INVALID, "control.run needs an entity");
      const before = await stateOf(entity);
      if (!before) throw new CRError(ERR.INVALID, `${entity} doesn't exist in Home Assistant`);
      const command = commandFor(before, to, value);
      if (!command) throw new CRError(ERR.INVALID, `${entity} can't be told to ${to}`);
      return send({ ...command, entity, before, target: { entity_id: entity }, data: { ...command.data, ...data } });
    };

    return {
      actions: {
        "control.run": run,
        "control.call": async ({ action, target, data = {}, entity, expect, timeoutMs, moving, finishMs } = {}) =>
          send({ action, target, data, entity, expect, timeoutMs, moving, finishMs, before: entity ? await stateOf(entity) : undefined }),
        "control.many": async ({ items = [] } = {}) =>
          Promise.all(
            items.map((item) =>
              run(item).then(
                (answer) => ({ ...answer, entity: item.entity }),
                (err) => ({ result: "failed", text: toCRError(err).message, entity: item.entity }),
              ),
            ),
          ),
      },
    };
  },
});
