// What there is to play, from Music Assistant through its own actions in Home Assistant. Playing it is control.call's.

import { CRError, ERR, defineModule } from "../core/contracts.js";

export default defineModule({
  id: "music",
  kind: "service",
  description: "Searches Music Assistant, and lists what is in its library.",
  provides: ["music.search", "music.library"],
  requires: ["ha.callWS", "ha.callService"],
  create(ctx) {
    const homes = new Map(); // player -> the Music Assistant it belongs to
    const homeOf = (player) => {
      if (!/^media_player\.[a-z0-9_]+$/.test(player ?? "")) throw new CRError(ERR.INVALID, "music needs one of Music Assistant's players");
      if (!homes.has(player)) {
        const id = ctx.request("ha.callWS", { type: "config/entity_registry/get", entity_id: player }).then((entry) => {
          if (entry?.platform !== "music_assistant") throw new CRError(ERR.INVALID, `${player} isn't one of Music Assistant's players`);
          return entry.config_entry_id;
        });
        homes.set(player, id);
        id.catch(() => homes.delete(player));
      }
      return homes.get(player);
    };
    const ask = async (player, service, data) => {
      const answer = await ctx.request("ha.callService", { domain: "music_assistant", service, data: { config_entry_id: await homeOf(player), ...data }, returnResponse: true }, { timeout: 45000 });
      return answer?.response ?? {};
    };
    return {
      actions: {
        "music.search": ({ player, name, limit = 8 } = {}) => {
          if (!String(name ?? "").trim()) throw new CRError(ERR.INVALID, "music.search needs something to look for");
          return ask(player, "search", { name: String(name), limit });
        },
        "music.library": ({ player, type = "playlist", limit = 12, order = "last_played_desc" } = {}) => ask(player, "get_library", { media_type: type, limit, order_by: order }),
      },
    };
  },
});
