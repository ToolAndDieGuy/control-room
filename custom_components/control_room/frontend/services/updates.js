// Updates, worked from the dashboard: install one (with a backup first when it can make one), skip a version or have it
// offered again, what still waits for a restart, and that restart.

import { CRError, ERR, defineModule, toCRError } from "../core/contracts.js";

const CAN = { install: 1, backup: 8 };

export default defineModule({
  id: "updates",
  kind: "service",
  description: "Installs an update (with a backup first), skips one or offers it again, and says what waits for a restart.",
  provides: ["updates.install", "updates.skip", "updates.offer", "updates.waiting", "updates.restart"],
  requires: ["ha.callWS", "ha.callService", "ha.getStates", "control.run", "control.call"],
  create(ctx) {
    const stateOf = async (entity) => {
      const state = (await ctx.request("ha.getStates", { entityIds: [entity] }))[entity];
      if (!state) throw new CRError(ERR.INVALID, `${entity} doesn't exist in Home Assistant`);
      return state;
    };
    return {
      actions: {
        "updates.install": async ({ entity, backup = true } = {}) => {
          const features = (await stateOf(entity)).attributes.supported_features ?? 0;
          if (!(features & CAN.install)) throw new CRError(ERR.INVALID, "This one can't be installed from Home Assistant");
          return ctx.request("control.run", { entity, to: "install", data: backup && features & CAN.backup ? { backup: true } : {} }, { timeout: 60000 });
        },
        "updates.skip": ({ entity } = {}) => ctx.request("control.run", { entity, to: "skip" }),
        "updates.offer": async ({ entity } = {}) => {
          await stateOf(entity);
          return ctx.request("control.call", { action: "update.clear_skipped", target: { entity_id: entity }, entity, expect: { states: ["on"] } });
        },
        // [{name}]: what was installed or changed and only starts working after a restart (Home Assistant's own Repairs)
        "updates.waiting": async () => {
          const { issues = [] } = await ctx.request("ha.callWS", { type: "repairs/list_issues" });
          return issues
            .filter((issue) => !issue.ignored && /restart_required/.test(`${issue.issue_id} ${issue.translation_key}`))
            .map((issue) => ({ name: issue.translation_placeholders?.name ?? issue.issue_domain ?? issue.domain }));
        },
        // Home Assistant checks its configuration first and refuses when it wouldn't start again
        "updates.restart": async () => {
          try {
            await ctx.request("ha.callService", { domain: "homeassistant", service: "restart" }, { timeout: 90000 });
          } catch (err) {
            const { message } = toCRError(err);
            // the answer doesn't always make it out before the connection closes: that is the restart
            if (!/connection|lost|closed|timed? ?out/i.test(message)) return { result: "failed", text: message };
          }
          return { result: "sent", text: "" };
        },
      },
    };
  },
});
