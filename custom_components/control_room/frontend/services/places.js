// Places: where a device stands in the home's 3D picture, and the way there and back.
//
// A 3D home card keeps its floor plan and devices in the dashboard it is on. This service reads those dashboards (only
// the ones this person may open), says which of them have a place for an entity, and opens one. What is looked for stays
// here in memory: the address is the dashboard page's own, with nothing about the home in it.

import { CRError, ERR, defineModule } from "../core/contracts.js";

const CARD = "custom:home-3d-card";
const FRESH_MS = 60000; // a dashboard edited elsewhere is read again after this
const BACK_MS = 700;
const plain = (text) => String(text ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "");

/** The 3D home cards in a dashboard, each with its page: [{ view, title, card }]. One without its own plan shows an invented house, so it is left out. */
export function homeCards(config) {
  const out = [];
  (config?.views ?? []).forEach((view, i) => {
    const look = (node) => {
      if (Array.isArray(node)) return node.forEach(look);
      if (!node || typeof node !== "object") return;
      if (node.type === CARD) return void (node.plan && out.push({ view: view.path ?? i, title: view.title ?? null, card: node }));
      Object.values(node).forEach(look);
    };
    look([view.cards, view.sections]);
  });
  return out;
}

/**
 * Whether a 3D home card has a place for any of these entities or for the alarm's system: { entity, room }, or null.
 * The same order as the card's own: what `alarm_rooms` says, a device it lists (or a part of one), another entity of the
 * same Home Assistant device, then the room of its area.
 */
export function placeIn(card, { entities = [], system = null }, hass) {
  const said = [...entities, system].map((key) => (key ? card.alarm_rooms?.[key] : undefined)).find((room) => room !== undefined);
  if (said === false) return null;
  const listed = (Array.isArray(card.devices) ? card.devices : []).filter((d) => d?.entity);
  const deviceOf = (id) => hass?.entities?.[id]?.device_id ?? null;
  const areaOf = (id) => hass?.entities?.[id]?.area_id ?? hass?.devices?.[deviceOf(id)]?.area_id ?? null;
  const rooms = (card.plan?.levels ?? []).flatMap((level) => level?.rooms ?? []);
  const roomOf = (area) => {
    if (!area) return null;
    const names = [plain(area), plain(hass?.areas?.[area]?.name)];
    return (rooms.find((r) => r.area === area) ?? rooms.find((r) => !r.area && [plain(r.id), plain(r.name)].some((key) => key && names.includes(key))))?.id ?? null;
  };
  const stands = (d) => Boolean(d.at || d.room || d.opening || roomOf(areaOf(d.entity)));
  const same = new Set(entities.map(deviceOf).filter(Boolean));
  const device =
    listed.find((d) => entities.includes(d.entity) && stands(d)) ??
    listed.find((d) => Object.values(d).some((value) => entities.includes(value)) && stands(d)) ??
    listed.find((d) => same.has(deviceOf(d.entity)) && stands(d));
  const room = said ?? device?.room ?? (device ? null : (entities.map((id) => roomOf(areaOf(id))).find(Boolean) ?? null));
  if (!device && !room) return null;
  return { entity: device?.entity ?? entities[0] ?? null, room };
}

export default defineModule({
  id: "places",
  kind: "service",
  description: "Finds where a device stands in the 3D home, and opens it there, with a way back.",
  provides: ["places.find", "places.show", "places.current", "places.back"],
  requires: ["ha.getHass", "dashboard.load", "nav.openHA", "nav.back"],
  emits: ["places.changed"],
  listens: ["nav.changed", "dashboard.saved"],
  create(ctx) {
    let kept = null; // { at, cards: Promise }
    let current = null; // what is being shown, until this page is left
    let count = 0;
    const stop = [];
    const here = () => globalThis.location?.pathname ?? "";

    const read = async () => {
      const hass = await ctx.request("ha.getHass");
      const boards = Object.values(hass.panels ?? {}).filter((panel) => panel?.component_name === "lovelace");
      const found = await Promise.all(
        boards.map(async (panel) => {
          try {
            const { config } = await ctx.request("dashboard.load", { urlPath: panel.url_path });
            return homeCards(config).map(({ view, title, card }) => ({ path: `/${panel.url_path}/${view}`, title: panel.title || title || "3D home", card }));
          } catch {
            return []; // never saved, or made by Home Assistant itself
          }
        }),
      );
      return found.flat();
    };
    const cards = () => {
      if (!kept || Date.now() - kept.at > FRESH_MS) kept = { at: Date.now(), cards: read() };
      kept.cards.catch(() => (kept = null));
      return kept.cards;
    };

    const find = async ({ entities, system } = {}) => {
      const wanted = { entities: (entities ?? []).filter((id) => typeof id === "string" && id.includes(".")), system: system ?? null };
      if (!wanted.entities.length && !wanted.system) throw new CRError(ERR.INVALID, "places.find needs entities or a system");
      const all = await cards();
      const hass = await ctx.request("ha.getHass");
      return all.flatMap(({ path, title, card }) => {
        const place = placeIn(card, wanted, hass);
        return place ? [{ path, title, ...place }] : [];
      });
    };

    const set = (next) => {
      if (current === next) return;
      current = next;
      ctx.emit("places.changed", current);
    };

    /** Home Assistant draws a page bit by bit: scroll once it is long enough again, unless someone scrolls first. */
    const scrollTo = (path, y) => {
      if (!y || typeof window === "undefined") return;
      const until = Date.now() + 4000;
      let theirs = false;
      const mine = () => (theirs = true);
      const kinds = ["wheel", "touchstart", "keydown", "pointerdown"];
      for (const kind of kinds) window.addEventListener(kind, mine, { passive: true, once: true });
      const step = () => {
        const there = here() === path;
        if (there && !theirs) window.scrollTo(0, y);
        if (theirs || Date.now() > until || (there && Math.abs(window.scrollY - y) < 2)) for (const kind of kinds) window.removeEventListener(kind, mine);
        else setTimeout(step, 100);
      };
      setTimeout(step, 50);
    };

    return {
      actions: {
        "places.find": find,
        "places.show": async ({ path, entities, system, back = "Back" } = {}) => {
          const place = (await find({ entities, system })).find((p) => !path || p.path === path);
          if (!place) throw new CRError(ERR.INVALID, "It has no place in the 3D home");
          const loc = globalThis.location;
          const from = here() === place.path ? null : { path: here(), full: `${here()}${loc?.search ?? ""}`, y: globalThis.scrollY ?? 0 };
          const next = { id: ++count, path: place.path, entity: place.entity, entities: entities ?? [], room: place.room, system: system ?? null, from, back };
          current = next;
          if (from) await ctx.request("nav.openHA", { path: place.path });
          if (current === next) ctx.emit("places.changed", next);
          return { path: place.path };
        },
        "places.current": () => (current && current.path === here() ? current : null),
        "places.back": async () => {
          const from = current?.path === here() ? current.from : null;
          if (!from) return false;
          await ctx.request("nav.back");
          setTimeout(() => {
            // the browser had nowhere to go back to (or went elsewhere): open it by its address
            if (here() !== from.path) ctx.request("nav.openHA", { path: from.full }).catch(() => {});
            scrollTo(from.path, from.y);
          }, BACK_MS);
          return true;
        },
      },
      start() {
        stop.push(
          ctx.on("nav.changed", () => current && current.path !== here() && set(null)),
          ctx.on("dashboard.saved", () => (kept = null)),
        );
      },
      stop() {
        for (const off of stop) off?.();
      },
    };
  },
});
