// What the home asks of the people in it: laundry that is done, jobs that come round, the bins. No DOM here.

const DAY = 86400000;
const MINUTE = 60000;
const OFFLINE = new Set(["unavailable", "unknown", ""]);
const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const isEntity = (v) => typeof v === "string" && /^[a-z_]+\.[a-z0-9_]+$/.test(v);

export function readUpkeep(raw = [], hasRoom) {
  if (!Array.isArray(raw)) throw new Error("upkeep: must be a list");
  return raw.map((job, i) => {
    if (!isEntity(job?.entity)) throw new Error(`upkeep: job ${i + 1} needs an entity`);
    if (job.done && !isEntity(job.done)) throw new Error(`upkeep: ${job.entity}: done must be an entity`);
    if (job.room && !hasRoom(job.room)) throw new Error(`upkeep: ${job.entity}: the plan has no room ${job.room}`);
    return { ...job };
  });
}

export function readBins(raw, hasRoom) {
  if (!raw) return null;
  const days = [raw.day].flat().map((d) => DAYS.findIndex((name) => String(d).length > 2 && name.startsWith(String(d).toLowerCase())));
  if (days.includes(-1)) throw new Error("bins: day must be a day of the week, or a list of them");
  if (!hasRoom(raw.room)) throw new Error("bins: needs a room, such as the driveway");
  if (raw.every && raw.every > 1 && !Number.isFinite(Date.parse(raw.from))) throw new Error("bins: with every, from must be the date of one pickup");
  if (Array.isArray(raw.holidays) && raw.holidays.some((d) => !/^\d{4}-\d\d-\d\d$/.test(d))) throw new Error("bins: holidays must be true, or a list of dates like 2026-12-25");
  return { name: "Trash", ...raw, days };
}

/**
 * How a job that comes round stands: {when: "due" | "soon" | "fine" | "unknown", days}. Counts what Control Room's Upkeep card
 * counts: a counter of days left, a date, or a level that fills (`full`) or runs out (`empty`).
 */
export function jobState(job, state, now = Date.now()) {
  if (!state || OFFLINE.has(state.state)) return { when: "unknown", days: null };
  const domain = job.entity.split(".")[0];
  const value = Number(state.state);
  if (Number.isFinite(value) && domain !== "counter") {
    const filling = job.full !== undefined;
    const end = Number(filling ? job.full : (job.empty ?? 0));
    const due = filling ? value >= end : value <= end;
    const near = Math.abs(end - value) <= Math.abs(end - (filling ? (job.empty ?? 0) : 100)) * 0.1;
    return { when: due ? "due" : near ? "soon" : "fine", days: due ? 0 : null, value };
  }
  let days = value;
  if (domain !== "counter") {
    const at = Date.parse(/T|\d \d/.test(state.state) ? state.state : `${state.state}T00:00:00`);
    if (!Number.isFinite(at)) return { when: "unknown", days: null };
    days = (at - now) / DAY;
  }
  if (!Number.isFinite(days)) return { when: "unknown", days: null };
  return { when: days <= 0 ? "due" : days <= (job.soon_days ?? 1) ? "soon" : "fine", days: Math.max(0, Math.ceil(days)) };
}

export function jobText(found) {
  if (found.when === "unknown") return "Can't tell";
  if (found.days === null) return `${Math.round(found.value)}%`;
  if (found.days === 0) return "Due now";
  return found.days < 60 ? `${found.days} ${found.days === 1 ? "day" : "days"} left` : `${Math.round(found.days / 30.4)} months left`;
}

/**
 * The last load of a washer or dryer from its power history, `points` [{t, w}] oldest first: {running, ended} (ms, or null).
 * A pause of up to `gap` is part of the load (it soaks, it reverses); a burst shorter than `least` isn't one.
 */
export function lastLoad(points, { above = 20, gap = 10 * MINUTE, least = 20 * MINUTE, now = Date.now() } = {}) {
  let load = null;
  let ended = null;
  const close = () => {
    if (load && load.to - load.from >= least) ended = load.to;
  };
  points.forEach(({ t, w }, i) => {
    if (!(w > above)) return;
    const to = points[i + 1]?.t ?? now; // a reading holds until the next one
    if (load && t - load.to <= gap) load.to = to;
    else {
      close();
      load = { from: t, to };
    }
  });
  if (load && now - load.to <= gap) return { running: true, ended: null };
  close();
  return { running: false, ended };
}

/** The holidays that usually put US collection back, for one year: [[date, name]]. */
function usHolidays(year) {
  const nth = (month, weekday, n) => new Date(year, month, 1 + ((weekday - new Date(year, month, 1).getDay() + 7) % 7) + (n - 1) * 7);
  const lastMonday = new Date(year, 4, 31 - ((new Date(year, 4, 31).getDay() + 6) % 7));
  return [
    [new Date(year, 0, 1), "New Year's Day"],
    [lastMonday, "Memorial Day"],
    [new Date(year, 6, 4), "Independence Day"],
    [nth(8, 1, 1), "Labor Day"],
    [nth(10, 4, 4), "Thanksgiving"],
    [new Date(year, 11, 25), "Christmas Day"],
  ];
}

const after = (date, days) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);

/** The holiday that puts a pickup back a day: one on a weekday of the same week, up to the pickup day itself. */
function holidayBefore(bins, date) {
  if (!bins.holidays) return null;
  const list = Array.isArray(bins.holidays) ? bins.holidays.map((d) => [new Date(`${d}T00:00:00`), "a holiday"]) : usHolidays(date.getFullYear());
  const monday = after(date, -((date.getDay() + 6) % 7));
  return list.find(([day]) => day >= monday && day <= date && day.getDay() % 6)?.[1] ?? null;
}

/**
 * The pickup to get ready for: {when: "today" | "tomorrow", key, late} from noon the day before until noon that day, else
 * null. `late` names the holiday that put it back.
 */
export function pickup(bins, now = new Date()) {
  if (!bins) return null;
  const today = after(now, 0);
  const [when, date] = now.getHours() < 12 ? ["today", today] : ["tomorrow", after(today, 1)];
  const planned = (day) => {
    if (!bins.days.includes(day.getDay())) return false;
    if (!(bins.every > 1)) return true;
    const [y, m, d] = String(bins.from).slice(0, 10).split("-").map(Number);
    const weeks = Math.round((Date.UTC(day.getFullYear(), day.getMonth(), day.getDate()) - Date.UTC(y, m - 1, d)) / (7 * DAY));
    return ((weeks % bins.every) + bins.every) % bins.every === 0;
  };
  const eve = after(date, -1);
  const late = planned(eve) ? holidayBefore(bins, eve) : null;
  if (!late && !(planned(date) && !holidayBefore(bins, date))) return null;
  return { when, late, key: `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}` };
}
