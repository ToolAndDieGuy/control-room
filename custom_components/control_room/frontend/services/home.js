// What the cards share across the home (kept by the integration): quieted alarms, the operator log, timed actions.
// One live subscription for the whole page; the `alarms`, `journal` and `later` services write, this one listens.

import { defineModule } from "../core/contracts.js";

const EMPTY = Object.freeze({ quiet: [], journal: [], later: [] });

export default defineModule({
  id: "home",
  kind: "service",
  description: "What the cards share across the home, live: quieted alarms, the operator log and timed actions.",
  provides: ["home.state"],
  requires: ["ha.subscribe"],
  emits: ["home.changed"],
  create(ctx) {
    let latest = null;
    let subscription = null;

    const listen = () => {
      subscription ??= ctx
        .request("ha.subscribe", {
          message: { type: "control_room/home/subscribe" },
          onMessage: (state) => {
            latest = state;
            ctx.emit("home.changed", state, { sticky: true });
          },
        })
        .catch((err) => {
          subscription = null;
          ctx.log.warn("the home's shared list isn't available:", err?.message ?? err);
        });
      return subscription;
    };

    return {
      actions: {
        "home.state": async () => {
          await listen();
          return latest ?? EMPTY;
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
