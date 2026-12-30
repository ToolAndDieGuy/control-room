// Edits to a dashboard, planned before they're made: take an entity off it, move a card, find and replace text. Pure
// functions: they return what would change (and the new config), the dashboard service writes it.

import { clone, getAt, parsePath, pathString } from "./util.js";

const CARD_LISTS = new Set(["cards", "badges"]);
const ROW_LISTS = new Set(["entities", "chips", "elements", "features", "series"]);
// In Control Room's own cards an entity stands under many names (`temperature: sensor.x`, `facts: [sensor.x]`), and what
// it takes along is known: its own row, or just that one setting. These have nothing to show without their list.
const isOwnCard = (node) => typeof node?.type === "string" && (node.type.startsWith("custom:cr-") || node.type === "custom:home-3d-card") && node.type !== "custom:cr-level-frame";
const NEED_ENTITIES = new Set(["readings", "controls", "entry", "climate", "trend", "runtime", "table", "machine", "settings", "upkeep", "next"].map((name) => `custom:cr-${name}`));
const LEGACY_LIST = /\{%-?\s*set\s+(refs|known)\s*=\s*\[/;
const isLegacyCheck = (node) => node?.type === "markdown" && typeof node.content === "string" && LEGACY_LIST.test(node.content);
const has = (text, id) => {
  const i = text.indexOf(id);
  if (i < 0) return false;
  const word = /[a-z0-9_]/;
  for (let at = i; at >= 0; at = text.indexOf(id, at + 1)) {
    if (!word.test(text[at - 1] ?? " ") && !word.test(text[at + id.length] ?? " ")) return true;
  }
  return false;
};

/**
 * Take an entity off the dashboard: its rows leave their lists, cards that were only about it go, and so do lists
 * and wrappers left empty; in Control Room's own cards also the one setting that named it. Places that need a person's
 * judgement (inside a template, a condition, a text) are left alone and listed. Returns {config, removed:
 * [{path, kind: "card"|"row"}], left: [path]}; paths are those of the old config.
 */
export function planRemoval(config, entityId) {
  const GONE = Symbol("gone");
  const removed = [];
  const left = [];
  const walk = (node, path, list, own = false) => {
    if (typeof node === "string") {
      if (node === entityId && (own || ROW_LISTS.has(list) || list === "badges")) {
        removed.push({ path: pathString(path), kind: "row" });
        return GONE;
      }
      if (has(node, entityId)) left.push(pathString(path));
      return node;
    }
    if (Array.isArray(node)) {
      const name = path[path.length - 1];
      const out = [];
      node.forEach((item, i) => {
        const next = walk(item, [...path, i], name, own);
        if (next !== GONE) out.push(next);
      });
      return out;
    }
    if (!node || typeof node !== "object") return node;
    if (isLegacyCheck(node)) return node;
    if (CARD_LISTS.has(list) && node.entity === entityId) {
      removed.push({ path: pathString(path), kind: "card" });
      return GONE;
    }
    // (a light on the 3D plan stays where it hangs, it only follows nothing any more)
    if ((own || ROW_LISTS.has(list)) && list !== "fixtures" && node.entity === entityId) {
      removed.push({ path: pathString(path), kind: "row" });
      return GONE;
    }
    if ((list === "exclude" || list === "include") && node.entity_id === entityId) {
      removed.push({ path: pathString(path), kind: "row" });
      return GONE;
    }
    const mark = [removed.length, left.length];
    const inOwn = own || isOwnCard(node);
    const out = {};
    let emptied = false;
    for (const [key, value] of Object.entries(node)) {
      if (inOwn && key === entityId) {
        removed.push({ path: pathString([...path, key]), kind: "row" });
        continue;
      }
      if (key === "card" && value && typeof value === "object" && value.entity === entityId) {
        removed.push({ path: pathString([...path, key]), kind: "card" });
        emptied = true;
        continue;
      }
      // Home Assistant's own settings of a card (when it shows, what a tap does) aren't the card's to drop
      const next = walk(value, [...path, key], key, inOwn && !["visibility", "tap_action", "hold_action", "double_tap_action"].includes(key));
      if (next === GONE) {
        if (!inOwn) emptied = true; // the one card this wrapper held
        continue;
      }
      if (inOwn && Array.isArray(value) && value.length && Array.isArray(next) && !next.length) {
        if (!own && ((key === "entities" && NEED_ENTITIES.has(node.type) && !node.include?.length) || key === "steps")) emptied = true;
        continue; // an empty list says no more than none
      }
      if (Array.isArray(value) && value.length && Array.isArray(next) && !next.length && (key === "entities" || key === "cards"))
        emptied = true;
      out[key] = next;
    }
    // a card whose list is now empty has nothing left to show; report the card, not what was in it
    if (emptied && (CARD_LISTS.has(list) || list === "card")) {
      removed.length = mark[0];
      left.length = mark[1];
      removed.push({ path: pathString(path), kind: "card" });
      return GONE;
    }
    return out;
  };
  const next = walk(config, [], null);
  return { config: next, removed, left };
}

/** The operations that move a card to a place in a section (or a view's own cards), and the path it ends up at. */
export function moveCard(config, from, { list, index } = {}) {
  const source = parsePath(from);
  const fromList = pathString(source.slice(0, -1));
  const fromIndex = source[source.length - 1];
  const cards = getAt(config, list);
  const ops = Array.isArray(cards) ? [] : [{ op: "set", path: list, value: [] }];
  const length = Array.isArray(cards) ? cards.length : 0;
  let at = Math.max(0, Math.min(index ?? length, length));
  if (fromList === list) {
    if (at > fromIndex) at -= 1; // the list is one shorter once the card is lifted out
    at = Math.min(at, length - 1);
    if (at === fromIndex) return { ops: [], path: pathString(from) };
  }
  const to = `${list}.${at}`;
  return { ops: [...ops, { op: "move", from: pathString(from), to }], path: to };
}

/** The operations that put cards into a list at an index (or at its end). */
export function insertCards(config, { list, index } = {}, cards = []) {
  const current = getAt(config, list);
  const ops = Array.isArray(current) ? [] : [{ op: "set", path: list, value: [] }];
  const length = Array.isArray(current) ? current.length : 0;
  const at = Math.max(0, Math.min(index ?? length, length));
  return { ops: [...ops, ...cards.map((value, i) => ({ op: "insert", path: `${list}.${at + i}`, value }))], path: `${list}.${at}` };
}

/** Every value that holds a text, exactly as typed: [{path, count, before, match, after}]. */
export function findText(config, text) {
  if (!text) return [];
  const out = [];
  const walk = (node, path) => {
    if (typeof node === "string") {
      const count = node.split(text).length - 1;
      if (!count) return;
      const i = node.indexOf(text);
      out.push({
        path: pathString(path),
        count,
        before: `${i > 36 ? "…" : ""}${node.slice(Math.max(0, i - 36), i)}`,
        match: text,
        after: `${node.slice(i + text.length, i + text.length + 36)}${node.length > i + text.length + 36 ? "…" : ""}`,
      });
    } else if (Array.isArray(node)) node.forEach((item, i) => walk(item, [...path, i]));
    else if (node && typeof node === "object") for (const [key, value] of Object.entries(node)) walk(value, [...path, key]);
  };
  walk(config, []);
  return out;
}

/** Replace a text in the values at these paths only. */
export function replaceText(config, find, replacement, paths) {
  const next = clone(config);
  let changed = 0;
  for (const path of paths) {
    const parts = parsePath(path);
    const parent = getAt(next, parts.slice(0, -1));
    const key = parts[parts.length - 1];
    if (!parent || typeof parent[key] !== "string" || !find) continue;
    const pieces = parent[key].split(find);
    changed += pieces.length - 1;
    parent[key] = pieces.join(replacement);
  }
  return { config: next, changed };
}

/** Which section already shows the most of an area's entities: where a new device from that area most likely belongs. */
export function suggestSection(config, inArea) {
  let best = null;
  (config?.views ?? []).forEach((view, vi) =>
    (view?.sections ?? []).forEach((section, si) => {
      let score = 0;
      const walk = (node) => {
        if (Array.isArray(node)) node.forEach(walk);
        else if (node && typeof node === "object") {
          if (typeof node.entity === "string" && inArea(node.entity)) score += 1;
          Object.values(node).forEach(walk);
        }
      };
      walk(section?.cards);
      if (score && (!best || score > best.score)) best = { view: vi, section: si, score };
    }),
  );
  return best;
}
