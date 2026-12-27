// Later: do something at a set time ("off in 30 minutes"). Home Assistant itself runs it, so no page has to stay open.

import { commandFor } from "../core/commands.js";
import { CRError, ERR, defineModule } from "../core/contracts.js";

/** Wishes that are still right a while late (after a restart): ending something, never starting it. */
const ENDING = new Set(["off", "lock", "close", "stop", "return", "cancel"]);

export default defineModule({
  id: "later",
  kind: "service",
  description: "Timed actions run by Home Assistant itself: off in 30 minutes, resume at 7 AM.",
  provides: ["later.add", "later.cancel"],
  requires: ["ha.callWS", "ha.getStates"],
  create(ctx) {
    return {
      actions: {
        // { entity, to, value, at, name }, or { action, target, data, at, name, dropWhen, catchUp } for anything else
        "later.add": async ({ entity, to = "off", value, action, target, data = {}, at, name, dropWhen = null, catchUp = false } = {}) => {
          const when = new Date(at);
          if (Number.isNaN(when.getTime())) throw new CRError(ERR.INVALID, "later.add needs a time");
          let ask = { action, target, data, drop_when: dropWhen, catch_up: catchUp };
          if (entity) {
            const state = (await ctx.request("ha.getStates", { entityIds: [entity] }))[entity];
            const command = state && commandFor(state, to, value);
            if (!command) throw new CRError(ERR.INVALID, `${entity} can't be told to ${to}`);
            ask = {
              action: command.action,
              target: { entity_id: [entity] },
              data: command.data,
              // done by hand before its time: nothing left to do
              drop_when: command.expect?.states ? { entity_id: entity, state: command.expect.states[0] } : null,
              catch_up: ENDING.has(to),
            };
          }
          return ctx.request("ha.callWS", {
            type: "control_room/later/add",
            at: when.toISOString(),
            action: ask.action,
            name: name || ask.action,
            data: ask.data ?? {},
            ...(ask.target ? { target: ask.target } : {}),
            drop_when: ask.drop_when,
            catch_up: ask.catch_up,
          });
        },
        "later.cancel": ({ id } = {}) => ctx.request("ha.callWS", { type: "control_room/later/cancel", later_id: id }),
      },
    };
  },
});
