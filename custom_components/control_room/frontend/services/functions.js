// The Functions Board's functions, worked from the dashboard: pause (for a while, or until resumed), resume, save and
// choose versions, go back. It uses the Functions Board's own entities and actions; everything it does shows there.

import { CRError, ERR, defineModule } from "../core/contracts.js";

const RESUME = "functions_board.resume";
const HOLD = "control_room"; // a timed pause lets go of its own hold, never of someone else's
const PATIENCE = 20000; // a function can have dozens of automations to turn off

export default defineModule({
  id: "functions",
  kind: "service",
  description: "Works the Functions Board's functions: pause for a while, resume, save or choose a version, go back.",
  provides: ["functions.pause", "functions.resume", "functions.saveVersion", "functions.useVersion", "functions.goBack"],
  requires: ["control.call", "control.run", "later.add", "later.cancel", "home.state"],
  create(ctx) {
    const need = (value, what) => {
      if (!value) throw new CRError(ERR.INVALID, `This function has no ${what}`);
      return value;
    };
    /** The timed resume waiting for this function, if any. */
    const waiting = async (pause) =>
      (await ctx.request("home.state")).later.filter((item) => item.action === RESUME && item.target?.entity_id?.includes(pause));
    const forget = async (pause) => {
      for (const item of await waiting(pause)) await ctx.request("later.cancel", { id: item.id });
    };
    const work = (action, pause, state, data = {}) =>
      ctx.request("control.call", { action, target: { entity_id: pause }, data, entity: pause, expect: { states: [state] }, timeoutMs: PATIENCE }, { timeout: 60000 });
    return {
      actions: {
        // until: a time to resume at, or null to stay paused until someone resumes it (as the board's own Pause)
        "functions.pause": async ({ pause, name = "the function", until = null } = {}) => {
          need(pause, "Pause switch");
          const answer = await (until ? work("functions_board.pause", pause, "on", { hold: HOLD }) : work("switch.turn_on", pause, "on"));
          if (answer.result === "failed") return answer;
          await forget(pause);
          if (until)
            await ctx.request("later.add", {
              action: RESUME,
              target: { entity_id: [pause] },
              data: { hold: HOLD },
              at: until,
              name: `Resume ${name}`,
              dropWhen: { entity_id: pause, state: "off" },
              catchUp: true,
            });
          return answer;
        },
        "functions.resume": async ({ pause } = {}) => {
          await forget(need(pause, "Pause switch"));
          return work("switch.turn_off", pause, "off"); // by hand: whoever held it
        },
        "functions.saveVersion": ({ version, name } = {}) =>
          ctx.request(
            "control.call",
            { action: "functions_board.save_version", target: { entity_id: need(version, "Version list") }, data: { name: need(name, "name for the version") } },
            { timeout: 60000 },
          ),
        "functions.useVersion": ({ version, name } = {}) =>
          ctx.request(
            "control.call",
            { action: "select.select_option", target: { entity_id: need(version, "Version list") }, data: { option: need(name, "version by that name") }, entity: version, expect: { states: [name] }, timeoutMs: PATIENCE },
            { timeout: 60000 },
          ),
        "functions.goBack": ({ back } = {}) => ctx.request("control.run", { entity: need(back, "Go back button"), to: "press" }, { timeout: 60000 }),
      },
    };
  },
});
