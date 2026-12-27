// A month from its days: how much so far, what it's heading for, and what the month before came to. Pure.

const day0 = (year, month, day) => new Date(year, month, day).getTime();

/**
 * rows: [{t (a day's start), v}], oldest first. Returns {soFar, pace, last}: `pace` from the whole days so far (at
 * least three), `last` only when that month is there from its first day.
 */
export function month(rows, now = Date.now()) {
  const today = new Date(now);
  const [y, m] = [today.getFullYear(), today.getMonth()];
  const first = day0(y, m, 1);
  const midnight = day0(y, m, today.getDate());
  const sum = (list) => list.reduce((total, { v }) => total + v, 0);
  const mine = rows.filter(({ t }) => t >= first);
  const whole = mine.filter(({ t }) => t < midnight);
  const before = rows.filter(({ t }) => t >= day0(y, m - 1, 1) && t < first);
  return {
    soFar: mine.length ? sum(mine) : null,
    pace: whole.length >= 3 ? (sum(whole) / whole.length) * new Date(y, m + 1, 0).getDate() : null,
    last: before.length >= new Date(y, m, 0).getDate() - 1 ? sum(before) : null,
  };
}
