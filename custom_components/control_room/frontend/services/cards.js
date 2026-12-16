// Cards: makes any card (Home Assistant's own, a pack's, a Control Room library's) with Home Assistant's own card
// helpers, for previews in the Center and for library cards that hold other cards. The helpers come with Home
// Assistant's dashboard code, which only loads when a dashboard opens; this service loads it when needed.

import { CRError, ERR, defineModule } from "../core/contracts.js";

/** Home Assistant's own card types (2026.12) that make sense to place on a dashboard. */
export const BUILTIN_CARDS = Object.freeze([
  "alarm-panel",
  "area",
  "button",
  "calendar",
  "clock",
  "conditional",
  "entities",
  "entity",
  "entity-filter",
  "gauge",
  "glance",
  "grid",
  "heading",
  "history-graph",
  "horizontal-stack",
  "humidifier",
  "iframe",
  "light",
  "logbook",
  "map",
  "markdown",
  "media-control",
  "picture",
  "picture-elements",
  "picture-entity",
  "picture-glance",
  "plant-status",
  "sensor",
  "shopping-list",
  "statistic",
  "statistics-graph",
  "thermostat",
  "tile",
  "todo-list",
  "vertical-stack",
  "weather-forecast",
]);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const tagOf = (type) => (type.startsWith("custom:") ? type.slice(7) : `hui-${type}-card`);

export default defineModule({
  id: "cards",
  kind: "service",
  description: "Creates cards of any kind with Home Assistant's card helpers; the catalog of every card available.",
  provides: ["cards.create", "cards.preview", "cards.catalog", "cards.availability", "cards.helpers"],
  requires: ["ha.getHass", "packs.list", "packs.ensureLoaded", "libraries.cards"],
  create(ctx) {
    let helpers = null;

    const loadDashboardCode = async () => {
      const hass = await ctx.request("ha.getHass");
      const main = document.querySelector("home-assistant")?.shadowRoot?.querySelector("home-assistant-main");
      const resolver = main?.shadowRoot?.querySelector("partial-panel-resolver");
      const routes = resolver?.routerOptions?.routes ?? {};
      // 1. any dashboard's own route: loads Home Assistant's dashboard code without navigating there
      const dashboard = Object.entries(hass.panels ?? {}).find(([url, panel]) => panel?.component_name === "lovelace" && routes[url]?.load);
      if (dashboard) {
        await routes[dashboard[0]].load();
        return;
      }
      // 2. a detached resolver asked for a dashboard route (how custom panels have long loaded Home Assistant's panels)
      await customElements.whenDefined("partial-panel-resolver");
      const temp = document.createElement("partial-panel-resolver");
      temp.hass = { ...hass, panels: { cr_tmp: { url_path: "cr_tmp", component_name: "lovelace", config: {} } } };
      temp._updateRoutes?.();
      await temp.routerOptions?.routes?.cr_tmp?.load?.();
    };

    const ensureHelpers = async () => {
      if (helpers) return helpers;
      if (!window.loadCardHelpers) {
        await loadDashboardCode().catch((err) => ctx.log.warn("loading Home Assistant's dashboard code:", err));
        const t0 = Date.now();
        while (!window.loadCardHelpers) {
          if (Date.now() - t0 > 10000)
            throw new CRError(ERR.UNAVAILABLE, "Home Assistant's card helpers didn't load (open a dashboard once, then retry)");
          await sleep(100);
        }
      }
      helpers = await window.loadCardHelpers();
      return helpers;
    };

    const stubFor = async (type) => {
      const hass = await ctx.request("ha.getHass");
      const tag = tagOf(type);
      const entities = Object.keys(hass.states ?? {});
      const fallback = entities.filter((id) => /^(light|switch|sensor|binary_sensor)\./.test(id)).slice(0, 5);
      if (!type.startsWith("custom:") && !customElements.get(tag)) {
        // Home Assistant imports a built-in card's code when one is created; created without its options it logs
        // ("card", type, error) once its code arrives, so that one message is held back while we wait for it
        const helpers = await ensureHelpers();
        const original = console.error;
        console.error = (...args) => {
          if (!(args[0] === "card" && args[1] === type)) original(...args);
        };
        try {
          helpers.createCardElement({ type });
          await Promise.race([customElements.whenDefined(tag), sleep(4000)]);
          await sleep(50);
        } finally {
          console.error = original;
        }
      }
      await Promise.race([customElements.whenDefined(tag), sleep(4000)]);
      const cls = customElements.get(tag);
      const stub = cls?.getStubConfig ? await cls.getStubConfig(hass, entities, fallback) : {};
      return { ...(stub ?? {}), type };
    };

    return {
      actions: {
        "cards.helpers": async () => {
          await ensureHelpers();
          return { ready: true };
        },
        "cards.create": async ({ config } = {}) => {
          if (!config?.type) throw new CRError(ERR.INVALID, "cards.create needs a card config with a type");
          return (await ensureHelpers()).createCardElement(config);
        },
        "cards.preview": async ({ type, config } = {}) => {
          if (!type && !config?.type) throw new CRError(ERR.INVALID, "cards.preview needs a type or a config");
          await ctx.request("packs.ensureLoaded").catch((err) => ctx.log.warn("loading card packs:", err));
          const h = await ensureHelpers();
          const cardConfig = config ?? (await stubFor(type));
          return { config: cardConfig, element: h.createCardElement(cardConfig) };
        },
        "cards.catalog": async () => {
          const [{ packs, unattributed }, libraryCards] = await Promise.all([ctx.request("packs.list"), ctx.request("libraries.cards")]);
          return {
            builtin: BUILTIN_CARDS.map((type) => ({ type, name: type.replace(/-/g, " "), source: "Home Assistant" })),
            libraries: libraryCards.map((card) => ({ ...card, type: `custom:${card.type}`, source: card.libraryName })),
            packs: packs.flatMap((pack) =>
              pack.cards.map((card) => ({ ...card, type: `custom:${card.type}`, source: pack.name, pack: pack.id })),
            ),
            other: unattributed.map((card) => ({ ...card, type: `custom:${card.type}`, source: "other" })),
          };
        },
        "cards.availability": ({ type } = {}) => {
          if (!type) throw new CRError(ERR.INVALID, "cards.availability needs a type");
          return { type, defined: Boolean(customElements.get(tagOf(type))) };
        },
      },
    };
  },
});
