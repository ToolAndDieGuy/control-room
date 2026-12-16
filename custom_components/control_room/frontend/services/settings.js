// Control Room's settings (kept by the integration): read once, cached, changed through the backend's validation.

import { defineModule } from "../core/contracts.js";
import { applyColorOverrides } from "../core/tokens.js";

export default defineModule({
  id: "settings",
  kind: "service",
  description: "Control Room's own settings: the managed dashboard, the parked label, ignore lists, colours, libraries.",
  provides: ["settings.get", "settings.update"],
  requires: ["ha.callWS"],
  emits: ["settings.changed"],
  create(ctx) {
    let cached = null;
    let loading = null;

    const publish = (settings) => {
      cached = settings;
      applyColorOverrides(settings.colors);
      ctx.emit("settings.changed", settings, { sticky: true });
      return settings;
    };

    return {
      actions: {
        "settings.get": async ({ force = false } = {}) => {
          if (cached && !force) return cached;
          loading ??= ctx
            .request("ha.callWS", { type: "control_room/settings/get" })
            .then(publish)
            .finally(() => {
              loading = null;
            });
          return loading;
        },
        "settings.update": async ({ changes } = {}) =>
          publish(await ctx.request("ha.callWS", { type: "control_room/settings/update", changes: changes ?? {} })),
      },
    };
  },
});
