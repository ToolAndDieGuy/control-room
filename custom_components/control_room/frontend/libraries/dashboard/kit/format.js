// Times and numbers the way a person says them. Pure (Home Assistant's object is only read for its language and clock).

export const MINUTE = 60000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

/** One unit, short enough for the end of a line: "now", "12 min", "3 h", "5 days". */
export function span(ms) {
  const minutes = Math.max(0, Math.floor(ms / MINUTE));
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h`;
  const days = Math.floor(hours / 24);
  if (days < 60) return days === 1 ? "1 day" : `${days} days`;
  return `${Math.round(days / 30.4)} months`;
}

/** Two units: "42 min", "1 h 5 min", "2 days 3 h". */
export function long(ms) {
  const minutes = Math.max(0, Math.round(ms / MINUTE));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return minutes % 60 ? `${hours} h ${minutes % 60} min` : `${hours} h`;
  const days = Math.floor(hours / 24);
  const name = days === 1 ? "1 day" : `${days} days`;
  return days < 7 && hours % 24 ? `${name} ${hours % 24} h` : name;
}

export const ago = (ms, now = Date.now()) => {
  const text = span(now - ms);
  return text === "now" ? "just now" : `${text} ago`;
};
export const ahead = (ms, now = Date.now()) => {
  const text = span(ms - now + 30000);
  return text === "now" ? "now" : `in ${text}`;
};

/** How long something has been silent: "Not reporting for 3 h", and just "Not reporting" in the first minute. */
export const silentFor = (since, now = Date.now()) => (now - since >= MINUTE ? `Not reporting for ${span(now - since)}` : "Not reporting");

const lang = (hass) => hass?.locale?.language ?? hass?.language ?? undefined;
const zone = (hass) => (hass?.locale?.time_zone === "server" ? hass?.config?.time_zone : undefined);
const hour12 = (hass) => (hass?.locale?.time_format === "12" ? true : hass?.locale?.time_format === "24" ? false : undefined);

export const clock = (ms, hass) =>
  new Intl.DateTimeFormat(lang(hass), { hour: "numeric", minute: "2-digit", hour12: hour12(hass), timeZone: zone(hass) }).format(ms);
export const weekday = (ms, hass, style = "short") => new Intl.DateTimeFormat(lang(hass), { weekday: style, timeZone: zone(hass) }).format(ms);
export const date = (ms, hass) => new Intl.DateTimeFormat(lang(hass), { month: "short", day: "numeric", timeZone: zone(hass) }).format(ms);

/** Midnight at the start of a time's day (in the browser's own zone). */
export const dayStart = (ms) => new Date(ms).setHours(0, 0, 0, 0);
/** Whole days from now's day to a time's day: 0 today, 1 tomorrow, -1 yesterday. */
export const daysAway = (ms, now = Date.now()) => Math.round((dayStart(ms) - dayStart(now)) / DAY);

/** A moment near now: "1:00 PM", "tomorrow 1:00 AM", "Mon 8:10 PM", "Jan 6". */
export function when(ms, hass, now = Date.now()) {
  const days = daysAway(ms, now);
  if (days === 0) return clock(ms, hass);
  if (days === 1) return `tomorrow ${clock(ms, hass)}`;
  if (days === -1) return `yesterday ${clock(ms, hass)}`;
  if (Math.abs(days) < 7) return `${weekday(ms, hass)} ${clock(ms, hass)}`;
  return date(ms, hass);
}

/** A day near now: "today", "tomorrow", "Mon", "Jan 6". */
export function day(ms, hass, now = Date.now()) {
  const days = daysAway(ms, now);
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days === -1) return "yesterday";
  return Math.abs(days) < 7 ? weekday(ms, hass) : date(ms, hass);
}

/** A sensible number of decimals for a value nobody chose any for. */
export const decimalsFor = (value) => {
  const size = Math.abs(value);
  return size >= 100 ? 0 : size >= 10 ? 1 : size >= 1 ? 1 : size === 0 ? 0 : 2;
};
export function number(value, hass, decimals = decimalsFor(value)) {
  if (!Number.isFinite(value)) return "—";
  const nothing = Math.abs(value) < 0.5 / 10 ** decimals; // never "-0"
  return new Intl.NumberFormat(lang(hass), { minimumFractionDigits: 0, maximumFractionDigits: decimals }).format(nothing ? 0 : value);
}

export const OFFLINE = new Set(["unavailable", "unknown"]);
export const isOffline = (state) => !state || OFFLINE.has(state.state);
export const isNumeric = (state) => state !== undefined && state.state !== "" && Number.isFinite(Number(state?.state));
export const isTime = (state) =>
  state?.attributes?.device_class === "timestamp" ||
  (/^\d{4}-\d\d-\d\d([T ]\d\d:\d\d|$)/.test(state?.state ?? "") && !Number.isNaN(Date.parse(state.state)));

/** An entity's state as Home Assistant writes it (its unit, decimals and translations), times said near now. */
export function stateText(hass, state) {
  if (!state) return "not found";
  if (state.state === "unavailable") return "Not reporting";
  if (state.state === "unknown") return "Unknown";
  if (isTime(state)) return when(Date.parse(state.state), hass);
  const said = hass?.formatEntityState?.(state) ?? `${state.state}${state.attributes?.unit_of_measurement ? ` ${state.attributes.unit_of_measurement}` : ""}`;
  return /^[a-z][a-z_ ]*$/.test(said) ? sentence(said.replace(/_/g, " ")) : said; // no words of its own: "not_ready"
}

/** The same in two parts, for a big number with a small unit: {value, unit}. */
export function stateParts(hass, state) {
  if (isNumeric(state) && hass?.formatEntityStateToParts) {
    const parts = hass.formatEntityStateToParts(state);
    const pick = (type) =>
      parts
        .filter((part) => part.type === type)
        .map((part) => part.value)
        .join("");
    if (pick("value")) return { value: pick("value"), unit: pick("unit") };
  }
  return { value: stateText(hass, state), unit: "" };
}

const FIRST_NUMBER = /[-\u2212]?\d(?:[\d.,'\u00a0\u202f ]*\d)?/;
const lasts = (state) => state?.attributes?.device_class === "duration";

/** A number in an entity's own unit, as short as it can be said ("1,000 ppm", "64.5 °F", "32 °F"; a time: "25 min 24 s"). */
export function valueText(hass, state, value) {
  if (!Number.isFinite(value)) return "";
  const said = number(value, hass, Number.isInteger(value) ? 0 : decimalsFor(value));
  if (hass?.formatEntityState && isNumeric(state)) return lasts(state) ? hass.formatEntityState(state, String(value)) : hass.formatEntityState(state).replace(FIRST_NUMBER, said);
  const unit = state?.attributes?.unit_of_measurement;
  return `${said}${unit ? ` ${unit}` : ""}`;
}
/** The same without its unit, where that's said next to it. */
export const plainNumber = (hass, value) => number(value, hass, Number.isInteger(value) ? 0 : decimalsFor(value));
/** From the lowest to the highest: "64 to 69 °F". */
export const rangeText = (hass, state, low, high) => `${lasts(state) ? valueText(hass, state, low) : plainNumber(hass, low)} to ${valueText(hass, state, high)}`;
/** A value's parts next to its range: "13 V" beside "13.3 to 13.4 V" looks wrong, so it gets the decimals the range has. */
export function partsBeside(hass, state, low, high) {
  const parts = stateParts(hass, state);
  const fine = plainNumber(hass, Number(state.state));
  const whole = lasts(state) || (Number.isInteger(low) && Number.isInteger(high));
  return whole || fine.length <= String(parts.value).length ? parts : { ...parts, value: fine };
}

/** An amount of money in the home's own currency ("$170.52"); whole amounts from a hundred on. */
export function money(value, hass) {
  if (!Number.isFinite(value)) return "—";
  const digits = Math.abs(value) >= 100 ? 0 : 2;
  try {
    return new Intl.NumberFormat(lang(hass), { style: "currency", currency: hass?.config?.currency || "USD", currencyDisplay: "narrowSymbol", minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
  } catch {
    return value.toFixed(digits);
  }
}

export const sentence = (text) => (text ? text.charAt(0).toUpperCase() + text.slice(1) : "");
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** ["a", "b", "c"] -> "a, b and c" */
export const listed = (names) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);
