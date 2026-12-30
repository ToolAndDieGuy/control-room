// Navigation: the Center's pages, the managed dashboard and any Home Assistant page, the way Home Assistant's own
// links navigate (history + location-changed), so the page never reloads.

import { CRError, ERR, defineModule } from "../core/contracts.js";

const PAGES = new Set(["board", "cards", "settings", "advanced", "library"]);
/** The pages before 0.2.0 (bookmarks, and cards that still ask for them). */
const FORMER = { overview: "board", organizer: "board", maintenance: "board", libraries: "cards", diagnostics: "advanced" };

export default defineModule({
  id: "nav",
  kind: "service",
  description: "Navigation inside the Center, to the dashboard, and to any Home Assistant page.",
  provides: ["nav.go", "nav.current", "nav.openDashboard", "nav.openHA", "nav.back", "nav.details"],
  requires: ["dashboard.target"],
  emits: ["nav.changed"],
  create(ctx) {
    const panel = ctx.info.panelUrl ?? "/control-room-center";
    const current = () => {
      const loc = globalThis.location;
      if (!loc) return { page: null, params: {} };
      const inPanel = loc.pathname === panel || loc.pathname.startsWith(`${panel}/`);
      const asked = inPanel ? loc.pathname.slice(panel.length + 1).split("/")[0] || "board" : null;
      const page = FORMER[asked] ?? asked;
      return { page, params: Object.fromEntries(new URLSearchParams(loc.search)), path: loc.pathname };
    };
    const go = (path, replace = false) => {
      if (!globalThis.history) return;
      if (replace) history.replaceState(null, "", path);
      else history.pushState(null, "", path);
      window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace } }));
    };
    const changed = () => ctx.emit("nav.changed", current());
    return {
      actions: {
        "nav.go": ({ page: asked = "board", params = {}, replace = false } = {}) => {
          const page = FORMER[asked] ?? asked;
          if (!PAGES.has(page)) throw new CRError(ERR.INVALID, `no Center page ${page}`);
          const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== "")).toString();
          go(`${panel}/${page}${query ? `?${query}` : ""}`, replace);
          return current();
        },
        "nav.current": () => current(),
        "nav.openDashboard": async ({ urlPath, view } = {}) => {
          const url = await ctx.request("dashboard.target", { urlPath });
          go(`/${url}${view !== undefined && view !== null ? `/${view}` : ""}`);
          return current();
        },
        "nav.details": ({ entity, view } = {}) => {
          if (typeof entity !== "string" || !entity.includes(".")) throw new CRError(ERR.INVALID, "nav.details needs an entity");
          document
            .querySelector("home-assistant")
            ?.dispatchEvent(new CustomEvent("hass-more-info", { detail: { entityId: entity, ...(view ? { view } : {}) }, bubbles: true, composed: true }));
          return { entity };
        },
        "nav.openHA": ({ path } = {}) => {
          if (typeof path !== "string" || !path.startsWith("/")) throw new CRError(ERR.INVALID, "nav.openHA needs a path starting with /");
          go(path);
          return current();
        },
        "nav.back": () => {
          globalThis.history?.back();
          return true;
        },
      },
      start() {
        if (typeof window === "undefined") return;
        window.addEventListener("location-changed", changed);
        window.addEventListener("popstate", changed);
      },
      stop() {
        if (typeof window === "undefined") return;
        window.removeEventListener("location-changed", changed);
        window.removeEventListener("popstate", changed);
      },
    };
  },
});
