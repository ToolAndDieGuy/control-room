// The dashboard: the only module that writes a dashboard. Every save re-reads the dashboard first and refuses if it
// changed since the caller read it (someone edited it in Home Assistant's editor meanwhile), backs up what's there,
// then saves through Home Assistant's own lovelace/config/save, exactly as Home Assistant's editor does.

import { CRError, ERR, defineModule } from "../core/contracts.js";
import { applyOps, findInConfig, summarize } from "../core/transforms.js";
import { configHash, getAt } from "../core/util.js";

const wsPath = (urlPath) => (!urlPath || urlPath === "lovelace" ? null : urlPath);

export default defineModule({
  id: "dashboard",
  kind: "service",
  description: "Reads and writes the managed dashboard (and lists dashboards); backs up before every write.",
  provides: [
    "dashboard.target",
    "dashboard.list",
    "dashboard.load",
    "dashboard.tree",
    "dashboard.getAt",
    "dashboard.find",
    "dashboard.save",
    "dashboard.patch",
  ],
  requires: ["ha.callWS", "settings.get", "backups.create"],
  emits: ["dashboard.saved"],
  create(ctx) {
    const target = async (urlPath) => {
      if (urlPath) return urlPath;
      try {
        return (await ctx.request("settings.get")).dashboard;
      } catch {
        return ctx.info.dashboard ?? "lovelace"; // not an administrator: the loader said which one
      }
    };

    const load = async ({ urlPath } = {}) => {
      const url = await target(urlPath);
      const config = await ctx.request("ha.callWS", { type: "lovelace/config", url_path: wsPath(url), force: false });
      return { urlPath: url, config, hash: configHash(config) };
    };

    const save = async ({ urlPath, config, baseHash, reason = "edited in Control Room" } = {}) => {
      if (!config || typeof config !== "object" || Array.isArray(config))
        throw new CRError(ERR.INVALID, "a dashboard config must be an object");
      if (!config.strategy && !Array.isArray(config.views)) throw new CRError(ERR.INVALID, "a dashboard config needs a list of views");
      const current = await load({ urlPath });
      if (baseHash && current.hash !== baseHash) {
        throw new CRError(
          ERR.CONFLICT,
          "The dashboard changed since it was read (edited elsewhere?). Nothing was saved: load it again and retry.",
        );
      }
      const backup = await ctx.request("backups.create", { urlPath: current.urlPath, config: current.config, reason });
      await ctx.request("ha.callWS", { type: "lovelace/config/save", url_path: wsPath(current.urlPath), config });
      const hash = configHash(config);
      ctx.emit("dashboard.saved", { urlPath: current.urlPath, hash, reason, backup: backup?.id ?? null });
      return { urlPath: current.urlPath, hash, backup };
    };

    return {
      actions: {
        "dashboard.target": ({ urlPath } = {}) => target(urlPath),
        "dashboard.list": () => ctx.request("ha.callWS", { type: "control_room/dashboards/list" }),
        "dashboard.load": load,
        "dashboard.tree": async ({ urlPath } = {}) => {
          const { config, hash, urlPath: url } = await load({ urlPath });
          return { ...summarize(config), urlPath: url, hash, size: JSON.stringify(config).length };
        },
        "dashboard.getAt": async ({ urlPath, path } = {}) => {
          const { config, hash } = await load({ urlPath });
          return { value: getAt(config, path), hash };
        },
        "dashboard.find": async ({ urlPath, query, limit } = {}) => {
          const { config, hash } = await load({ urlPath });
          return { results: findInConfig(config, query, { limit }), hash };
        },
        "dashboard.save": save,
        "dashboard.patch": async ({ urlPath, ops, reason, baseHash } = {}) => {
          if (!Array.isArray(ops) || !ops.length) throw new CRError(ERR.INVALID, "dashboard.patch needs a list of operations");
          const current = await load({ urlPath });
          if (baseHash && current.hash !== baseHash) {
            throw new CRError(ERR.CONFLICT, "The dashboard changed since it was read. Nothing was saved: load it again and retry.");
          }
          let next;
          try {
            next = applyOps(current.config, ops);
          } catch (err) {
            throw new CRError(ERR.INVALID, err.message);
          }
          return save({ urlPath: current.urlPath, config: next, baseHash: current.hash, reason });
        },
      },
    };
  },
});
