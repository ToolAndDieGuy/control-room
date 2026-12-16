// Navigation: the Center's pages, the managed dashboard and any Home Assistant page, the way Home Assistant's own
// links navigate (history + location-changed), so the page never reloads.

import { CRError, ERR, defineModule } from "../core/contracts.js";

const PAGES = new Set(["overview", "organizer", "maintenance", "libraries", "settings", "diagnostics"]);

export default defineModule({
  id: "nav",
  kind: "service",
  description: "Navigation inside the Center, to the dashboard, and to any Home Assistant page.",
  provides: ["nav.go", "nav.current", "nav.openDashboard", "nav.openHA"],
  requires: ["dashboard.target"],
  emits: ["nav.changed"],
  create(ctx) {
    const panel = ctx.info.panelUrl ?? "/control-room-center";
    const current = () => {
      const loc = globalThis.location;
      if (!loc) return { page: null, params: {} };
      const inPanel = loc.pathname === panel || loc.pathname.startsWith(`${panel}/`);
      const page = inPanel ? loc.pathname.slice(panel.length + 1).split("/")[0] || "overview" : null;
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
        "nav.go": ({ page = "overview", params = {}, replace = false } = {}) => {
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
        "nav.openHA": ({ path } = {}) => {
          if (typeof path !== "string" || !path.startsWith("/")) throw new CRError(ERR.INVALID, "nav.openHA needs a path starting with /");
          go(path);
          return current();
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
