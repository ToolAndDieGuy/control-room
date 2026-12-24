// Dashboard backups (files the integration keeps in /config/control_room/backups/). Restoring saves the backup through
// the dashboard service, which backs up what's there first, so a restore can be undone the same way.

import { CRError, ERR, defineModule } from "../core/contracts.js";

export default defineModule({
  id: "backups",
  kind: "service",
  description: "Dashboard backups: list, create, read, delete and restore.",
  provides: ["backups.list", "backups.create", "backups.get", "backups.delete", "backups.restore"],
  requires: ["ha.callWS", "dashboard.save", "dashboard.target"],
  emits: ["backups.changed"],
  create(ctx) {
    const ws = (msg) => ctx.request("ha.callWS", msg);
    return {
      actions: {
        "backups.list": async ({ urlPath, all = false } = {}) =>
          ws(
            all
              ? { type: "control_room/backups/list" }
              : { type: "control_room/backups/list", url_path: await ctx.request("dashboard.target", { urlPath }) },
          ),
        "backups.create": async ({ urlPath, config, reason = "manual" } = {}) => {
          const url = await ctx.request("dashboard.target", { urlPath });
          const meta = await ws({ type: "control_room/backups/create", url_path: url, reason, ...(config ? { config } : {}) });
          ctx.emit("backups.changed", { created: meta.id });
          return meta;
        },
        "backups.get": ({ id } = {}) => {
          if (!id) throw new CRError(ERR.INVALID, "backups.get needs an id");
          return ws({ type: "control_room/backups/get", backup_id: id });
        },
        "backups.delete": async ({ id } = {}) => {
          if (!id) throw new CRError(ERR.INVALID, "backups.delete needs an id");
          await ws({ type: "control_room/backups/delete", backup_id: id });
          ctx.emit("backups.changed", { deleted: id });
          return { deleted: id };
        },
        // baseHash: refuse if the dashboard isn't what it was right after the change being undone
        "backups.restore": async ({ id, urlPath, baseHash, reason } = {}) => {
          const backup = await ws({ type: "control_room/backups/get", backup_id: id });
          const url = await ctx.request("dashboard.target", { urlPath });
          const result = await ctx.request("dashboard.save", {
            urlPath: url,
            config: backup.config,
            baseHash,
            reason: reason ?? `Undid: ${backup.reason ?? id}`.slice(0, 200),
          });
          ctx.emit("backups.changed", { restored: id });
          return result;
        },
      },
    };
  },
});
