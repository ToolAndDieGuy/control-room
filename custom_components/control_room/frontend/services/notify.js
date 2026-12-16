// Telling the person: Home Assistant's own toast, and a confirmation dialog (hold-to-confirm for destructive actions).

import { defineModule } from "../core/contracts.js";
import { confirmDialog } from "../core/dialog.js";

export default defineModule({
  id: "notify",
  kind: "service",
  description: "Toasts (Home Assistant's own) and confirmation dialogs.",
  provides: ["notify.toast", "notify.confirm"],
  create() {
    return {
      actions: {
        "notify.toast": ({ message, duration = 4000 } = {}) => {
          const root = globalThis.document?.querySelector("home-assistant");
          root?.dispatchEvent(
            new CustomEvent("hass-notification", { detail: { message: String(message ?? ""), duration }, bubbles: true, composed: true }),
          );
          return { shown: Boolean(root) };
        },
        "notify.confirm": (options = {}) => confirmDialog(options),
      },
    };
  },
});
