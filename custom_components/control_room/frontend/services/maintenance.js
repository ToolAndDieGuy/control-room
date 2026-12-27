// The maintenance utility's frontend half: the report (kept current by the integration's engine, pushed here live),
// and the fixes, applied through the dashboard service (re-read, backed up, saved with Home Assistant's own API):
//   - renamed entities rewritten everywhere they're used, templates included;
//   - parked tiles synced: the exact visibility condition added where the entity is parked, removed where it isn't;
//   - an entity that's gone taken off the dashboard (its rows and cards), or replaced by another everywhere;
//   - an entity put away or brought back: the parked label and its tiles in one go;
//   - the baseline accepted, imported from the legacy self-check card, or devices marked known;
//   - integrations or entities left out of the checks.

import { CRError, ERR, defineModule } from "../core/contracts.js";
import { planRemoval } from "../core/edits.js";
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
    "maintenance.planRemoval",
    "maintenance.removeEntity",
    "maintenance.park",
    "maintenance.ignore",
  ],
  requires: ["ha.callWS", "ha.subscribe", "dashboard.load", "dashboard.save", "settings.get", "settings.update"],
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

    /** only: the entities to look at (null: all of them). */
    const parkedPlan = async (only = null) => {
      const report = await fetchReport({ refresh: true });
      if (!report.counts) throw new CRError(ERR.UNAVAILABLE, "The dashboard has no config to check");
      const settings = await ctx.request("settings.get");
      const parked = new Set((report.parked?.members ?? []).map((m) => m.entity_id));
      const current = await ctx.request("dashboard.load");
      const plan = planParkedSync(current.config, parked, { exclude: settings.exclude_paths ?? [] });
      if (only) for (const key of ["toHide", "toShow"]) plan[key] = plan[key].filter((tile) => only.includes(tile.entity));
      return { current, plan };
    };

    const syncParked = async ({ entityIds = null, reason } = {}) => {
      const { current, plan } = await parkedPlan(entityIds);
      if (!plan.toHide.length && !plan.toShow.length) return { changed: 0 };
      const { config, changed } = applyParkedSync(current.config, plan);
      const saved = await ctx.request("dashboard.save", {
        urlPath: current.urlPath,
        config,
        baseHash: current.hash,
        reason: reason ?? `Sync parked tiles (${plan.toHide.length} hidden, ${plan.toShow.length} shown)`,
      });
      ctx.emit("maintenance.applied", { kind: "parked", changed, backup: saved.backup?.id ?? null });
      await fetchReport({ refresh: true });
      return { changed, hidden: plan.toHide.length, shown: plan.toShow.length, hash: saved.hash, backup: saved.backup ?? null };
    };

    const parkedLabel = async () => {
      const wanted = (await ctx.request("settings.get")).parked_label;
      if (!wanted) throw new CRError(ERR.UNAVAILABLE, "Choose the label for put-away entities in Settings first");
      const labels = await ctx.request("ha.callWS", { type: "config/label_registry/list" });
      if (labels.some((label) => label.label_id === wanted)) return wanted;
      const made = await ctx.request("ha.callWS", { type: "config/label_registry/create", name: "Parked", icon: "mdi:sleep" });
      if (made.label_id !== wanted) await ctx.request("settings.update", { changes: { parked_label: made.label_id } });
      return made.label_id;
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
        "maintenance.syncParked": (options = {}) => syncParked(options),
        // Put an entity away (its tiles hide whenever it's offline) or bring it back.
        // one entity, or several at once (a whole device): the label on each, their tiles in one save
        "maintenance.park": async ({ entityId, entityIds = entityId ? [entityId] : [], parked = true, name = entityIds[0] } = {}) => {
          if (!entityIds.length) throw new CRError(ERR.INVALID, "maintenance.park needs an entityId");
          const label = await parkedLabel();
          const marked = [];
          for (const id of entityIds) {
            const entry = await ctx.request("ha.callWS", { type: "config/entity_registry/get", entity_id: id }).catch(() => null);
            if (!entry) continue;
            const labels = new Set(entry.labels ?? []);
            if (parked) labels.add(label);
            else labels.delete(label);
            await ctx.request("ha.callWS", { type: "config/entity_registry/update", entity_id: id, labels: [...labels] });
            marked.push(id);
          }
          if (!marked.length) {
            throw new CRError(
              ERR.UNAVAILABLE,
              `${name} can't carry a label: it isn't in Home Assistant's entity registry (it has no unique id)`,
            );
          }
          return syncParked({ entityIds: marked, reason: parked ? `Put ${name} away` : `Brought ${name} back` });
        },
        "maintenance.planRemoval": async ({ entityId } = {}) => {
          const { config } = await ctx.request("dashboard.load");
          const { removed, left } = planRemoval(config, entityId);
          return { removed, left };
        },
        "maintenance.removeEntity": async ({ entityId, reason } = {}) => {
          if (!entityId) throw new CRError(ERR.INVALID, "maintenance.removeEntity needs an entityId");
          const current = await ctx.request("dashboard.load");
          const { config, removed, left } = planRemoval(current.config, entityId);
          if (!removed.length) return { changed: 0, left };
          const saved = await ctx.request("dashboard.save", {
            urlPath: current.urlPath,
            config,
            baseHash: current.hash,
            reason: reason ?? `Removed ${entityId}`,
          });
          ctx.emit("maintenance.applied", { kind: "removed", changed: removed.length, backup: saved.backup?.id ?? null });
          await fetchReport({ refresh: true });
          return { changed: removed.length, left, hash: saved.hash, backup: saved.backup ?? null };
        },
        // Leave an integration's new devices, or an entity that's often silent, out of the checks from now on.
        "maintenance.ignore": async ({ integration, entityId } = {}) => {
          const key = integration ? "ignore_device_integrations" : "unavailable_ignore_entities";
          const value = integration ?? entityId;
          if (!value) throw new CRError(ERR.INVALID, "maintenance.ignore needs an integration or an entityId");
          const settings = await ctx.request("settings.get", { force: true });
          await ctx.request("settings.update", { changes: { [key]: [...new Set([...(settings[key] ?? []), value])] } });
          return fetchReport({ refresh: true });
        },
        // renames: [{from, to}]; without it, the renames the report found. `to` may be any existing entity (a replacement).
        "maintenance.applyRenames": async ({ renames, reason } = {}) => {
          const { current, list, config, replaced } = await renamePlan(renames);
          const total = Object.values(replaced).reduce((a, b) => a + b, 0);
          if (!total) return { changed: 0, renames: list.length };
          const saved = await ctx.request("dashboard.save", {
            urlPath: current.urlPath,
            config,
            baseHash: current.hash,
            reason: reason ?? `Rename ${list.length} entit${list.length === 1 ? "y" : "ies"}`,
          });
          ctx.emit("maintenance.applied", { kind: "renames", changed: total, backup: saved.backup?.id ?? null });
          await fetchReport({ refresh: true });
          return { changed: total, renames: list.length, replaced, hash: saved.hash, backup: saved.backup ?? null };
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
