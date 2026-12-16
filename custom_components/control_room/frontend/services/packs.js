// Card packs: third-party dashboard cards (Mushroom, auto-entities, ...). Found from the dashboard resources (however
// they were installed), matched with Home Assistant's Marketplace list (versions, updates) when the person is an
// administrator, and with the card types they register (window.customCards). The Center can load them into its own
// page for previews: Home Assistant only loads dashboard resources when a dashboard opens.

import { defineModule } from "../core/contracts.js";

/** Packs known by name, so their cards are attributed to them. Others are still found, by their resources. */
export const KNOWN_PACKS = Object.freeze([
  { id: "mushroom", name: "Mushroom", repo: "piitaya/lovelace-mushroom", prefixes: ["mushroom-"] },
  { id: "auto-entities", name: "auto-entities", repo: "thomasloven/lovelace-auto-entities", types: ["auto-entities"] },
  { id: "card-mod", name: "card-mod", repo: "thomasloven/lovelace-card-mod", types: [], note: "Styles other cards; no cards of its own." },
  { id: "button-card", name: "button-card", repo: "custom-cards/button-card", types: ["button-card"] },
  { id: "mini-graph-card", name: "mini-graph-card", repo: "kalkih/mini-graph-card", types: ["mini-graph-card"] },
  { id: "mini-media-player", name: "Mini Media Player", repo: "kalkih/mini-media-player", types: ["mini-media-player"] },
  { id: "apexcharts-card", name: "ApexCharts Card", repo: "RomRider/apexcharts-card", types: ["apexcharts-card"] },
  { id: "layout-card", name: "layout-card", repo: "thomasloven/lovelace-layout-card", types: ["layout-card"], prefixes: ["layout-"] },
  { id: "bubble-card", name: "Bubble Card", repo: "Clooos/Bubble-Card", types: ["bubble-card"] },
  { id: "stack-in-card", name: "Stack In Card", repo: "custom-cards/stack-in-card", types: ["stack-in-card"] },
  { id: "decluttering-card", name: "Decluttering Card", repo: "custom-cards/decluttering-card", types: ["decluttering-card"] },
  { id: "streamline-card", name: "Streamline Card", repo: "brunosabot/streamline-card", types: ["streamline-card"] },
]);

const COMMUNITY = /^\/(?:local\/community|hacsfiles)\/([^/]+)\//i;
const repoFolder = (fullName) =>
  String(fullName ?? "")
    .split("/")[1]
    ?.toLowerCase() ?? "";
const absolute = (url) => new URL(url, globalThis.location?.origin ?? "http://localhost").href;

function claims(pack, type) {
  if (!pack) return false;
  return (pack.types ?? []).includes(type) || (pack.prefixes ?? []).some((prefix) => type.startsWith(prefix));
}

/** A pack nobody listed claims the card types named after its folder (lovelace-foo -> foo-*, bar-card -> bar-*). */
function claimsByFolder(folder, type) {
  const base = String(folder ?? "")
    .toLowerCase()
    .replace(/^lovelace-/, "")
    .replace(/-cards?$/, "");
  return base.length >= 3 && (type === base || type.startsWith(`${base}-`));
}

export default defineModule({
  id: "packs",
  kind: "service",
  description: "Third-party card packs from the dashboard resources and the Marketplace; loads them for previews.",
  provides: ["packs.list", "packs.ensureLoaded", "packs.resources"],
  requires: ["ha.callWS", "ha.user", "libraries.cards"],
  emits: ["packs.changed"],
  create(ctx) {
    const loadedHere = new Map(); // absolute url -> "loaded" | "failed: ..."

    const resources = async () => {
      const list = await ctx.request("ha.callWS", { type: "lovelace/resources" });
      return (list ?? []).map((r) => ({ id: r.id ?? null, url: r.url, type: r.type ?? r.res_type ?? "module" }));
    };

    const isLoaded = (resource) => {
      const abs = absolute(resource.url);
      if (loadedHere.get(abs) === "loaded") return true;
      const doc = globalThis.document;
      if (!doc) return false;
      if ([...doc.querySelectorAll("script[src], link[href]")].some((el) => (el.src || el.href) === abs)) return true;
      return Boolean(globalThis.performance?.getEntriesByName?.(abs)?.length);
    };

    const marketplace = async () => {
      try {
        if (!(await ctx.request("ha.user")).isAdmin) return null;
        return await ctx.request("ha.callWS", { type: "marketplace/repositories/list", categories: ["plugin"] });
      } catch {
        return null; // not on 2026.11+, or not allowed: the resources alone still tell what's installed
      }
    };

    const list = async () => {
      const [res, repos, ownCards] = await Promise.all([resources(), marketplace(), ctx.request("libraries.cards").catch(() => [])]);
      const own = new Set(ownCards.map((card) => card.type));
      const packs = new Map();
      const packFor = (resource) => {
        const folder = resource.url.match(COMMUNITY)?.[1]?.toLowerCase() ?? null;
        const repo = folder && repos ? repos.find((r) => repoFolder(r.full_name) === folder) : null;
        const known = KNOWN_PACKS.find(
          (k) => (repo && k.repo.toLowerCase() === String(repo.full_name).toLowerCase()) || (folder && repoFolder(k.repo) === folder),
        );
        const key = (repo?.full_name ?? known?.repo ?? folder ?? resource.url).toLowerCase();
        if (!packs.has(key)) {
          packs.set(key, {
            key,
            id: known?.id ?? folder ?? key,
            name: repo?.name ?? known?.name ?? folder ?? resource.url.split("/").pop(),
            repo: repo?.full_name ?? known?.repo ?? null,
            version: repo?.installed_version ?? null,
            available: repo?.available_version ?? null,
            update: Boolean(repo?.pending_upgrade),
            source: repo ? "marketplace" : folder ? "community folder" : "resource",
            note: known?.note ?? null,
            known,
            folder,
            resources: [],
            cards: [],
            problems: [],
          });
        }
        return packs.get(key);
      };
      for (const resource of res) {
        packFor(resource).resources.push({ ...resource, loaded: isLoaded(resource) });
      }
      for (const repo of repos ?? []) {
        if (!repo.installed) continue;
        const key = String(repo.full_name).toLowerCase();
        if (packs.has(key)) continue;
        const known = KNOWN_PACKS.find((k) => k.repo.toLowerCase() === key);
        packs.set(key, {
          key,
          id: known?.id ?? repoFolder(repo.full_name),
          name: repo.name,
          repo: repo.full_name,
          version: repo.installed_version ?? null,
          available: repo.available_version ?? null,
          update: Boolean(repo.pending_upgrade),
          source: "marketplace",
          note: known?.note ?? null,
          known,
          folder: repoFolder(repo.full_name),
          resources: [],
          cards: [],
          problems: ["Installed from the Marketplace but not added to the dashboard resources"],
        });
      }
      const unattributed = [];
      for (const card of globalThis.customCards ?? []) {
        const type = String(card.type ?? "").replace(/^custom:/, "");
        if (!type || own.has(type)) continue;
        const entry = {
          type,
          name: card.name ?? type,
          description: card.description ?? "",
          preview: Boolean(card.preview),
          defined: Boolean(globalThis.customElements?.get(type)),
        };
        const all = [...packs.values()];
        const pack = all.find((p) => claims(p.known, type)) ?? all.find((p) => claimsByFolder(p.folder, type));
        if (pack) pack.cards.push(entry);
        else unattributed.push(entry);
      }
      const out = [...packs.values()].map(({ known, folder, ...pack }) => ({
        ...pack,
        loaded: pack.resources.length > 0 && pack.resources.every((r) => r.loaded),
        cards: pack.cards.sort((a, b) => a.type.localeCompare(b.type)),
      }));
      out.sort((a, b) => a.name.localeCompare(b.name));
      return { packs: out, unattributed, marketplace: repos !== null };
    };

    const load = async (resource) => {
      const abs = absolute(resource.url);
      if (isLoaded(resource)) return "loaded";
      try {
        if (resource.type === "css") {
          await new Promise((resolve, reject) => {
            const link = Object.assign(document.createElement("link"), { rel: "stylesheet", href: resource.url });
            link.onload = resolve;
            link.onerror = () => reject(new Error(`couldn't load ${resource.url}`));
            document.head.append(link);
          });
        } else if (resource.type === "js") {
          await new Promise((resolve, reject) => {
            const script = Object.assign(document.createElement("script"), { src: resource.url, async: true });
            script.onload = resolve;
            script.onerror = () => reject(new Error(`couldn't load ${resource.url}`));
            document.body.append(script);
          });
        } else {
          await import(/* a dashboard resource the person installed */ abs);
        }
        loadedHere.set(abs, "loaded");
        return "loaded";
      } catch (err) {
        loadedHere.set(abs, `failed: ${err?.message ?? err}`);
        return loadedHere.get(abs);
      }
    };

    return {
      actions: {
        "packs.resources": resources,
        "packs.list": list,
        "packs.ensureLoaded": async ({ urls } = {}) => {
          const all = await resources();
          const wanted = Array.isArray(urls) ? all.filter((r) => urls.includes(r.url)) : all.filter((r) => r.type !== "html");
          const results = {};
          for (const resource of wanted) results[resource.url] = await load(resource);
          ctx.emit("packs.changed", { loaded: Object.keys(results) });
          return results;
        },
      },
    };
  },
});
