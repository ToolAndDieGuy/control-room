// The maintenance utility's frontend half: the report (kept current by the integration's engine, pushed here live),
// and the fixes, applied through the dashboard service (re-read, backed up, saved with Home Assistant's own API):
//   - renamed entities rewritten everywhere they're used, templates included;
//   - parked tiles synced: the exact visibility condition added where the entity is parked, removed where it isn't;
//   - the baseline accepted, imported from the legacy self-check card, or devices marked known.

import { CRError, ERR, defineModule } from "../core/contracts.js";
import { applyParkedSync, applyRenames, planParkedSync } from "../core/transforms.js";

export default defineModule({
  id: "maintenance",
  kind: "service",
  description: "The maintenance report (live) and its fixes: renames, parked tiles, baseline.",
  provides: [
    "maintenance.report",
    "maintenance.scan",
    "maintenance.checkTemplates",
    "maintenance.plan",
    "maintenance.applyRenames",
    "maintenance.syncParked",
    "maintenance.baseline",
  ],
  requires: ["ha.callWS", "ha.subscribe", "dashboard.load", "dashboard.save", "settings.get"],
  emits: ["maintenance.report", "maintenance.applied"],
  create(ctx) {
    let latest = null;
    let subscription = null;

    const publish = (report) => {
      latest = report;
      ctx.emit("maintenance.report", report, { sticky: true });
      return report;
    };

    const watch = () => {
      subscription ??= ctx
        .request("ha.subscribe", { message: { type: "control_room/maintenance/subscribe" }, onMessage: publish })
        .catch((err) => {
          subscription = null;
          ctx.log.warn("live maintenance updates unavailable:", err?.message ?? err);
        });
      return subscription;
    };

    const fetchReport = async ({ refresh = false, templates = false } = {}) => {
      watch();
      if (latest && !refresh && !templates) return latest;
      return publish(await ctx.request("ha.callWS", { type: "control_room/maintenance/report", refresh, templates }));
    };

    const parkedPlan = async () => {
      const report = await fetchReport({ refresh: true });
      if (!report.counts) throw new CRError(ERR.UNAVAILABLE, "The dashboard has no config to check");
      const settings = await ctx.request("settings.get");
      const parked = new Set((report.parked?.members ?? []).map((m) => m.entity_id));
      const current = await ctx.request("dashboard.load");
      return { current, plan: planParkedSync(current.config, parked, { exclude: settings.exclude_paths ?? [] }) };
    };

    const renamePlan = async (renames) => {
      const report = await fetchReport({ refresh: true });
      const list = (renames ?? report.renamed ?? []).map((r) => ({ from: r.from, to: r.to }));
      const current = await ctx.request("dashboard.load");
      const { config, replaced } = applyRenames(current.config, list);
      return { current, list, config, replaced };
    };

    return {
      actions: {
        "maintenance.report": (options = {}) => fetchReport(options),
        "maintenance.scan": () => fetchReport({ refresh: true }),
        "maintenance.checkTemplates": () => fetchReport({ templates: true }),
        "maintenance.plan": async ({ kind, renames } = {}) => {
          if (kind === "parked") {
            const { plan } = await parkedPlan();
            return { kind, toHide: plan.toHide, toShow: plan.toShow, changes: plan.toHide.length + plan.toShow.length };
          }
          if (kind === "renames") {
            const { list, replaced } = await renamePlan(renames);
            return {
              kind,
              renames: list.map((r) => ({ ...r, uses: replaced[r.from] ?? 0 })),
              changes: Object.values(replaced).reduce((a, b) => a + b, 0),
            };
          }
          throw new CRError(ERR.INVALID, `no plan for ${kind}`);
        },
        "maintenance.syncParked": async () => {
          const { current, plan } = await parkedPlan();
          const changes = plan.toHide.length + plan.toShow.length;
          if (!changes) return { changed: 0 };
          const { config, changed } = applyParkedSync(current.config, plan);
          const saved = await ctx.request("dashboard.save", {
            urlPath: current.urlPath,
            config,
            baseHash: current.hash,
            reason: `sync parked tiles (${plan.toHide.length} hidden, ${plan.toShow.length} shown)`,
          });
          ctx.emit("maintenance.applied", { kind: "parked", changed, backup: saved.backup?.id ?? null });
          await fetchReport({ refresh: true });
          return { changed, hidden: plan.toHide.length, shown: plan.toShow.length, backup: saved.backup ?? null };
        },
        "maintenance.applyRenames": async ({ renames } = {}) => {
          const { current, list, config, replaced } = await renamePlan(renames);
          const total = Object.values(replaced).reduce((a, b) => a + b, 0);
          if (!total) return { changed: 0, renames: list.length };
          const saved = await ctx.request("dashboard.save", {
            urlPath: current.urlPath,
            config,
            baseHash: current.hash,
            reason: `rename ${list.length} entit${list.length === 1 ? "y" : "ies"}`,
          });
          ctx.emit("maintenance.applied", { kind: "renames", changed: total, backup: saved.backup?.id ?? null });
          await fetchReport({ refresh: true });
          return { changed: total, renames: list.length, replaced, backup: saved.backup ?? null };
        },
        "maintenance.baseline": async ({ action, deviceIds } = {}) => {
          if (action === "get") return ctx.request("ha.callWS", { type: "control_room/maintenance/baseline", action });
          const report = await ctx.request("ha.callWS", {
            type: "control_room/maintenance/baseline",
            action,
            ...(deviceIds ? { device_ids: deviceIds } : {}),
          });
          return publish(report);
        },
      },
      stop() {
        Promise.resolve(subscription)
          .then((sub) => sub?.unsubscribe?.())
          .catch(() => {});
      },
    };
  },
});
