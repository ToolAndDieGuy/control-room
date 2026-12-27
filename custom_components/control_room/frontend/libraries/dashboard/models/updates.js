// An update entity in plain terms. Pure.

const CAN = { install: 1, progress: 4, backup: 8, notes: 16 };

/** {id, name, from, to, busy, percent, install, backup, auto, skipped, summary, url, waits} */
export function updateOf(state) {
  const a = state?.attributes ?? {};
  const can = Number(a.supported_features) || 0;
  const moving = a.in_progress;
  const percent = Number.isFinite(a.update_percentage) ? a.update_percentage : typeof moving === "number" ? moving : null;
  return {
    id: state.entity_id,
    name: a.title || String(a.friendly_name ?? state.entity_id).replace(/\s*(update|firmware)$/i, "").trim() || state.entity_id,
    from: a.installed_version ?? null,
    to: a.latest_version ?? null,
    waits: state.state === "on",
    busy: moving === true || typeof moving === "number",
    percent,
    install: Boolean(can & CAN.install),
    backup: Boolean(can & CAN.backup),
    auto: Boolean(a.auto_update),
    skipped: state.state === "off" && Boolean(a.skipped_version) && a.skipped_version === a.latest_version,
    summary: a.release_summary || null,
    url: a.release_url || null,
  };
}

/** How big a step it is, when the versions say: "major", "minor", "patch" or null. */
export function step(from, to) {
  const parts = (v) => String(v ?? "").replace(/^v/i, "").match(/^(\d+)\.(\d+)(?:\.(\d+))?/)?.slice(1).map((n) => Number(n ?? 0));
  const a = parts(from);
  const b = parts(to);
  if (!a || !b) return null;
  if (a[0] !== b[0]) return "major";
  if (a[1] !== b[1]) return "minor";
  return a[2] !== b[2] ? "patch" : null;
}
