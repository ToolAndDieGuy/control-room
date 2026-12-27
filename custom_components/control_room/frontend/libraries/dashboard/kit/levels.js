// ISA-101 in one place: what is normal, and how far from it something is. Pure.
//
// Limits on a number (any of them, in this order):
//   low_alarm < low_warning < low  ...normal...  high < high_warning < high_alarm
// Rules for words: [{ state: "timeout", level: "alarm", text: "Timed out" }, ...]

export const LEVELS = ["normal", "advisory", "warning", "alarm"];
export const rank = (level) => Math.max(0, LEVELS.indexOf(level));
export const worst = (levels) => LEVELS[Math.max(0, ...levels.map(rank))];

const HIGH = [
  ["high_alarm", "alarm"],
  ["high_warning", "warning"],
  ["high", "advisory"],
];
const LOW = [
  ["low_alarm", "alarm"],
  ["low_warning", "warning"],
  ["low", "advisory"],
];
export const LIMIT_KEYS = [...LOW, ...HIGH].map(([key]) => key);
const limit = (limits, key) => {
  const value = limits?.[key];
  return value === undefined || value === null || value === "" || !Number.isFinite(Number(value)) ? null : Number(value);
};
export const hasLimits = (limits) => LIMIT_KEYS.some((key) => limit(limits, key) !== null);

/** {level, side, limit}: how far out of its normal range a number is, and which limit it passed. */
export function judge(value, limits) {
  if (!Number.isFinite(value)) return { level: "normal", side: null, limit: null };
  for (const [key, level] of HIGH) {
    const at = limit(limits, key);
    if (at !== null && value >= at) return { level, side: "high", limit: at };
  }
  for (const [key, level] of LOW) {
    const at = limit(limits, key);
    if (at !== null && value <= at) return { level, side: "low", limit: at };
  }
  return { level: "normal", side: null, limit: null };
}

/** The normal range: [lowest, highest], each null when nothing limits it. */
export function normalRange(limits) {
  const first = (keys) => keys.map((key) => limit(limits, key)).find((value) => value !== null) ?? null;
  return [first(["low", "low_warning", "low_alarm"]), first(["high", "high_warning", "high_alarm"])];
}

/** The next limit a number would pass going up (or down), with its level; null when there's none that way. */
export function nextLimit(value, limits, rising) {
  const found = (rising ? HIGH : LOW)
    .map(([key, level]) => ({ at: limit(limits, key), level }))
    .filter(({ at }) => at !== null && (rising ? at > value : at < value))
    .sort((a, b) => (rising ? a.at - b.at : b.at - a.at));
  return found[0] ?? null;
}

const ALARMING = new Set(["smoke", "gas", "carbon_monoxide", "moisture", "safety", "tamper"]);
const WRONG_WHEN_ON = new Set(["problem", "battery", "cold", "heat"]);
const WRONG_WHEN_OFF = new Set(["connectivity"]);

/** What a state means when nobody said: only sensors that report trouble are ever anything but normal. */
export function stateLevel(state, rules = []) {
  const now = state?.state;
  const rule = (Array.isArray(rules) ? rules : []).find((r) => String(r.state) === now);
  if (rule) return { level: LEVELS.includes(rule.level) ? rule.level : "normal", text: rule.text || null };
  const kind = state?.attributes?.device_class;
  if (state?.entity_id?.startsWith("binary_sensor.")) {
    if (now === "on" && ALARMING.has(kind)) return { level: "alarm", text: null };
    if (now === "on" && WRONG_WHEN_ON.has(kind)) return { level: "warning", text: null };
    if (now === "off" && WRONG_WHEN_OFF.has(kind)) return { level: "warning", text: null };
  }
  if (state?.entity_id?.startsWith("lock.") && now === "jammed") return { level: "alarm", text: "Jammed" };
  if (state?.entity_id?.startsWith("vacuum.") && now === "error") return { level: "warning", text: null };
  return { level: "normal", text: null };
}
