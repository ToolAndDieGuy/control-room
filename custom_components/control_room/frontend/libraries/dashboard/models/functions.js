// The Functions Board's functions, found from its devices, so a new function shows up by itself. Pure.

import { isOffline } from "../kit/format.js";

const PARTS = {
  status: ["sensor", /_status$/],
  last: ["sensor", /_last_run$/],
  runs: ["sensor", /_runs_today$/],
  failed: ["sensor", /_failed_today$/],
  problem: ["binary_sensor", /_problem$/],
  changed: ["binary_sensor", /_changed$/],
  unusual: ["binary_sensor", /_unusual$/],
  pause: ["switch", /_pause$/],
  version: ["select", /_version$/],
  back: ["button", /_go_back$/],
};
const HYBRID = / \(Node-RED hybrid\)$/;
const WHAT = { quiet: "quieter than usual", blocked: "keeps being stopped by a condition", busy: "busier than usual", failing: "keeps failing" };

/** Every function: {id (its label), name, hybrid, path, parts: {status: entity id, ...}}, by name. */
export function functionsOf(hass) {
  const out = new Map();
  for (const device of Object.values(hass?.devices ?? {})) {
    const id = (device.identifiers ?? []).find(([domain, name]) => domain === "functions_board" && String(name).startsWith("fn_"))?.[1];
    if (!id) continue;
    const name = device.name_by_user || device.name || id.slice(3);
    out.set(device.id, { id: id.slice(3), name: name.replace(HYBRID, ""), hybrid: HYBRID.test(name), path: `/functions/${id.slice(3)}`, parts: {} });
  }
  for (const entry of Object.values(hass?.entities ?? {})) {
    const fn = out.get(entry.device_id);
    if (!fn) continue;
    const [domain, slug] = entry.entity_id.split(".");
    for (const [part, [kind, pattern]] of Object.entries(PARTS)) if (kind === domain && pattern.test(slug)) fn.parts[part] = entry.entity_id;
  }
  return [...out.values()].filter((fn) => fn.parts.status).sort((a, b) => a.name.localeCompare(b.name));
}

/** How one stands: {level, words, on, total, runs, failed, last, paused, version, versions, changed, troubles: [...]}. */
export function standing(fn, read) {
  const at = (part) => read(fn.parts[part]);
  const status = at("status");
  const number = (part) => Number(at(part)?.state) || 0;
  const is = (part) => at(part)?.state === "on";
  const total = status?.attributes?.automations ?? 0;
  const on = status?.attributes?.on ?? 0;
  const failed = number("failed");
  const missing = at("problem")?.attributes?.missing ?? [];
  const unusual = at("unusual")?.attributes?.automations ?? [];
  const paused = status?.state === "paused" || is("pause");
  const version = at("version");
  const troubles = [];
  if (is("problem")) troubles.push({ level: "warning", text: `Uses ${missing.length === 1 ? "something" : "things"} that ${missing.length === 1 ? "is" : "are"} gone: ${missing.map((m) => (typeof m === "string" ? m : (m.what ?? m.id ?? m.entity_id ?? ""))).join(", ") || "see its board"}` });
  if (failed) troubles.push({ level: "warning", text: `Failed ${failed === 1 ? "once" : `${failed} times`} today` });
  if (status?.state === "some_unavailable") troubles.push({ level: "warning", text: "Some of its automations aren't available" });
  for (const odd of unusual) troubles.push({ level: "normal", entity: odd.entity_id, text: WHAT[odd.what] ?? odd.what });
  const words = paused ? "Paused" : isOffline(status) ? "Not reporting" : total === 0 ? "No automations" : on === total ? `${total === 1 ? "On" : "All on"}` : on === 0 ? "All off" : `${on} of ${total} on`;
  return {
    level: troubles.some((t) => t.level === "warning") ? "warning" : paused ? "advisory" : "normal",
    words,
    on,
    total,
    runs: number("runs"),
    failed,
    last: Date.parse(at("last")?.state),
    paused,
    version: isOffline(version) ? null : version?.state,
    versions: version?.attributes?.options ?? [],
    changed: is("changed"),
    troubles,
  };
}
