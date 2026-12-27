// Alarms on the dashboard: quieting one (on every screen, until a time or until it clears) and what came and went.
// Quieting changes what the dashboard shows and nothing else: Home Assistant's own alerts still go out.

import { CRError, ERR, defineModule } from "../core/contracts.js";

export default defineModule({
  id: "alarms",
  kind: "service",
  description: "Quiets an alarm on the dashboard (everywhere, for a while or until it clears) and shows it again.",
  provides: ["alarms.quiet", "alarms.unquiet"],
  requires: ["ha.callWS"],
  create(ctx) {
    return {
      actions: {
        "alarms.quiet": ({ key, name, until = null } = {}) => {
          if (!key) throw new CRError(ERR.INVALID, "alarms.quiet needs a key");
          return ctx.request("ha.callWS", {
            type: "control_room/quiet/set",
            key,
            name: name || key,
            until: until ? new Date(until).toISOString() : null,
          });
        },
        "alarms.unquiet": ({ key } = {}) => ctx.request("ha.callWS", { type: "control_room/quiet/clear", key }),
      },
    };
  },
});
