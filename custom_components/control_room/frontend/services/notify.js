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
        // `undo` (or any one action) adds a button to the toast: {text, run}
        "notify.toast": ({ message, action = null, duration = action ? 10000 : 4000 } = {}) => {
          const root = globalThis.document?.querySelector("home-assistant");
          root?.dispatchEvent(
            new CustomEvent("hass-notification", {
              detail: {
                message: String(message ?? ""),
                duration,
                ...(action ? { action: { text: action.text, action: action.run } } : {}),
              },
              bubbles: true,
              composed: true,
            }),
          );
          return { shown: Boolean(root) };
        },
        "notify.confirm": (options = {}) => confirmDialog(options),
      },
    };
  },
});
