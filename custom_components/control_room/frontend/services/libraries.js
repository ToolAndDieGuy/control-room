// Control Room card libraries: what the integration found on disk, merged with how each one loaded in this tab.

import { defineModule } from "../core/contracts.js";

export default defineModule({
  id: "libraries",
  kind: "service",
  description: "Control Room card libraries: list, switch on or off, rescan, and the cards they define.",
  provides: ["libraries.list", "libraries.setEnabled", "libraries.rescan", "libraries.cards"],
  requires: ["ha.callWS", "system.inspect"],
  emits: ["libraries.changed"],
  create(ctx) {
    const withStatus = async (list) => {
      const { modules } = await ctx.request("system.inspect");
      const byId = new Map(modules.filter((m) => m.kind === "library").map((m) => [m.id.slice("library:".length), m]));
      return list.map((lib) => {
        const module = byId.get(lib.id);
        const defined = (lib.cards ?? []).filter((card) => globalThis.customElements?.get(card.type)).length;
        let status = "off";
        if (lib.error) status = "error";
        else if (module?.state === "failed") status = "failed";
        else if (module) status = "loaded";
        else if (lib.enabled) status = "reload"; // switched on after this tab loaded
        return { ...lib, status, loadError: module?.error?.message ?? null, cardsDefined: defined };
      });
    };
    const list = async () => withStatus(await ctx.request("ha.callWS", { type: "control_room/libraries/list" }));
    return {
      actions: {
        "libraries.list": list,
        "libraries.setEnabled": async ({ id, enabled } = {}) => {
          const result = await withStatus(
            await ctx.request("ha.callWS", { type: "control_room/libraries/set_enabled", library_id: id, enabled: Boolean(enabled) }),
          );
          ctx.emit("libraries.changed", { id, enabled: Boolean(enabled), reloadNeeded: true });
          return result;
        },
        "libraries.rescan": async () => {
          const result = await withStatus(await ctx.request("ha.callWS", { type: "control_room/libraries/rescan" }));
          ctx.emit("libraries.changed", { rescanned: true });
          return result;
        },
        "libraries.cards": async () => {
          const libs = await list();
          return libs.flatMap((lib) =>
            (lib.cards ?? []).map((card) => ({
              type: card.type,
              name: card.name || card.type,
              description: card.description ?? "",
              library: lib.id,
              libraryName: lib.name,
              enabled: lib.enabled,
              defined: Boolean(globalThis.customElements?.get(card.type)),
            })),
          );
        },
      },
    };
  },
});
