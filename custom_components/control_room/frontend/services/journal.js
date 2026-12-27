// The operator log: notes people write on the dashboard, and jobs logged as done (kept by the integration).

import { CRError, ERR, defineModule } from "../core/contracts.js";

export default defineModule({
  id: "journal",
  kind: "service",
  description: "The operator log: adds and removes notes and jobs logged as done.",
  provides: ["journal.add", "journal.remove"],
  requires: ["ha.callWS"],
  create(ctx) {
    return {
      actions: {
        "journal.add": ({ text, kind = "note", about = null } = {}) => {
          if (!String(text ?? "").trim()) throw new CRError(ERR.INVALID, "Write something first");
          return ctx.request("ha.callWS", { type: "control_room/journal/add", text: String(text).trim(), kind, about });
        },
        "journal.remove": ({ id } = {}) => ctx.request("ha.callWS", { type: "control_room/journal/remove", entry_id: id }),
      },
    };
  },
});
