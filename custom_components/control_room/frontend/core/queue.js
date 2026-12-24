// The to-do queue: the maintenance report as a list of things to decide, in plain words, each tied to the cards it's
// about. Pure: the Board draws it, the services do what's chosen.

import { describePath, humanizeId, topCardPath } from "./describe.js";
import { getAt, plural } from "./util.js";

const placesOf = (config, paths, nameOf) => {
  const seen = new Map();
  for (const path of paths ?? []) {
    const at = describePath(config, path, nameOf);
    if (!seen.has(at.text)) seen.set(at.text, at);
  }
  return [...seen.values()];
};
const cardsOf = (paths) => [...new Set((paths ?? []).map(topCardPath).filter(Boolean))];

/** "Homestead › Brooder and Upkeep › Sensors", or "Homestead › Brooder and 3 more places". */
export function placesText(places) {
  const names = [...new Set(places.map((p) => p.place || p.text))];
  if (names.length <= 2) return names.join(" and ");
  return `${names[0]} and ${plural(names.length - 1, "more place")}`;
}

/** {items, notes}: items need a decision (most urgent first), notes are worth knowing. */
export function buildQueue(report, config, nameOf = humanizeId) {
  const items = [];
  const notes = [];
  if (!report?.counts) return { items, notes };
  const add = (list, item) => list.push({ paths: [], ...item, places: placesOf(config, item.paths, nameOf), cards: cardsOf(item.paths) });

  for (const x of report.missing ?? []) {
    add(items, {
      id: `gone:${x.entity_id}`,
      kind: "gone",
      level: "warning",
      entity: x.entity_id,
      uses: x.uses,
      title: `${humanizeId(x.entity_id)} no longer exists.`,
      paths: x.paths,
    });
  }
  for (const x of report.renamed ?? []) {
    add(items, {
      id: `renamed:${x.from}`,
      kind: "renamed",
      level: "warning",
      entity: x.from,
      to: x.to,
      uses: x.uses,
      title:
        humanizeId(x.from) === nameOf(x.to)
          ? `${nameOf(x.to)} has a new entity id.`
          : `${humanizeId(x.from)} was renamed to ${nameOf(x.to)}.`,
      paths: x.paths,
    });
  }
  const broken = new Map();
  for (const x of report.templates?.errors ?? []) {
    const card = topCardPath(x.path) ?? x.path;
    if (!broken.has(card)) broken.set(card, x);
  }
  for (const [card, x] of broken) {
    const at = describePath(config, x.path, nameOf);
    add(items, {
      id: `error:${card}`,
      kind: "error",
      level: "warning",
      title: `${at.card || "A card"} has an error in its template.`,
      error: x.error,
      paths: [x.path],
    });
  }
  for (const x of report.templates?.heavy ?? []) {
    const at = describePath(config, x.path, nameOf);
    add(items, {
      id: `heavy:${x.path}`,
      kind: "heavy",
      level: "warning",
      title: `${at.card || "A card"} can freeze Home Assistant.`,
      about: `Its template names entities that change ${Math.round(x.per_second * 10) / 10} times a second, and each change takes ${Math.round(x.ms)} ms to work through.`,
      paths: [x.path],
    });
  }
  const hide = report.parked?.to_hide ?? [];
  const show = report.parked?.to_show ?? [];
  if (hide.length) {
    add(items, {
      id: "park:hide",
      kind: "parked",
      level: "advisory",
      title: `${plural(hide.length, "tile")} should hide while put away.`,
      paths: hide.map((t) => t.path),
      count: hide.length,
      hide: true,
    });
  }
  if (show.length) {
    add(items, {
      id: "park:show",
      kind: "parked",
      level: "advisory",
      title: `${plural(show.length, "tile")} should show again.`,
      paths: show.map((t) => t.path),
      count: show.length,
      hide: false,
    });
  }
  const groups = new Map();
  for (const d of report.new_devices ?? []) {
    if (d.service) {
      const key = d.integrations?.[0] ?? "other";
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(d.id);
      continue;
    }
    add(items, {
      id: `device:${d.id}`,
      kind: "device",
      level: "advisory",
      device: d.id,
      integration: d.integrations?.[0] ?? null,
      area: d.area ?? null,
      title: d.name || d.model || "New device",
      about: [[d.manufacturer, d.model].filter(Boolean).join(" "), d.area ?? "no area yet"].filter(Boolean).join(", "),
    });
  }
  if (groups.size) {
    const list = [...groups].map(([integration, ids]) => ({ integration, ids })).sort((a, b) => b.ids.length - a.ids.length);
    const count = list.reduce((n, g) => n + g.ids.length, 0);
    add(items, {
      id: "background",
      kind: "background",
      level: "normal",
      title: plural(count, "background entry", "background entries"),
      groups: list,
      count,
    });
  }

  for (const x of report.disabled ?? []) {
    add(notes, {
      id: `disabled:${x.entity_id}`,
      kind: "disabled",
      entity: x.entity_id,
      uses: x.uses,
      title: nameOf(x.entity_id),
      about: "Switched off in Home Assistant",
      paths: x.paths,
    });
  }
  for (const x of report.unavailable ?? []) {
    add(notes, {
      id: `silent:${x.entity_id}`,
      kind: "silent",
      entity: x.entity_id,
      uses: x.uses,
      title: nameOf(x.entity_id),
      about: `Reads “${x.state}” right now`,
      paths: x.paths,
    });
  }
  for (const x of report.templates?.slow ?? []) {
    const at = describePath(config, x.path, nameOf);
    add(notes, {
      id: `slow:${x.path}`,
      kind: "slow",
      title: at.card || at.text,
      about: `Its template takes ${Math.round(x.ms)} ms to work out`,
      paths: [x.path],
    });
  }
  return { items, notes };
}

/** card path -> {level, items}: what's drawn on the board. */
export function problemsByCard(items) {
  const out = new Map();
  for (const item of items) {
    if (!["gone", "renamed", "error", "heavy"].includes(item.kind)) continue;
    for (const card of item.cards) {
      if (!out.has(card)) out.set(card, { level: item.level, items: [] });
      out.get(card).items.push(item);
    }
  }
  return out;
}

/** card path -> why the Board doesn't draw the real card there: it would stall Home Assistant, or only say "not found". */
export function stillCards(items, notes, config) {
  const out = new Map();
  for (const note of notes) {
    if (note.kind !== "disabled") continue;
    for (const card of note.cards) {
      const it = getAt(config, card);
      if ((typeof it === "string" ? it : it?.entity) === note.entity) out.set(card, "Switched off in Home Assistant");
    }
  }
  for (const item of items)
    if (item.kind === "heavy") for (const card of item.cards) out.set(card, "Not drawn: it can freeze Home Assistant");
  return out;
}

const words = (text) =>
  new Set(
    String(text ?? "")
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 1),
  );

/** Existing entities most like one that's gone: same domain, shared words in the id or name. Best first. */
export function suggestReplacements(entityId, states = {}, { limit = 5 } = {}) {
  const domain = String(entityId).split(".")[0];
  const want = words(entityId);
  const out = [];
  for (const [id, state] of Object.entries(states)) {
    if (id === entityId || !id.startsWith(`${domain}.`)) continue;
    const got = words(`${id} ${state?.attributes?.friendly_name ?? ""}`);
    let shared = 0;
    for (const w of want) if (w !== domain && got.has(w)) shared += 1;
    if (!shared) continue;
    out.push({ id, score: shared / Math.max(1, want.size - 1) - Math.max(0, got.size - want.size) * 0.01 });
  }
  return out
    .filter((x) => x.score >= 0.3)
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
    .slice(0, limit)
    .map((x) => x.id);
}
