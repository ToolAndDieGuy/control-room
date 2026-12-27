// What one person's dashboard remembers (Home Assistant keeps it with their login, so it follows them between phone
// and computer): when they last looked, what they folded away.

import { defineModule } from "../core/contracts.js";

const KEY = "control_room";

export default defineModule({
  id: "mine",
  kind: "service",
  description: "Small things remembered for the person looking, on all their devices: their last visit, what's folded.",
  provides: ["mine.get", "mine.set"],
  requires: ["ha.callWS"],
  create(ctx) {
    let kept = null;
    let timer = null;
    const load = () =>
      (kept ??= ctx
        .request("ha.callWS", { type: "frontend/get_user_data", key: KEY })
        .then((answer) => ({ ...(answer?.value ?? {}) }))
        .catch((err) => {
          kept = null;
          throw err;
        }));
    return {
      actions: {
        "mine.get": async ({ key } = {}) => (await load())[key],
        "mine.set": async ({ key, value } = {}) => {
          const data = await load();
          if (JSON.stringify(data[key]) === JSON.stringify(value)) return value;
          if (value === undefined || value === null) delete data[key];
          else data[key] = value;
          clearTimeout(timer);
          timer = setTimeout(() => {
            ctx.request("ha.callWS", { type: "frontend/set_user_data", key: KEY, value: data }).catch((err) => ctx.log.warn("not remembered:", err));
          }, 400);
          return value;
        },
      },
      stop() {
        clearTimeout(timer);
      },
    };
  },
});
