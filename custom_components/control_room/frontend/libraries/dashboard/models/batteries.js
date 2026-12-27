// Batteries: which need changing, and about when the rest will. Pure.

import { line } from "./outlook.js";

const DAY = 86400000;

/**
 * How a battery is going, from its daily averages: {perDay (always >= 0), daysLeft (to `low`), since} or null when the
 * numbers don't say. A new battery (a jump up of 15 or more) starts the count again.
 */
export function drain(rows, now, low) {
  let days = rows.map((r) => [r.t, r.mean ?? r.state]).filter(([, v]) => Number.isFinite(v));
  for (let i = days.length - 1; i > 0; i -= 1) {
    if (days[i][1] - days[i - 1][1] >= 15) {
      days = days.slice(i);
      break;
    }
  }
  if (days.length < 7) return null;
  const fitted = line(days);
  if (!fitted) return null;
  const perDay = -fitted.perHour * 24;
  const lost = days[0][1] - days[days.length - 1][1];
  if (perDay <= 0.02 || lost < 3 || fitted.fit < 0.5) return { perDay: Math.max(0, perDay), daysLeft: null, since: days[0][0] };
  return { perDay, daysLeft: Math.max(0, (now - low) / perDay), since: days[0][0] };
}

/** "about 3 weeks left", as roughly as it's known. */
export function leftText(days) {
  if (days === null || days === undefined) return "";
  if (days < 1.5) return "about a day left";
  if (days < 14) return `about ${Math.round(days)} days left`;
  if (days < 75) return `about ${Math.round(days / 7)} weeks left`;
  if (days < 700) return `about ${Math.round(days / 30.4)} months left`;
  return "years left";
}
export const byDate = (days, now = Date.now()) => now + days * DAY;
