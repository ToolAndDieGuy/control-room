// Pure transforms of a dashboard config: they never change their input, they return a new config.
// The dashboard service is the only writer; the maintenance and organizer code build what it writes with these.
// The parked-tile rule here is the same as the backend's (maintenance/analysis.py); both are tested on one fixture.

import { clone, escapeRegExp, getAt, parsePath, pathString } from "./util.js";

export const PARKED_STATES = Object.freeze(["unavailable", "unknown"]);
const ENTITY_ID = /^([a-z_][a-z0-9_]*)\.([a-z0-9_]+)$/;
const CARD_LISTS = new Set(["cards", "badges"]);
const LEGACY_LIST = /\{%-?\s*set\s+(refs|known|synced)\s*=\s*\[/g;

export const parkedCondition = (entity) => ({ condition: "state", entity, state_not: [...PARKED_STATES] });

/** The exact visibility condition a parked tile carries. */
export function isParkedCondition(condition, entity) {
  if (!condition || typeof condition !== "object" || Array.isArray(condition)) return false;
  if (Object.keys(condition).some((key) => !["condition", "entity", "state_not"].includes(key))) return false;
  const states = condition.state_not;
  return (
    condition.condition === "state" &&
    condition.entity === entity &&
    Array.isArray(states) &&
    states.length === PARKED_STATES.length &&
    PARKED_STATES.every((s) => states.includes(s))
  );
}

function isLegacySelfCheck(node) {
  if (!node || node.type !== "markdown" || typeof node.content !== "string") return false;
  const names = new Set([...node.content.matchAll(LEGACY_LIST)].map((m) => m[1]));
  return names.has("refs") && names.has("known");
}

/** Every card or badge that has an `entity` of its own, with its path (the tiles parked entities hide). */
export function entityCards(config, { exclude = [] } = {}) {
  const skip = new Set(exclude);
  const out = [];
  const walk = (node, path, parent) => {
    if (skip.has(pathString(path))) return;
    if (Array.isArray(node)) {
      node.forEach((item, i) => walk(item, [...path, i], parent));
      return;
    }
    if (!node || typeof node !== "object") return;
    if (isLegacySelfCheck(node)) return;
    if (CARD_LISTS.has(parent) && typeof node.entity === "string" && ENTITY_ID.test(node.entity)) {
      out.push({ path: pathString(path), entity: node.entity, visibility: node.visibility });
    }
    for (const [key, value] of Object.entries(node)) walk(value, [...path, key], key);
  };
  walk(config, [], null);
  return out;
}

/** Which tiles must be hidden (their entity is parked) or shown again (it isn't any more). */
export function planParkedSync(config, parked, options = {}) {
  const set = parked instanceof Set ? parked : new Set(parked);
  const toHide = [];
  const toShow = [];
  for (const card of entityCards(config, options)) {
    const conditions = Array.isArray(card.visibility) ? card.visibility : [];
    const has = conditions.some((c) => isParkedCondition(c, card.entity));
    if (set.has(card.entity) && !has) toHide.push({ path: card.path, entity: card.entity });
    else if (!set.has(card.entity) && has) toShow.push({ path: card.path, entity: card.entity });
  }
  return { toHide, toShow };
}

/** Apply a parked plan: add or remove the exact condition, nothing else. */
export function applyParkedSync(config, plan) {
  const next = clone(config);
  let changed = 0;
  for (const { path, entity } of plan.toHide ?? []) {
    const card = getAt(next, path);
    if (!card || card.entity !== entity) continue;
    const conditions = Array.isArray(card.visibility) ? card.visibility : [];
    if (conditions.some((c) => isParkedCondition(c, entity))) continue;
    card.visibility = [...conditions, parkedCondition(entity)];
    changed += 1;
  }
  for (const { path, entity } of plan.toShow ?? []) {
    const card = getAt(next, path);
    if (!card || card.entity !== entity || !Array.isArray(card.visibility)) continue;
    const kept = card.visibility.filter((c) => !isParkedCondition(c, entity));
    if (kept.length === card.visibility.length) continue;
    if (kept.length) card.visibility = kept;
    else delete card.visibility;
    changed += 1;
  }
  return { config: next, changed };
}

/** Replace entity ids everywhere they appear as whole ids (keys, values and inside templates). */
export function applyRenames(config, renames) {
  const rules = renames
    .filter((r) => r && ENTITY_ID.test(r.from) && ENTITY_ID.test(r.to) && r.from !== r.to)
    .map((r) => ({ ...r, re: new RegExp(`(?<![a-z0-9_])${escapeRegExp(r.from)}(?![a-z0-9_])`, "g"), count: 0 }));
  const swap = (text) => {
    let out = text;
    for (const rule of rules) {
      out = out.replace(rule.re, () => {
        rule.count += 1;
        return rule.to;
      });
    }
    return out;
  };
  const walk = (node) => {
    if (typeof node === "string") return swap(node);
    if (Array.isArray(node)) return node.map(walk);
    if (node && typeof node === "object") {
      const out = {};
      for (const [key, value] of Object.entries(node)) {
        const name = rules.some((rule) => rule.from === key) ? swap(key) : key;
        if (name === key || !(name in node)) out[name] = walk(value); // the new one's own setting stays
      }
      // The 3D home takes each entity once: when the new one was in it already, that place stays.
      if (out.type === "custom:home-3d-card" && Array.isArray(out.devices)) {
        const had = new Set(node.devices.map((d) => d?.entity));
        out.devices = out.devices.filter((d, i) => d?.entity === node.devices[i]?.entity || !had.has(d.entity));
      }
      return out;
    }
    return node;
  };
  const next = walk(config);
  return { config: next, replaced: Object.fromEntries(rules.map((r) => [r.from, r.count])) };
}

function parentOf(root, path, what) {
  const parts = parsePath(path);
  if (!parts.length) throw new Error(`${what}: an empty path`);
  const parent = getAt(root, parts.slice(0, -1));
  if (!parent || typeof parent !== "object") throw new Error(`${what}: nothing at ${pathString(parts.slice(0, -1))}`);
  return { parent, key: parts[parts.length - 1], parts };
}

/** Apply edit operations in order: set, remove, insert (into a list), move (within or between lists). */
export function applyOps(config, ops) {
  const next = clone(config);
  for (const op of ops) {
    switch (op.op) {
      case "set": {
        const { parent, key } = parentOf(next, op.path, "set");
        parent[key] = clone(op.value);
        break;
      }
      case "remove": {
        const { parent, key } = parentOf(next, op.path, "remove");
        if (Array.isArray(parent)) {
          if (typeof key !== "number" || key < 0 || key >= parent.length) throw new Error(`remove: no item ${pathString(op.path)}`);
          parent.splice(key, 1);
        } else {
          if (!(key in parent)) throw new Error(`remove: nothing at ${pathString(op.path)}`);
          delete parent[key];
        }
        break;
      }
      case "insert": {
        const { parent, key } = parentOf(next, op.path, "insert");
        if (!Array.isArray(parent) || typeof key !== "number" || key < 0 || key > parent.length) {
          throw new Error(`insert: ${pathString(op.path)} is not a place in a list`);
        }
        parent.splice(key, 0, clone(op.value));
        break;
      }
      case "move": {
        const from = parentOf(next, op.from, "move");
        if (!Array.isArray(from.parent) || typeof from.key !== "number" || from.key >= from.parent.length) {
          throw new Error(`move: no item ${pathString(op.from)}`);
        }
        const [item] = from.parent.splice(from.key, 1);
        const to = parentOf(next, op.to, "move");
        if (!Array.isArray(to.parent) || typeof to.key !== "number" || to.key > to.parent.length) {
          throw new Error(`move: ${pathString(op.to)} is not a place in a list`);
        }
        to.parent.splice(to.key, 0, item);
        break;
      }
      default:
        throw new Error(`unknown operation ${op.op}`);
    }
  }
  return next;
}

const clip = (text, n = 60) => {
  const one = String(text ?? "")
    .replace(/\s+/g, " ")
    .trim();
  return one.length > n ? `${one.slice(0, n - 1)}…` : one;
};

/** A short human label for a card. */
export function cardLabel(card) {
  if (!card || typeof card !== "object") return String(card ?? "");
  if (card.type === "heading") return clip(card.heading ?? "heading");
  if (card.type === "markdown") return clip(String(card.content ?? "").replace(/[#*_>`{}%]/g, " ")) || "markdown";
  const named = card.name ?? card.title ?? card.primary ?? card.heading;
  if (typeof named === "string" && !named.includes("{{")) return clip(named);
  if (typeof card.entity === "string") return card.entity;
  if (Array.isArray(card.entities) && card.entities.length) {
    const first = card.entities[0];
    return `${typeof first === "string" ? first : (first?.entity ?? "…")}${card.entities.length > 1 ? ` +${card.entities.length - 1}` : ""}`;
  }
  if (Array.isArray(card.cards)) return `${card.cards.length} cards`;
  return "";
}

const cardSummary = (card, path) => ({
  index: path[path.length - 1],
  path: pathString(path),
  type: typeof card?.type === "string" ? card.type : "?",
  label: cardLabel(card),
  entity: typeof card?.entity === "string" ? card.entity : null,
  conditions: Array.isArray(card?.visibility) ? card.visibility.length : 0,
  parked:
    typeof card?.entity === "string" && Array.isArray(card?.visibility) && card.visibility.some((c) => isParkedCondition(c, card.entity)),
  nested: Array.isArray(card?.cards) ? card.cards.length : card?.card ? 1 : 0,
});

/** The dashboard as a tree the organizer shows: views, their sections and cards (and badges). */
export function summarize(config) {
  const views = (Array.isArray(config?.views) ? config.views : []).map((view, vi) => {
    const sections = (Array.isArray(view.sections) ? view.sections : []).map((section, si) => {
      const cards = (Array.isArray(section.cards) ? section.cards : []).map((card, ci) =>
        cardSummary(card, ["views", vi, "sections", si, "cards", ci]),
      );
      const heading = (section.cards ?? []).find((c) => c?.type === "heading");
      return {
        index: si,
        path: pathString(["views", vi, "sections", si]),
        title: clip(section.title ?? heading?.heading ?? `Section ${si + 1}`, 50),
        type: section.type ?? "grid",
        cards,
      };
    });
    const cards = (Array.isArray(view.cards) ? view.cards : []).map((card, ci) => cardSummary(card, ["views", vi, "cards", ci]));
    const badges = (Array.isArray(view.badges) ? view.badges : []).map((badge, bi) =>
      typeof badge === "string"
        ? { index: bi, path: pathString(["views", vi, "badges", bi]), type: "entity", label: badge, entity: badge }
        : cardSummary(badge, ["views", vi, "badges", bi]),
    );
    const cardCount = sections.reduce((n, s) => n + s.cards.length, 0) + cards.length;
    return {
      index: vi,
      path: pathString(["views", vi]),
      title: view.title ?? view.path ?? `View ${vi + 1}`,
      urlPath: view.path ?? String(vi),
      icon: view.icon ?? null,
      type: view.type ?? (sections.length ? "sections" : "masonry"),
      subview: Boolean(view.subview),
      backPath: view.back_path ?? null,
      strategy: Boolean(view.strategy),
      sections,
      cards,
      badges,
      counts: { sections: sections.length, cards: cardCount, badges: badges.length },
    };
  });
  return {
    title: config?.title ?? null,
    strategy: Boolean(config?.strategy),
    views,
    counts: {
      views: views.length,
      subviews: views.filter((v) => v.subview).length,
      sections: views.reduce((n, v) => n + v.counts.sections, 0),
      cards: views.reduce((n, v) => n + v.counts.cards, 0),
      badges: views.reduce((n, v) => n + v.counts.badges, 0),
    },
  };
}

/** Where a text appears (case-insensitive) in values or keys: [{path, snippet}] (at most `limit`). */
export function findInConfig(config, query, { limit = 200 } = {}) {
  const q = String(query ?? "")
    .trim()
    .toLowerCase();
  if (!q) return [];
  const out = [];
  const walk = (node, path) => {
    if (out.length >= limit) return;
    if (typeof node === "string") {
      const i = node.toLowerCase().indexOf(q);
      if (i >= 0) out.push({ path: pathString(path), snippet: clip(node.slice(Math.max(0, i - 30), i + q.length + 30), 90) });
      return;
    }
    if (Array.isArray(node)) {
      node.forEach((item, i) => walk(item, [...path, i]));
      return;
    }
    if (node && typeof node === "object") {
      for (const [key, value] of Object.entries(node)) {
        if (key.toLowerCase().includes(q) && out.length < limit) out.push({ path: pathString([...path, key]), snippet: key });
        walk(value, [...path, key]);
      }
    }
  };
  walk(config, []);
  return out;
}

/** The card a deeper path belongs to: the innermost card, or with {outer: true} the card at the top of its section. */
export function cardPathOf(path, { outer = false } = {}) {
  const parts = parsePath(path);
  const found = [];
  for (let i = 1; i < parts.length; i += 1) {
    if ((parts[i - 1] === "cards" || parts[i - 1] === "badges") && typeof parts[i] === "number") found.push(i);
  }
  if (!found.length) return null;
  const end = outer ? found[0] : found[found.length - 1];
  return pathString(parts.slice(0, end + 1));
}
